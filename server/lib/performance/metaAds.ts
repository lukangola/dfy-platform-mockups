// server/lib/performance/metaAds.ts
/**
 * Meta Marketing API → performance_ad_days + performance_ads (the Creatives page).
 * Ad-level insights per day and country, and for every ad seen there its names, status and the
 * creative it shows (media file, landing page link, headline, thumbnail). Read-only; the token
 * travels only in the Authorization header (graphGet).
 *
 * Kept apart from the spend sync (meta.ts): the dashboard's spend must never wait for, or fail
 * with, the ad-level pass. The pass is resumable: it walks 14-day chunks oldest first and starts
 * 3 days before the last stored day, so an interrupted backfill continues where it stopped.
 *
 * It shares Meta's per-ad-account call budget with the spend sync (and with every other copy of
 * Inana using the same Meta app, e.g. a dev machine), so it stays gentle. On 10 Dec 2026 an
 * unthrottled backfill (14-day windows, country breakdown) used up Guests on Earth's budget and the
 * live spend sync failed with "too many calls" until it recovered. Since then:
 * - Meta's usage headers are read on every answer; the pass only starts or continues while the
 *   account's budget is below BUDGET_PCT, leaving the rest to the spend sync;
 * - one 7-day window per run, so a run is a few calls;
 * - once caught up it runs at most once an hour per account (the spend sync runs every few minutes);
 * - the expensive part is Meta's *ads management* budget (reading creatives), not insights: on 10 Dec
 *   it was the `/ads` requests with full creative specs that pushed Guests on Earth to 95% CPU and
 *   made the spend sync's one small ads-management call fail. So creative facts are read once per ad
 *   with only the sub-fields used (thumbnails refreshed every FACTS_TTL_MS), names come for free from
 *   the insights rows, and status comes from one light list of active ads per run;
 * - when Meta says the account had too many calls, the pass stops, keeps what it stored and
 *   pauses that account for THROTTLE_PAUSE_MS. The next due run continues from the last stored day.
 */
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "../db.js";
import type { PerformanceClientConfig } from "./config.js";
import { GRAPH, MetaApiError, actId, campaignFilter, graphGet, metaAccountUsage } from "./meta.js";
import { addDays, dateChunks, ymd } from "./time.js";

export const ADS_BACKFILL_DAYS = 180;
const CHUNK_DAYS = 7;
/** chunks per run: a first backfill spreads over many sync runs, a few calls each */
const MAX_CHUNKS_PER_RUN = 1;
/** the pass stops when Meta reports more than this share of the account's call budget in use */
const BUDGET_PCT = 40;
/** a caught-up account is re-pulled at most this often */
const CAUGHT_UP_EVERY_MS = 60 * 60_000;
/** an ad's names, status and thumbnail are re-read after this long (thumbnail links expire) */
const FACTS_TTL_MS = 3 * 24 * 60 * 60_000;
/** after "too many calls", leave the account alone this long */
const THROTTLE_PAUSE_MS = 30 * 60_000;

/** per account: when the ad pass may run next (in memory; a restart just runs it once more) */
const nextRunAt = new Map<string, number>();
/** per account: when the active-ads status list was last read */
const statusAt = new Map<string, number>();

/** Forget the brand's schedule (after a full re-sync wiped its ad data, or a manual Refresh). */
export function forgetAdsSchedule(brandId: string): void {
  for (const k of Array.from(nextRunAt.keys())) if (k.startsWith(`${brandId}|`)) nextRunAt.delete(k);
  for (const k of Array.from(statusAt.keys())) if (k.startsWith(`${brandId}|`)) statusAt.delete(k);
}

/** Meta's answers for "this account/app made too many calls" (ads insights / ads management throttling). */
/** Stop the pass (as a throttle) when the account's budget is above BUDGET_PCT. */
export function guardBudget(accountId: string): void {
  const u = metaAccountUsage(accountId);
  if (u && u.pct >= BUDGET_PCT) throw new MetaApiError(`Meta API: ad account call budget at ${Math.round(u.pct)}%, ad pass paused`, 80000);
}

