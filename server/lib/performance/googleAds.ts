/**
 * Google Ads API → performance_spend_hours (platform GOOG).
 * OAuth refresh-token flow (OAuth client + refresh token, optional
 * MCC login-customer-id), GAQL searchStream on the customer resource segmented by
 * date + hour, converted from the account's time zone to UTC hour buckets.
 * Country split (like Meta): Google refuses segments.hour on its location reports, so a second,
 * daily query on user_location_view (the user's physical country, all campaign types incl.
 * Performance Max; it adds up to the account total) gives each day's spend per country. Every hour
 * is pro-rated by that day's country shares and stored with its country and the region it maps to
 * (like orders). Days without country rows fall back to the account's configured region
 * (country ""). A chunk replaces the account's rows in its window.
 * API version: GOOGLE_ADS_API_VERSION (default v26) — bump when Google sunsets it.
 * Developer tokens were retired by Google on 9 Sep 2026: API access is now granted to the
 * Google Cloud project that owns the OAuth client (Explorer access or higher for production
 * accounts). A stored legacy token is still sent, Google ignores it.
 */
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "../db.js";
import type { PerformanceClientConfig } from "./config.js";
import { countryShares, splitHour, type SpendRow } from "./meta.js";
import { regionFor } from "./shopify.js";
import { backfillStart, dateChunks, zonedHourToUtcMs } from "./time.js";

export const GOOGLE_ADS_API_VERSION = process.env.GOOGLE_ADS_API_VERSION ?? "v26";

async function accessToken(config: PerformanceClientConfig): Promise<string> {
  const { clientId, clientSecret, refreshToken } = config.google;
  if (!clientId || !clientSecret) throw new Error("Google Ads: paste the OAuth client id and client secret first, then click Connect Google");
  if (!refreshToken) throw new Error("Google Ads: not connected yet — click Connect Google, then test again");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(`Google OAuth: ${body.error_description ?? body.error ?? res.statusText}`);
  return body.access_token;
}

export function digits(id: string): string {
  return id.replace(/\D/g, "");
}

interface GaqlRow {
  segments?: { date?: string; hour?: number };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string };
  customer?: { timeZone?: string; currencyCode?: string; descriptiveName?: string };
  userLocationView?: { countryCriterionId?: string };
  geoTargetConstant?: { id?: string; countryCode?: string };
}

async function searchStream(config: PerformanceClientConfig, token: string, customerId: string, query: string): Promise<GaqlRow[]> {
  const { developerToken, loginCustomerId } = config.google;
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (developerToken) headers["developer-token"] = developerToken;
  if (loginCustomerId) headers["login-customer-id"] = digits(loginCustomerId);
  const res = await fetch(`https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${digits(customerId)}/googleAds:searchStream`, {
    method: "POST", headers, body: JSON.stringify({ query }),
  });
  const body = (await res.json().catch(() => ({}))) as Array<{ results?: GaqlRow[] }> | { error?: { message?: string; details?: unknown } };
  if (!res.ok) {
    const err = (body as { error?: { message?: string } }).error;
    throw new Error(`Google Ads API ${res.status}: ${err?.message ?? res.statusText}`);
  }
  return (body as Array<{ results?: GaqlRow[] }>).flatMap((chunk) => chunk.results ?? []);
}

export async function testGoogle(config: PerformanceClientConfig): Promise<{ ok: true; accounts: Array<{ id: string; name: string; timezone: string; currency: string }> }> {
  if (!config.google.accounts.length) throw new Error("Add at least one Google Ads customer id (digits → region)");
  const token = await accessToken(config);
  const out = [];
  for (const a of config.google.accounts) {
    const rows = await searchStream(config, token, a.id, "SELECT customer.descriptive_name, customer.time_zone, customer.currency_code FROM customer LIMIT 1");
    const c = rows[0]?.customer;
    out.push({ id: digits(a.id), name: c?.descriptiveName ?? digits(a.id), timezone: c?.timeZone ?? "UTC", currency: c?.currencyCode ?? "" });
  }
  return { ok: true, accounts: out };
}

/** Google's country criterion ids (2124, 2840, …) → ISO codes (CA, US, …); one small lookup per sync. */
async function countryCodes(config: PerformanceClientConfig, token: string, customerId: string): Promise<Map<string, string>> {
  const rows = await searchStream(config, token, customerId, "SELECT geo_target_constant.id, geo_target_constant.country_code FROM geo_target_constant WHERE geo_target_constant.target_type = 'Country'");
  const out = new Map<string, string>();
  for (const r of rows) {
    const id = r.geoTargetConstant?.id, cc = r.geoTargetConstant?.countryCode;
    if (id && cc) out.set(String(id), cc.toUpperCase());
  }
  return out;
}

