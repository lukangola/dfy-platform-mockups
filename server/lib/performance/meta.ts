/**
 * Meta Marketing API → performance_spend_hours (platform META).
 * Account-level insights with time_increment=1 and the hourly breakdown
 * (hourly_stats_aggregated_by_advertiser_time_zone), converted from the ad
 * account's time zone to UTC hour buckets. Meta refuses hourly + country in one
 * request, so a second, daily request with breakdowns=country gives each day's
 * spend per country; every hour is pro-rated by that day's country shares and
 * each slice is stored with its country and the region it maps to (like orders).
 * Days without country rows fall back to the account's configured region
 * (country ""). Pulled in 60-day chunks; a chunk replaces the account's rows in
 * its window, and incremental runs re-pull the last 3 days so late-attributed
 * spend settles.
 * A third, daily request at campaign level (breakdowns=country) feeds
 * performance_spend_campaign_days, from which the hourly account spend is split
 * across the brand's product lines (campaign name → product line; the rest pro-rata).
 * A brand can leave campaigns with the Traffic objective out (config.meta.excludeTraffic): all three
 * requests then carry Meta's `filtering` on campaign.objective, so that spend never arrives.
 * The token travels only in the Authorization header — never in a URL, so it
 * can't end up in logs, error messages or paging links.
 */
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "../db.js";
import { productLineForCampaign, type PerformanceClientConfig } from "./config.js";
import { regionFor } from "./shopify.js";
import { addDays, backfillStart, dateChunks, sleep, ymd, zonedHourToUtcMs } from "./time.js";

export const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v23.0";
export const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

/** Meta's names for the Traffic objective: LINK_CLICKS on campaigns from before the 2022 rename, OUTCOME_TRAFFIC since. */
export const TRAFFIC_OBJECTIVES = ["LINK_CLICKS", "OUTCOME_TRAFFIC"];

/** The insights `filtering` value that leaves (or, with `only`, keeps just) the brand's excluded campaigns; null = the brand excludes none. */
export function campaignFilter(config: Pick<PerformanceClientConfig, "meta">, only = false): string | null {
  if (!config.meta.excludeTraffic) return null;
  return JSON.stringify([{ field: "campaign.objective", operator: only ? "IN" : "NOT_IN", value: TRAFFIC_OBJECTIVES }]);
}

/**
 * Meta keeps the hourly breakdown for about 13 months; older days come back empty. A full re-pull
 * reaches further back than that, so stored hours older than what Meta still answers must survive it.
 * Returns the first day whose stored hours a chunk replaces (> `until` = none):
 * - `since` once an earlier chunk of this run had hourly rows, and always for windows younger than `safeFrom`;
 * - otherwise the first day Meta answered with (`firstDay`), at the latest `safeFrom`.
 */
export function hoursReplaceFrom(since: string, firstDay: string | null, reached: boolean, safeFrom: string): string {
  if (reached || since >= safeFrom) return since;
  return firstDay && firstDay < safeFrom ? firstDay : safeFrom;
}
/** days Meta certainly still serves hourly rows for */
const HOURLY_SAFE_DAYS = 365;

interface InsightRow { date_start: string; spend?: string; impressions?: string; clicks?: string; hourly_stats_aggregated_by_advertiser_time_zone?: string; country?: string; campaign_id?: string; campaign_name?: string }

/** One day's spend per country, as shares of the day's total (country "" never appears here). */
export type CountryShares = Map<string, Array<{ country: string; share: number }>>;

/** Turn daily country rows into per-day shares; days with zero total are left out (→ fallback). */
export function countryShares(rows: InsightRow[]): CountryShares {
  const byDay = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const cc = (r.country ?? "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) continue;
    const day = byDay.get(r.date_start) ?? new Map<string, number>();
    day.set(cc, (day.get(cc) ?? 0) + Number(r.spend ?? 0));
    byDay.set(r.date_start, day);
  }
  const out: CountryShares = new Map();
  byDay.forEach((day, date) => {
    const total = Array.from(day.values()).reduce((a, b) => a + b, 0);
    if (total <= 0) return;
    out.set(date, Array.from(day.entries()).map(([country, v]) => ({ country, share: v / total })));
  });
  return out;
}