export function isThrottle(err: unknown): boolean {
  const code = err instanceof MetaApiError ? err.code : undefined;
  if (code != null && ([4, 17, 32, 613].includes(code) || (code >= 80000 && code <= 80014))) return true;
  return /too many calls|rate limit/i.test(err instanceof Error ? err.message : String(err));
}

type Act = { action_type: string; value: string };
export interface AdInsightRow {
  ad_id?: string; ad_name?: string; adset_id?: string; adset_name?: string; campaign_id?: string; campaign_name?: string;
  date_start: string; country?: string; spend?: string; impressions?: string;
  outbound_clicks?: Act[]; actions?: Act[]; action_values?: Act[]; video_thruplay_watched_actions?: Act[];
}
interface MetaCreative {
  video_id?: string; image_hash?: string; thumbnail_url?: string; image_url?: string; url_tags?: string; effective_object_story_id?: string;
  object_story_spec?: {
    link_data?: { link?: string; name?: string; image_hash?: string };
    video_data?: { video_id?: string; title?: string; call_to_action?: { value?: { link?: string } } };
    template_data?: { link?: string; name?: string };
  };
  asset_feed_spec?: { videos?: Array<{ video_id?: string }>; images?: Array<{ hash?: string }>; link_urls?: Array<{ website_url?: string }>; titles?: Array<{ text?: string }> };
}
export interface MetaAd {
  id: string; name?: string; created_time?: string; effective_status?: string;
  adset?: { id?: string; name?: string }; campaign?: { id?: string; name?: string }; creative?: MetaCreative;
}
export type AdDayRow = typeof schema.performanceAdDays.$inferInsert;
export type AdRow = typeof schema.performanceAds.$inferInsert;

/** Meta lists a purchase under several action types; the first one present is used so nothing is counted twice. */
const PURCHASE = ["purchase", "omni_purchase", "offsite_conversion.fb_pixel_purchase"];
const ADD_TO_CART = ["add_to_cart", "omni_add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"];

export function actionValue(list: Act[] | undefined, types: string[]): number {
  for (const t of types) {
    const hit = list?.find((x) => x.action_type === t);
    if (hit) return Number(hit.value) || 0;
  }
  return 0;
}

/** Ad × day × country rows with delivery; duplicates (two "unknown" countries) are summed. */
export function adDayRows(brandId: string, accountId: string, rows: AdInsightRow[]): AdDayRow[] {
  type Sum = { adId: string; day: string; country: string; spend: number; impressions: number; outboundClicks: number; landingPageViews: number; addToCarts: number; purchases: number; purchaseValue: number; video3s: number; thruplays: number };
  const byKey = new Map<string, Sum>();
  for (const r of rows) {
    if (!r.ad_id || !r.date_start) continue;
    const spend = Number(r.spend ?? 0), impressions = Number(r.impressions ?? 0);
    if (!(spend > 0) && !(impressions > 0)) continue;
    const cc = (r.country ?? "").toUpperCase();
    const country = /^[A-Z]{2}$/.test(cc) ? cc : "";
    const key = `${r.ad_id}|${r.date_start}|${country}`;
    let s = byKey.get(key);
    if (!s) { s = { adId: r.ad_id, day: r.date_start, country, spend: 0, impressions: 0, outboundClicks: 0, landingPageViews: 0, addToCarts: 0, purchases: 0, purchaseValue: 0, video3s: 0, thruplays: 0 }; byKey.set(key, s); }
    s.spend += spend; s.impressions += impressions;
    s.outboundClicks += actionValue(r.outbound_clicks, ["outbound_click"]);
    s.landingPageViews += actionValue(r.actions, ["landing_page_view"]);
    s.addToCarts += actionValue(r.actions, ADD_TO_CART);
    s.purchases += actionValue(r.actions, PURCHASE);
    s.purchaseValue += actionValue(r.action_values, PURCHASE);
    s.video3s += actionValue(r.actions, ["video_view"]);
    s.thruplays += actionValue(r.video_thruplay_watched_actions, ["video_view"]);
  }
  return Array.from(byKey.values()).map((s) => ({
    brandId, platform: "META", accountId, adId: s.adId, day: s.day, country: s.country,
    spend: s.spend.toFixed(4), impressions: Math.round(s.impressions), outboundClicks: Math.round(s.outboundClicks),
    landingPageViews: Math.round(s.landingPageViews), addToCarts: Math.round(s.addToCarts), purchases: Math.round(s.purchases),
    purchaseValue: s.purchaseValue.toFixed(4), video3s: Math.round(s.video3s), thruplays: Math.round(s.thruplays),
  }));
}