/** Spend rows synced before the country split carry country "": such an account gets one full re-pull. */
async function needsCountryBackfill(brandId: string, accountId: string): Promise<boolean> {
  const [r] = (await db.execute<{ legacy: string; split: string }>(sql`
    SELECT COUNT(*) FILTER (WHERE country = '' AND spend > 0)::text AS legacy, COUNT(*) FILTER (WHERE country <> '')::text AS split
    FROM performance_spend_hours WHERE brand_id = ${brandId} AND platform = 'GOOG' AND account_id = ${accountId}
  `)).rows;
  return Number(r?.legacy ?? 0) > 0 && Number(r?.split ?? 0) === 0;
}

export async function syncGoogleSpend(config: PerformanceClientConfig, lastSyncedAt: Date | null, onProgress?: (rows: number) => void): Promise<{ rows: number }> {
  if (!config.google.accounts.length) throw new Error("Google Ads: no customer ids configured");
  const token = await accessToken(config);
  const incrementalFrom = lastSyncedAt ? new Date(lastSyncedAt.getTime() - 3 * 86_400_000) : backfillStart();
  const to = new Date();
  let rows = 0;
  let codes: Map<string, string> | null = null;
  for (const acct of config.google.accounts) {
    const cid = digits(acct.id);
    const tzRows = await searchStream(config, token, cid, "SELECT customer.time_zone FROM customer LIMIT 1");
    const tz = tzRows[0]?.customer?.timeZone ?? "UTC";
    codes ??= await countryCodes(config, token, cid);
    const from = (await needsCountryBackfill(config.brandId, cid)) ? backfillStart() : incrementalFrom;
    for (const [a, b] of dateChunks(from, to, 90)) {
      const hourly = await searchStream(config, token, cid, `SELECT segments.date, segments.hour, metrics.cost_micros, metrics.impressions, metrics.clicks FROM customer WHERE segments.date BETWEEN '${a}' AND '${b}'`);
      const byCountry = await searchStream(config, token, cid, `SELECT user_location_view.country_criterion_id, segments.date, metrics.cost_micros FROM user_location_view WHERE segments.date BETWEEN '${a}' AND '${b}'`);
      const shares = countryShares(byCountry.flatMap((r) => {
        const date = r.segments?.date;
        const country = codes!.get(String(r.userLocationView?.countryCriterionId ?? ""));
        return date && country ? [{ date_start: date, country, spend: String(Number(r.metrics?.costMicros ?? 0) / 1_000_000) }] : [];
      }));
      const values: SpendRow[] = hourly.flatMap((r) => {
        const date = r.segments?.date, hour = r.segments?.hour;
        if (!date || hour == null) return [];
        const spend = Number(r.metrics?.costMicros ?? 0) / 1_000_000;
        const impressions = r.metrics?.impressions != null ? Number(r.metrics.impressions) : null;
        const clicks = r.metrics?.clicks != null ? Number(r.metrics.clicks) : null;
        const base = { brandId: config.brandId, platform: "GOOG", accountId: cid, hour: new Date(zonedHourToUtcMs(date, Number(hour), tz)) };
        const day = shares.get(date);
        if (!day) return [{ ...base, country: "", region: acct.region, spend: spend.toFixed(4), impressions, clicks }];
        return splitHour(spend, impressions, clicks, day).map((x) => ({
          ...base, country: x.country, region: regionFor(x.country, config.regionMapping), spend: x.spend.toFixed(4), impressions: x.impressions, clicks: x.clicks,
        }));
      });
      // The chunk's window is re-pulled as a whole: replace the account's rows in it (stale country slices go away).
      const winFrom = new Date(zonedHourToUtcMs(a, 0, tz)), winTo = new Date(zonedHourToUtcMs(b, 23, tz) + 3_600_000);
      await db.transaction(async (tx) => {
        await tx.delete(schema.performanceSpendHours).where(and(
          eq(schema.performanceSpendHours.brandId, config.brandId), eq(schema.performanceSpendHours.platform, "GOOG"),
          eq(schema.performanceSpendHours.accountId, cid), gte(schema.performanceSpendHours.hour, winFrom), lt(schema.performanceSpendHours.hour, winTo),
        ));
        for (let i = 0; i < values.length; i += 500) await tx.insert(schema.performanceSpendHours).values(values.slice(i, i + 500));
      });
      rows += values.length; onProgress?.(rows);
    }
  }
  return { rows };
}