/** Split one hour's spend/impressions/clicks by the day's shares; the last slice takes the rounding remainder. */
export function splitHour(spend: number, impressions: number | null, clicks: number | null, shares: Array<{ country: string; share: number }>) {
  const out: Array<{ country: string; spend: number; impressions: number | null; clicks: number | null }> = [];
  let sSum = 0, iSum = 0, cSum = 0;
  shares.forEach((x, i) => {
    const last = i === shares.length - 1;
    const sp = last ? Math.round((spend - sSum) * 10000) / 10000 : Math.round(spend * x.share * 10000) / 10000;
    const im = impressions == null ? null : last ? impressions - iSum : Math.round(impressions * x.share);
    const cl = clicks == null ? null : last ? clicks - cSum : Math.round(clicks * x.share);
    sSum += sp; iSum += im ?? 0; cSum += cl ?? 0;
    out.push({ country: x.country, spend: sp, impressions: im, clicks: cl });
  });
  return out;
}

/** A Meta Graph API error with Meta's numeric error code (undefined when Meta sent none). */
export class MetaApiError extends Error {
  constructor(message: string, readonly code: number | undefined) { super(message); this.name = "MetaApiError"; }
}

/**
 * How much of an ad account's Meta call budget is used, in percent (0–100), from the headers Meta
 * sends with every answer: x-business-use-case-usage (per use case: call count, CPU time, total
 * time) and x-ad-account-usage (acc_id_util_pct). The highest number counts; Meta throttles at 100.
 * `regainMinutes` is Meta's estimate of how long a throttled account stays blocked. null = no header.
 */
export function usageFromHeaders(buc: string | null, acc: string | null, accountDigits: string): { pct: number; regainMinutes: number } | null {
  let pct = -1, regain = 0;
  try {
    const parsed = buc ? (JSON.parse(buc) as Record<string, Array<Record<string, number>>>) : {};
    for (const u of parsed[accountDigits] ?? []) {
      pct = Math.max(pct, Number(u.call_count) || 0, Number(u.total_cputime) || 0, Number(u.total_time) || 0);
      regain = Math.max(regain, Number(u.estimated_time_to_regain_access) || 0);
    }
  } catch { /* malformed header: ignore */ }
  try {
    const a = acc ? (JSON.parse(acc) as { acc_id_util_pct?: number; reset_time_duration?: number }) : null;
    if (a && a.acc_id_util_pct != null) { pct = Math.max(pct, Number(a.acc_id_util_pct) || 0); regain = Math.max(regain, Math.ceil((Number(a.reset_time_duration) || 0) / 60)); }
  } catch { /* malformed header: ignore */ }
  return pct < 0 ? null : { pct, regainMinutes: regain };
}

/** Last usage Meta reported per ad account ("act_123"), from any request this process made. */
const accountUsage = new Map<string, { pct: number; regainMinutes: number; at: number }>();
/** a reading older than this says nothing about now */
const USAGE_FRESH_MS = 10 * 60_000;

/** The account's call budget in use (percent) as Meta last reported it; null = unknown or stale. */
export function metaAccountUsage(accountId: string): { pct: number; regainMinutes: number } | null {
  const u = accountUsage.get(actId(accountId));
  return u && Date.now() - u.at < USAGE_FRESH_MS ? { pct: u.pct, regainMinutes: u.regainMinutes } : null;
}

/**
 * GET a Graph API path. Rate-limit answers are retried with back-off, unless `retryThrottle` is false:
 * background passes that share the account's budget with the spend sync (ad-level sync, creative
 * enrichment) stop at the first throttle instead of making more calls.
 */
export async function graphGet<T>(url: string, token: string, opts: { retryThrottle?: boolean } = {}): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    // a request whose connection died never answers: give up after 2 minutes (the caller's error handling takes over)
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(120_000) });
    const acct = url.match(/\/act_(\d+)/)?.[1];
    if (acct) {
      const u = usageFromHeaders(res.headers.get("x-business-use-case-usage"), res.headers.get("x-ad-account-usage"), acct);
      if (u) accountUsage.set(`act_${acct}`, { ...u, at: Date.now() });
    }
    const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
    if (res.ok && !body.error) return body;
    const code = body.error?.code;
    // 17 / 32 / 613 = rate limits, 4 = app-level throttle → back off and retry
    if ([4, 17, 32, 613].includes(code ?? -1) || res.status === 429) {
      if (opts.retryThrottle === false) throw new MetaApiError(`Meta API: ${body.error?.message ?? "rate limited"}`, code ?? 17);
      await sleep(5000 * (attempt + 1)); continue;
    }
    throw new MetaApiError(`Meta API: ${body.error?.message ?? `${res.status} ${res.statusText}`}`, code);
  }
  throw new MetaApiError("Meta API: rate limited repeatedly", 17);
}