export interface AdNameFallback { adName: string; adsetId: string; adsetName: string; campaignId: string; campaignName: string }

/** One ad's facts. Names fall back to what the insights row carried when the ads list leaves them out. */
export function adFact(brandId: string, accountId: string, ad: MetaAd, fb: AdNameFallback): AdRow {
  const c = ad.creative ?? {};
  const oss = c.object_story_spec ?? {};
  const afs = c.asset_feed_spec ?? {};
  const videoId = c.video_id ?? oss.video_data?.video_id ?? afs.videos?.[0]?.video_id ?? null;
  const imageHash = c.image_hash ?? oss.link_data?.image_hash ?? afs.images?.[0]?.hash ?? null;
  const creativeKey = videoId ? `v:${videoId}` : imageHash ? `i:${imageHash}` : c.effective_object_story_id ? `s:${c.effective_object_story_id}` : `a:${ad.id}`;
  // Meta writes the offset as "+0000"; with a colon every JavaScript engine reads it
  const created = ad.created_time ? new Date(ad.created_time.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) : null;
  return {
    brandId, platform: "META", accountId, adId: ad.id,
    adName: ad.name ?? fb.adName, adsetId: ad.adset?.id ?? fb.adsetId, adsetName: ad.adset?.name ?? fb.adsetName,
    campaignId: ad.campaign?.id ?? fb.campaignId, campaignName: ad.campaign?.name ?? fb.campaignName,
    status: ad.effective_status ?? null, adCreatedAt: created && !Number.isNaN(created.getTime()) ? created : null,
    creativeKey, mediaType: videoId ? "video" : imageHash ? "image" : "other",
    thumbnailUrl: c.thumbnail_url ?? c.image_url ?? null,
    link: oss.link_data?.link ?? oss.video_data?.call_to_action?.value?.link ?? oss.template_data?.link ?? afs.link_urls?.[0]?.website_url ?? null,
    urlTags: c.url_tags ?? null,
    title: oss.video_data?.title ?? oss.link_data?.name ?? oss.template_data?.name ?? afs.titles?.[0]?.text ?? null,
    updatedAt: new Date(),
  };
}

const namesOf = (r: AdInsightRow): AdNameFallback => ({
  adName: r.ad_name ?? r.ad_id ?? "", adsetId: r.adset_id ?? "", adsetName: r.adset_name ?? "", campaignId: r.campaign_id ?? "", campaignName: r.campaign_name ?? "",
});

/** An ad with spend that Meta's ads list no longer returns (deleted): keep its numbers under its own key. */
export function fallbackAd(brandId: string, accountId: string, r: AdInsightRow): AdRow {
  return adFact(brandId, accountId, { id: r.ad_id ?? "" }, namesOf(r));
}

const INSIGHT_FIELDS = "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,outbound_clicks,actions,action_values,video_thruplay_watched_actions";
/** only the sub-fields adFact reads: full object_story_spec / asset_feed_spec are large and cost ads-management CPU */
const AD_FIELDS = [
  "id", "name", "created_time", "effective_status", "adset{id,name}", "campaign{id,name}",
  "creative{video_id,image_hash,thumbnail_url,image_url,url_tags,effective_object_story_id,"
    + "object_story_spec{link_data{link,name,image_hash},video_data{video_id,title,call_to_action{value{link}}},template_data{link,name}},"
    + "asset_feed_spec{videos{video_id},images{hash},link_urls{website_url},titles{text}}}",
].join(",");
/** ad ids per ads request: 40 keeps the filter well inside Meta's URL limits */
const AD_ID_CHUNK = 40;

export async function pageAll<T>(first: string, token: string, accountId: string): Promise<T[]> {
  const all: T[] = [];
  let url: string | null = first;
  while (url) {
    guardBudget(accountId);
    const page: { data?: T[]; paging?: { next?: string } } = await graphGet(url, token, { retryThrottle: false });
    all.push(...(page.data ?? []));
    url = page.paging?.next ?? null;
  }
  return all;
}

/** Per account: the last day a pass requested (stored on the brand's config); missing = never. */
async function readCursor(brandId: string): Promise<Record<string, string>> {
  const [row] = await db.select({ c: schema.performanceClientConfigs.metaAdsCursor }).from(schema.performanceClientConfigs)
    .where(eq(schema.performanceClientConfigs.brandId, brandId)).limit(1);
  return (row?.c ?? {}) as Record<string, string>;
}
async function writeCursor(brandId: string, accountId: string, until: string): Promise<void> {
  const cur = await readCursor(brandId);
  if (cur[accountId] && cur[accountId] >= until) return;
  await db.update(schema.performanceClientConfigs).set({ metaAdsCursor: { ...cur, [accountId]: until } })
    .where(eq(schema.performanceClientConfigs.brandId, brandId));
}

/** Last stored day of the account's ad rows; null = none yet. */
async function lastAdDay(brandId: string, accountId: string): Promise<string | null> {
  const [r] = (await db.execute<{ d: string | null }>(sql`
    SELECT MAX(day) AS d FROM performance_ad_days WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId}
  `)).rows;
  return r?.d ?? null;
}

/**
 * First day to request: the day after `last` (the later of the last stored and last requested day),
 * but never later than 3 days before today, so the recent days are read again while late-attributed
 * purchases settle; 180 days back on the first run. A backfill thus moves a full window per run.
 */
export function adsResumeFrom(last: string | null, to: Date): Date {
  const floor = addDays(to, -ADS_BACKFILL_DAYS);
  if (!last) return floor;
  const next = addDays(new Date(`${last}T00:00:00Z`), 1);
  const settle = addDays(to, -3);
  const from = next < settle ? next : settle;
  return from > floor ? from : floor;
}

/**
 * Pull ad-level days and ad facts for every Meta account of the brand. Resumes per adsResumeFrom
 * (the next new day, re-reading the last 3 days), or 180 days back on the first run, and does
 * at most MAX_CHUNKS_PER_RUN chunks, so a first backfill finishes over a few sync runs.
 */
export async function syncMetaAds(config: PerformanceClientConfig, opts: { force?: boolean } = {}): Promise<{ rows: number; throttled: boolean }> {
  const { token, accounts } = config.meta;
  if (!token || !accounts.length) return { rows: 0, throttled: false };
  const to = new Date();
  let rows = 0, throttled = false;
  for (const acct of accounts) {
    const id = actId(acct.id);
    const runKey = `${config.brandId}|${id}`;
    if (!opts.force && Date.now() < (nextRunAt.get(runKey) ?? 0)) continue;
    // resume after the later of: the last stored day, the last requested day (a window without
    // delivery stores nothing, and must not be requested again forever)
    const stored = await lastAdDay(config.brandId, id);
    const requested = (await readCursor(config.brandId))[id] ?? null;
    const last = stored && requested ? (stored > requested ? stored : requested) : (stored ?? requested);
    const chunks = dateChunks(adsResumeFrom(last, to), to, CHUNK_DAYS);
    try {
      await dropExcludedAds(config, id, token);
      for (const [since, until] of chunks.slice(0, MAX_CHUNKS_PER_RUN)) {
        rows += await syncChunk(config, id, token, since, until);
        await writeCursor(config.brandId, id, until);
      }
      // status of every active ad: once caught up, at most hourly (it pages all active ads)
      if (chunks.length <= MAX_CHUNKS_PER_RUN && Date.now() - (statusAt.get(runKey) ?? 0) > CAUGHT_UP_EVERY_MS) {
        await refreshStatus(config, id, token);
        statusAt.set(runKey, Date.now());
      }
      if (chunks.length <= MAX_CHUNKS_PER_RUN) await syncReach(config, id, token);
      // caught up (this run reached today): wait an hour; still backfilling: run again with the next sync
      nextRunAt.set(runKey, chunks.length <= MAX_CHUNKS_PER_RUN ? Date.now() + CAUGHT_UP_EVERY_MS : 0);
    } catch (err) {
      if (!isThrottle(err)) throw err;
      throttled = true;
      const regain = (metaAccountUsage(id)?.regainMinutes ?? 0) * 60_000;
      nextRunAt.set(runKey, Date.now() + Math.max(THROTTLE_PAUSE_MS, regain));
      console.warn(`[performance] ${config.name}: meta ads paused for ${id} (${err instanceof Error ? err.message : String(err)}); kept ${rows} rows`);
    }
  }
  return { rows, throttled };
}