export function actId(id: string): string {
  const d = id.trim();
  return d.startsWith("act_") ? d : `act_${d}`;
}

/** Hour index from "00:00:00 - 00:59:59". */
export function hourFromBreakdown(v: string | undefined): number | null {
  const m = v?.match(/^(\d{2}):/);
  return m ? Number(m[1]) : null;
}

export async function testMeta(config: PerformanceClientConfig): Promise<{ ok: true; accounts: Array<{ id: string; name: string; timezone: string; currency: string }> }> {
  const { token, accounts } = config.meta;
  if (!token) throw new Error("Meta access token is required");
  if (!accounts.length) throw new Error("Add at least one Meta ad account (act_… → region)");
  const out = [];
  for (const a of accounts) {
    const r = await graphGet<{ id: string; name?: string; timezone_name?: string; currency?: string }>(
      `${GRAPH}/${actId(a.id)}?fields=name,timezone_name,currency`, token,
    );
    out.push({ id: r.id, name: r.name ?? r.id, timezone: r.timezone_name ?? "UTC", currency: r.currency ?? "" });
  }
  return { ok: true, accounts: out };
}

/** ad account → its time zone; read at most once a day (an ads-management call, which shares a tight budget) */
const tzCache = new Map<string, { tz: string; at: number }>();
const TZ_TTL_MS = 24 * 60 * 60_000;

/** The account's time zone; a cached value is used while fresh, and when Meta throttles the lookup. */
async function accountTimezone(id: string, token: string): Promise<string> {
  const hit = tzCache.get(id);
  if (hit && Date.now() - hit.at < TZ_TTL_MS) return hit.tz;
  try {
    const meta = await graphGet<{ timezone_name?: string }>(`${GRAPH}/${id}?fields=timezone_name`, token);
    const tz = meta.timezone_name ?? "UTC";
    tzCache.set(id, { tz, at: Date.now() });
    return tz;
  } catch (err) {
    if (hit) return hit.tz; // a time zone does not change; an old value beats a failed sync
    throw err;
  }
}