/**
 * Ad rows stored before the brand excluded an objective: one light campaign-level insights call
 * lists the excluded campaigns that ever spent, and the day and reach rows of their ads go.
 * New pulls never bring them back (the requests carry the same filter). No-op when nothing is excluded.
 */
async function dropExcludedAds(config: PerformanceClientConfig, id: string, token: string): Promise<void> {
  const only = campaignFilter(config, true);
  if (!only) return;
  const p = new URLSearchParams({ level: "campaign", fields: "campaign_id", date_preset: "maximum", limit: "500", filtering: only });
  const ids = (await pageAll<{ campaign_id?: string }>(`${GRAPH}/${id}/insights?${p.toString()}`, token, id)).flatMap((r) => (r.campaign_id ? [r.campaign_id] : []));
  if (!ids.length) return;
  const ads = sql`SELECT ad_id FROM performance_ads WHERE brand_id = ${config.brandId} AND platform = 'META' AND account_id = ${id} AND campaign_id IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})`;
  await db.execute(sql`DELETE FROM performance_ad_days WHERE brand_id = ${config.brandId} AND platform = 'META' AND account_id = ${id} AND ad_id IN (${ads})`);
  await db.execute(sql`DELETE FROM performance_ad_reach WHERE brand_id = ${config.brandId} AND platform = 'META' AND account_id = ${id} AND ad_id IN (${ads})`);
}

// ── Reach and frequency ──────────────────────────────────────────────────────

/** windows of history read per run, next to yesterday's: one cheap insights call each */
const REACH_HISTORY_PER_RUN = 1;

/** Yesterday in the shop's time zone: the last day that is complete. */
export function lastFullDay(now: Date, timeZone: string | null): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timeZone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return ymd(addDays(new Date(`${today}T00:00:00Z`), -1));
}

/** Last days of the 7-day windows to read now: yesterday's first, then the Sundays still missing, newest first. Windows without a day of spend are skipped: they would store nothing and be asked for again every time. */
export function reachWindows(stored: Set<string>, spendDays: Set<string>, yesterday: string, history = REACH_HISTORY_PER_RUN): string[] {
  const end = new Date(`${yesterday}T00:00:00Z`);
  const due = (d: Date) => !stored.has(ymd(d)) && [0, 1, 2, 3, 4, 5, 6].some((n) => spendDays.has(ymd(addDays(d, -n))));
  const missing: string[] = [];
  for (let d = addDays(end, -(end.getUTCDay() || 7)); d >= addDays(end, -ADS_BACKFILL_DAYS); d = addDays(d, -7)) if (due(d)) missing.push(ymd(d));
  return [...(due(end) ? [yesterday] : []), ...missing.slice(0, history)];
}

interface ReachInsight { ad_id?: string; spend?: string; impressions?: string; reach?: string }
export type AdReachRow = typeof schema.performanceAdReach.$inferInsert;
export function reachRows(brandId: string, accountId: string, day: string, rows: ReachInsight[]): AdReachRow[] {
  return rows.flatMap((r) => {
    const reach = Number(r.reach ?? 0), spend = Number(r.spend ?? 0);
    return r.ad_id && reach > 0 && spend > 0 ? [{ brandId, platform: "META", accountId, adId: r.ad_id, day, spend: spend.toFixed(4), impressions: Math.round(Number(r.impressions ?? 0)), reach: Math.round(reach) }] : [];
  });
}