export async function syncMetaSpend(config: PerformanceClientConfig, lastSyncedAt: Date | null, onProgress?: (rows: number) => void): Promise<{ rows: number }> {
  const { token, accounts } = config.meta;
  if (!token) throw new Error("Meta is not connected (access token)");
  if (!accounts.length) throw new Error("Meta: no ad accounts configured");
  const incrementalFrom = lastSyncedAt ? new Date(lastSyncedAt.getTime() - 3 * 86_400_000) : backfillStart();
  const to = new Date();
  const filtering = campaignFilter(config);
  // the stored spend was read with another set of excluded objectives: read the history again
  const refilter = config.meta.syncedExcludeTraffic !== config.meta.excludeTraffic;
  const safeFrom = ymd(addDays(to, -HOURLY_SAFE_DAYS));
  let rows = 0;
  for (const acct of accounts) {
    const id = actId(acct.id);
    const tz = await accountTimezone(id, token);
    // Campaign days are newer than the hourly rows: an account without any gets one full re-pull.
    // A full pull over stored rows (after the excluded objectives changed) starts at the oldest of them.
    const full = !lastSyncedAt || refilter || !(await hasCampaignDays(config.brandId, id));
    const oldest = full ? await oldestStoredDay(config.brandId, id) : null;
    const from = full ? (oldest && oldest < backfillStart() ? oldest : backfillStart()) : incrementalFrom;
    let reached = false; // an earlier chunk of this run had hourly rows
    for (const [since, until] of dateChunks(from, to, 60)) {
      const insights = async (breakdowns: string, level = "account", fields = "spend,impressions,clicks"): Promise<InsightRow[]> => {
        const params = new URLSearchParams({
          level, fields, time_increment: "1", breakdowns,
          time_range: JSON.stringify({ since, until }), limit: "500",
        });
        if (filtering) params.set("filtering", filtering);
        const all: InsightRow[] = [];
        let url: string | null = `${GRAPH}/${id}/insights?${params.toString()}`;
        while (url) {
          const page: { data?: InsightRow[]; paging?: { next?: string } } = await graphGet(url, token);
          all.push(...(page.data ?? []));
          url = page.paging?.next ?? null;
        }
        return all;
      };
      const hourly = await insights("hourly_stats_aggregated_by_advertiser_time_zone");
      const shares = countryShares(await insights("country"));
      const campaignDays = campaignDayRows(config, id, tz, await insights("country", "campaign", "campaign_id,campaign_name,spend"));
      const values: SpendRow[] = hourly.flatMap((r) => {
        const h = hourFromBreakdown(r.hourly_stats_aggregated_by_advertiser_time_zone);
        if (h == null) return [];
        const hour = new Date(zonedHourToUtcMs(r.date_start, h, tz));
        const spend = Number(r.spend ?? 0);
        const impressions = r.impressions != null ? Number(r.impressions) : null;
        const clicks = r.clicks != null ? Number(r.clicks) : null;
        const day = shares.get(r.date_start);
        const base = { brandId: config.brandId, platform: "META", accountId: id, hour };
        if (!day) return [{ ...base, country: "", region: acct.region, spend: spend.toFixed(4), impressions, clicks }];
        return splitHour(spend, impressions, clicks, day).map((x) => ({
          ...base, country: x.country, region: regionFor(x.country, config.regionMapping), spend: x.spend.toFixed(4), impressions: x.impressions, clicks: x.clicks,
        }));
      });
      // The chunk's window is re-pulled as a whole: replace the account's rows in it (stale country slices go away).
      // Hours older than Meta still answers for stay (hoursReplaceFrom) and follow the campaign days instead.
      const firstDay = hourly.reduce<string | null>((m, r) => (!m || r.date_start < m ? r.date_start : m), null);
      const replaceFrom = hoursReplaceFrom(since, firstDay, reached, safeFrom);
      if (firstDay) reached = true;
      const winFrom = new Date(zonedHourToUtcMs(since, 0, tz)), winTo = new Date(zonedHourToUtcMs(until, 23, tz) + 3_600_000);
      const hoursFrom = replaceFrom > until ? winTo : new Date(zonedHourToUtcMs(replaceFrom, 0, tz));
      await db.transaction(async (tx) => {
        await tx.delete(schema.performanceSpendHours).where(and(
          eq(schema.performanceSpendHours.brandId, config.brandId), eq(schema.performanceSpendHours.platform, "META"),
          eq(schema.performanceSpendHours.accountId, id), gte(schema.performanceSpendHours.hour, hoursFrom), lt(schema.performanceSpendHours.hour, winTo),
        ));
        for (let i = 0; i < values.length; i += 500) await tx.insert(schema.performanceSpendHours).values(values.slice(i, i + 500));
        if (hoursFrom > winFrom) await scaleKeptHours(tx, config.brandId, id, winFrom, hoursFrom, campaignDays);
        await tx.delete(schema.performanceSpendCampaignDays).where(and(
          eq(schema.performanceSpendCampaignDays.brandId, config.brandId), eq(schema.performanceSpendCampaignDays.platform, "META"),
          eq(schema.performanceSpendCampaignDays.accountId, id), gte(schema.performanceSpendCampaignDays.dayStart, winFrom), lt(schema.performanceSpendCampaignDays.dayStart, winTo),
        ));
        for (let i = 0; i < campaignDays.length; i += 500) await tx.insert(schema.performanceSpendCampaignDays).values(campaignDays.slice(i, i + 500));
      });
      rows += values.length; onProgress?.(rows);
    }
  }
  // Only now is every account's history read with the current setting. `config` is the snapshot this
  // run started with: a change made meanwhile leaves the two apart and the next run re-reads again.
  if (refilter) {
    await db.update(schema.performanceClientConfigs).set({ metaSyncedExcludeTraffic: config.meta.excludeTraffic })
      .where(eq(schema.performanceClientConfigs.brandId, config.brandId));
  }
  return { rows };
}

/** The account's oldest stored day (hours or campaign days), as a date; null = nothing stored. */
async function oldestStoredDay(brandId: string, accountId: string): Promise<Date | null> {
  const [r] = (await db.execute<{ d: string | null }>(sql`
    SELECT to_char(LEAST(
      (SELECT MIN(hour) FROM performance_spend_hours WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId}),
      (SELECT MIN(day_start) FROM performance_spend_campaign_days WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId})
    ) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS d
  `)).rows;
  return r?.d ? new Date(r.d) : null;
}

/** Per day: the factor that brings the stored hours' spend to the campaign days' total; days within 0.5 %, or without spend on either side, are left out. */
export function keptHourFactors(stored: Array<{ dayStart: Date; spend: number }>, campaignDays: CampaignDayRow[]): Array<{ dayStart: Date; dayEnd: Date; factor: number }> {
  const target = new Map<number, { spend: number; dayEnd: Date }>();
  for (const c of campaignDays) {
    const k = (c.dayStart as Date).getTime();
    const t = target.get(k) ?? { spend: 0, dayEnd: c.dayEnd as Date };
    t.spend += Number(c.spend); target.set(k, t);
  }
  return stored.flatMap((s) => {
    const t = target.get(s.dayStart.getTime());
    if (!t || !(t.spend > 0) || !(s.spend > 0)) return [];
    const factor = t.spend / s.spend;
    return Math.abs(factor - 1) < 0.005 ? [] : [{ dayStart: s.dayStart, dayEnd: t.dayEnd, factor }];
  });
}

/**
 * Stored hours a re-pull could not replace (Meta no longer serves them hourly): scale each day's
 * spend to the total of the campaign days just read for it, which Meta does still serve. So a
 * change of the excluded objectives reaches these days too. Impressions and clicks stay as stored.
 */
async function scaleKeptHours(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], brandId: string, accountId: string, from: Date, to: Date, campaignDays: CampaignDayRow[]): Promise<void> {
  const days = Array.from(new Set(campaignDays.map((c) => (c.dayStart as Date).getTime()))).filter((t) => t >= from.getTime() && t < to.getTime());
  const stored: Array<{ dayStart: Date; spend: number }> = [];
  for (const t of days) {
    const c = campaignDays.find((x) => (x.dayStart as Date).getTime() === t)!;
    const [r] = (await tx.execute<{ s: string | null }>(sql`
      SELECT SUM(spend)::text AS s FROM performance_spend_hours
      WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId} AND hour >= ${c.dayStart as Date} AND hour < ${c.dayEnd as Date}
    `)).rows;
    stored.push({ dayStart: c.dayStart as Date, spend: Number(r?.s ?? 0) });
  }
  for (const f of keptHourFactors(stored, campaignDays)) {
    await tx.execute(sql`
      UPDATE performance_spend_hours SET spend = ROUND(spend * ${f.factor}::numeric, 4)
      WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId} AND hour >= ${f.dayStart} AND hour < ${f.dayEnd}
    `);
  }
}

export type SpendRow = typeof schema.performanceSpendHours.$inferInsert;
export type CampaignDayRow = typeof schema.performanceSpendCampaignDays.$inferInsert;

async function hasCampaignDays(brandId: string, accountId: string): Promise<boolean> {
  const [r] = (await db.execute<{ n: string }>(sql`
    SELECT COUNT(*)::text AS n FROM performance_spend_campaign_days WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId}
  `)).rows;
  return Number(r?.n ?? 0) > 0;
}

/** Campaign × day × country rows (spend > 0) with the product line the campaign name maps to; duplicates (e.g. two "unknown" countries) are summed. */
export function campaignDayRows(config: PerformanceClientConfig, accountId: string, tz: string, rows: InsightRow[]): CampaignDayRow[] {
  const byKey = new Map<string, CampaignDayRow>();
  for (const r of rows) {
    const spend = Number(r.spend ?? 0);
    if (!(spend > 0) || !r.campaign_id || !r.date_start) continue;
    const cc = (r.country ?? "").toUpperCase();
    const country = /^[A-Z]{2}$/.test(cc) ? cc : "";
    const key = `${r.campaign_id}|${r.date_start}|${country}`;
    const hit = byKey.get(key);
    if (hit) { hit.spend = (Number(hit.spend) + spend).toFixed(4); continue; }
    const dayStart = new Date(zonedHourToUtcMs(r.date_start, 0, tz));
    const dayEnd = new Date(zonedHourToUtcMs(ymd(addDays(new Date(`${r.date_start}T00:00:00Z`), 1)), 0, tz));
    byKey.set(key, {
      brandId: config.brandId, platform: "META", accountId, campaignId: r.campaign_id, campaignName: r.campaign_name ?? r.campaign_id,
      day: r.date_start, dayStart, dayEnd, country, spend: spend.toFixed(4),
      productLine: productLineForCampaign(r.campaign_name, config.productLines),
    });
  }
  return Array.from(byKey.values());
}

export async function upsertSpend(values: SpendRow[]): Promise<void> {
  for (let i = 0; i < values.length; i += 500) {
    await db.insert(schema.performanceSpendHours).values(values.slice(i, i + 500)).onConflictDoUpdate({
      target: [schema.performanceSpendHours.brandId, schema.performanceSpendHours.platform, schema.performanceSpendHours.accountId, schema.performanceSpendHours.hour, schema.performanceSpendHours.country],
      set: { region: sql`excluded.region`, spend: sql`excluded.spend`, impressions: sql`excluded.impressions`, clicks: sql`excluded.clicks` },
    });
  }
}