/** Read the 7-day reach windows that are missing; returns the window ends stored. */
export async function syncReach(config: PerformanceClientConfig, id: string, token: string, history = REACH_HISTORY_PER_RUN): Promise<string[]> {
  const have = (await db.selectDistinct({ day: schema.performanceAdReach.day }).from(schema.performanceAdReach)
    .where(and(eq(schema.performanceAdReach.brandId, config.brandId), eq(schema.performanceAdReach.accountId, id)))).map((r) => r.day);
  const spendDays = (await db.execute<{ day: string }>(sql`SELECT DISTINCT day FROM performance_ad_days WHERE brand_id = ${config.brandId} AND account_id = ${id} AND spend > 0`)).rows.map((r) => r.day);
  const done: string[] = [];
  for (const day of reachWindows(new Set(have), new Set(spendDays), lastFullDay(new Date(), config.shopTimezone), history)) {
    const since = ymd(addDays(new Date(`${day}T00:00:00Z`), -6));
    const params = new URLSearchParams({ level: "ad", fields: "ad_id,spend,impressions,reach", time_range: JSON.stringify({ since, until: day }), limit: "500" });
    const filtering = campaignFilter(config);
    if (filtering) params.set("filtering", filtering);
    const rows = reachRows(config.brandId, id, day, await pageAll<ReachInsight>(`${GRAPH}/${id}/insights?${params.toString()}`, token, id));
    if (rows.length) await db.insert(schema.performanceAdReach).values(rows).onConflictDoNothing();
    done.push(day);
  }
  return done;
}

/** Ad ids among `ids` whose facts are missing or older than FACTS_TTL_MS. */
async function staleAdIds(brandId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const fresh = (await db.execute<{ ad_id: string }>(sql`
    SELECT ad_id FROM performance_ads
    WHERE brand_id = ${brandId} AND platform = 'META'
      AND updated_at > ${new Date(Date.now() - FACTS_TTL_MS)} AND ad_id IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})
  `)).rows;
  const ok = new Set(fresh.map((r) => r.ad_id));
  return new Set(ids.filter((x) => !ok.has(x)));
}

/** Pull one window for one account and store it; returns the ad-day rows written. */
async function syncChunk(config: PerformanceClientConfig, id: string, token: string, since: string, until: string): Promise<number> {
  const params = new URLSearchParams({
    level: "ad", fields: INSIGHT_FIELDS, breakdowns: "country", time_increment: "1",
    time_range: JSON.stringify({ since, until }), limit: "500",
  });
  const filtering = campaignFilter(config);
  if (filtering) params.set("filtering", filtering);
  const insights = await pageAll<AdInsightRow>(`${GRAPH}/${id}/insights?${params.toString()}`, token, id);
  const days = adDayRows(config.brandId, id, insights);

  // facts for ads that delivered in the window and are new or stale
  const seen = new Map<string, AdInsightRow>();
  for (const r of insights) if (r.ad_id && !seen.has(r.ad_id)) seen.set(r.ad_id, r);
  const stale = await staleAdIds(config.brandId, Array.from(seen.keys()));
  const ids = Array.from(stale);
  const facts = new Map<string, AdRow>();
  for (let i = 0; i < ids.length; i += AD_ID_CHUNK) {
    const p = new URLSearchParams({
      filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: ids.slice(i, i + AD_ID_CHUNK) }]),
      fields: AD_FIELDS, limit: String(AD_ID_CHUNK),
    });
    for (const ad of await pageAll<MetaAd>(`${GRAPH}/${id}/ads?${p.toString()}`, token, id)) {
      const r = seen.get(ad.id);
      if (r) facts.set(ad.id, adFact(config.brandId, id, ad, namesOf(r)));
    }
  }
  const adRows: AdRow[] = ids.map((adId) => facts.get(adId) ?? fallbackAd(config.brandId, id, seen.get(adId)!));
  // names of every ad seen in the window, free from the insights rows (no ads-management call)
  const nameRows = Array.from(seen.entries()).filter(([adId]) => !stale.has(adId)).map(([adId, r]) => ({ adId, ...namesOf(r) }));

  // The window is re-pulled as a whole: replace the account's rows in it.
  await db.transaction(async (tx) => {
    await tx.delete(schema.performanceAdDays).where(and(
      eq(schema.performanceAdDays.brandId, config.brandId), eq(schema.performanceAdDays.platform, "META"),
      eq(schema.performanceAdDays.accountId, id), gte(schema.performanceAdDays.day, since), lte(schema.performanceAdDays.day, until),
    ));
    for (let i = 0; i < days.length; i += 500) await tx.insert(schema.performanceAdDays).values(days.slice(i, i + 500));
  });
  for (let i = 0; i < adRows.length; i += 200) {
    await db.insert(schema.performanceAds).values(adRows.slice(i, i + 200)).onConflictDoUpdate({
      target: [schema.performanceAds.brandId, schema.performanceAds.platform, schema.performanceAds.adId],
      set: {
        accountId: sql`excluded.account_id`, adName: sql`excluded.ad_name`, adsetId: sql`excluded.adset_id`, adsetName: sql`excluded.adset_name`,
        campaignId: sql`excluded.campaign_id`, campaignName: sql`excluded.campaign_name`, status: sql`excluded.status`,
        // an ad Meta no longer lists comes back without creative facts: keep what an earlier sync stored
        adCreatedAt: sql`COALESCE(excluded.ad_created_at, performance_ads.ad_created_at)`,
        creativeKey: sql`CASE WHEN excluded.media_type = 'other' AND performance_ads.media_type <> 'other' THEN performance_ads.creative_key ELSE excluded.creative_key END`,
        mediaType: sql`CASE WHEN excluded.media_type = 'other' THEN performance_ads.media_type ELSE excluded.media_type END`,
        thumbnailUrl: sql`COALESCE(excluded.thumbnail_url, performance_ads.thumbnail_url)`,
        link: sql`COALESCE(excluded.link, performance_ads.link)`,
        urlTags: sql`COALESCE(excluded.url_tags, performance_ads.url_tags)`,
        title: sql`COALESCE(excluded.title, performance_ads.title)`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
  }
  for (const n of nameRows) {
    await db.update(schema.performanceAds).set({ adName: n.adName, adsetId: n.adsetId, adsetName: n.adsetName, campaignId: n.campaignId, campaignName: n.campaignName })
      .where(and(eq(schema.performanceAds.brandId, config.brandId), eq(schema.performanceAds.platform, "META"), eq(schema.performanceAds.adId, n.adId)));
  }
  return days.length;
}

/**
 * Status of the account's ads from one light, paged list of the ads Meta delivers right now
 * (effective_status ACTIVE, ids only). Ads in the list become ACTIVE; stored ACTIVE ads missing from
 * it become INACTIVE (paused, in review, deleted, … — the page only needs active or not).
 */
async function refreshStatus(config: PerformanceClientConfig, id: string, token: string): Promise<void> {
  const p = new URLSearchParams({ fields: "id", limit: "200", filtering: JSON.stringify([{ field: "effective_status", operator: "IN", value: ["ACTIVE"] }]) });
  const active = (await pageAll<{ id: string }>(`${GRAPH}/${id}/ads?${p.toString()}`, token, id)).map((a) => a.id);
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE performance_ads SET status = 'INACTIVE'
      WHERE brand_id = ${config.brandId} AND platform = 'META' AND account_id = ${id} AND status = 'ACTIVE'
        ${active.length ? sql`AND ad_id NOT IN (${sql.join(active.map((x) => sql`${x}`), sql`, `)})` : sql``}
    `);
    if (active.length) await tx.execute(sql`
      UPDATE performance_ads SET status = 'ACTIVE'
      WHERE brand_id = ${config.brandId} AND platform = 'META' AND account_id = ${id} AND ad_id IN (${sql.join(active.map((x) => sql`${x}`), sql`, `)})
    `);
  });
}
