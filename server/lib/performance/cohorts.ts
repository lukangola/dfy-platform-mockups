// server/lib/performance/cohorts.ts
/**
 * Offer economics: per cohort month × front-end group sums for the cohort view, in one SQL pass.
 *   member  = customer whose first Shopify order is in the synced history (no hidden earlier orders)
 *   group   = product lines in that first order: one → that line, two+ → MULTI, none → OTH
 *   GP      = (subtotal − refunded net) − cost of goods; cost = unit_cost × qty, else line net × (1 − fallback margin)
 * Shared math (eligibility, weighting, payback): shared/performance/cohorts.ts.
 * Cached per brand + region. A config save or a history re-pull drops the cache (the numbers change
 * meaning); a routine sync only marks it stale: the next request gets the stale report at once and
 * recomputes in the background (cohort months barely move between two syncs, a cold query takes seconds).
 * A report computed across a clear is returned but not cached; parallel requests share one query.
 */
import { sql } from "drizzle-orm";
import { db } from "../db.js";
import { OTHER_PRODUCT } from "../../../shared/performance/engine.js";
import { MILESTONES, MULTI_GROUP, STEPS, STEP_DAYS, type CohortResponse, type CohortRow } from "../../../shared/performance/cohorts.js";
import { backfillStart } from "./time.js";
import type { PerformanceClientConfig } from "./config.js";
import { actId } from "./meta.js";

const cache = new Map<string, { at: number; gen: number; value: CohortResponse }>();
const inflight = new Map<string, Promise<CohortResponse>>();
/** bumped by clearCohortCache; a report only enters the cache when the generation it started under is still current */
const generation = new Map<string, number>();
const TTL_MS = 30 * 60_000;

/** soft: keep the reports as stale (served while a fresh one computes); otherwise drop them. */
export function clearCohortCache(brandId: string, opts: { soft?: boolean } = {}): void {
  generation.set(brandId, (generation.get(brandId) ?? 0) + 1);
  if (!opts.soft) for (const k of Array.from(cache.keys())) if (k.startsWith(`${brandId}|`)) cache.delete(k);
  // a query already running reads pre-clear data: later requests start a fresh one
  for (const k of Array.from(inflight.keys())) if (k.startsWith(`${brandId}|`)) inflight.delete(k);
}

export function cohortReport(config: PerformanceClientConfig, region: string | null): Promise<CohortResponse> {
  const key = `${config.brandId}|${region ?? "all"}`;
  const hit = cache.get(key);
  const gen = generation.get(config.brandId) ?? 0;
  if (hit && hit.gen === gen && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.value);
  const running = inflight.get(key) ?? start(config, region, key, gen);
  if (!hit) return running;
  // stale: answer now, the background query refreshes the cache (its errors are logged, not thrown)
  running.catch((err) => console.error(`[performance] cohort refresh failed — ${err instanceof Error ? err.message : String(err)}`));
  return Promise.resolve(hit.value);
}

function start(config: PerformanceClientConfig, region: string | null, key: string, gen: number): Promise<CohortResponse> {
  const p: Promise<CohortResponse> = computeReport(config, region)
    .then((value) => {
      if ((generation.get(config.brandId) ?? 0) === gen) cache.set(key, { at: Date.now(), gen, value });
      return value;
    })
    .finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

/**
 * Ad spend per calendar month ("YYYY-MM" in the shop's time zone) in a region (null = all), from the
 * first synced order's hour on. Shared with the Retention report, which prices customers at the same CAC.
 */
export async function monthlySpend(config: PerformanceClientConfig, region: string | null): Promise<Map<string, number>> {
  const b = config.brandId;
  const tz = config.shopTimezone ?? "UTC";
  // Meta returns hourly breakdowns only for the last ~13 months: before an account's first hourly row,
  // its spend comes from the daily campaign × country rows (identical totals where both exist).
  const countryRegion = Object.entries(config.regionMapping);
  const regionMap = countryRegion.length
    ? sql`VALUES ${sql.join(countryRegion.map(([c, r]) => sql`(${c}::text, ${r}::text)`), sql`, `)}`
    : sql`SELECT NULL::text, NULL::text WHERE FALSE`;
  const accountRegion = config.meta.accounts.length
    ? sql`VALUES ${sql.join(config.meta.accounts.map((a) => sql`(${actId(a.id)}::text, ${a.region}::text)`), sql`, `)}`
    : sql`SELECT NULL::text, NULL::text WHERE FALSE`;
  const spendRows = await db.execute<{ month: string; spend: number }>(sql`
    WITH region_map(country, region) AS (${regionMap}),
    account_region(account_id, region) AS (${accountRegion}),
    hourly_from AS (
      SELECT account_id, MIN(hour) AS t FROM performance_spend_hours
      WHERE brand_id = ${b} AND platform = 'META' GROUP BY account_id
    ), spend AS (
      SELECT hour AS at, region, spend FROM performance_spend_hours WHERE brand_id = ${b}
      UNION ALL
      SELECT d.day_start, COALESCE(rm.region, CASE WHEN d.country = '' THEN ar.region END, 'OTH'), d.spend
      FROM performance_spend_campaign_days d
      LEFT JOIN hourly_from h ON h.account_id = d.account_id
      LEFT JOIN region_map rm ON rm.country = d.country
      LEFT JOIN account_region ar ON ar.account_id = d.account_id
      WHERE d.brand_id = ${b} AND d.platform = 'META' AND (h.t IS NULL OR d.day_end <= h.t)
    )
    SELECT to_char(at AT TIME ZONE ${tz}, 'YYYY-MM') AS month, SUM(spend)::float8 AS spend
    FROM spend
    WHERE TRUE ${region ? sql`AND region = ${region}` : sql``}
      -- the month holding the first synced order only counts spend from that order's hour on
      AND at >= (SELECT date_trunc('hour', MIN(created_at)) FROM performance_orders
                 WHERE brand_id = ${b} AND channel = 'shopify' AND cancelled = FALSE AND test = FALSE)
    GROUP BY 1
  `);
  return new Map(spendRows.rows.map((r) => [r.month, Number(r.spend)]));
}

async function computeReport(config: PerformanceClientConfig, region: string | null): Promise<CohortResponse> {
  const b = config.brandId;
  const tz = config.shopTimezone ?? "UTC";
  const other = config.otherFallbackMargin ?? 0;
  const regionFilter = region ? sql`AND f.region = ${region}` : sql``;
  const marginRows = config.productLines.length
    ? sql`VALUES ${sql.join(config.productLines.map((l) => sql`(${l.key}::text, ${l.fallbackMargin}::numeric)`), sql`, `)}`
    : sql`SELECT NULL::text, NULL::numeric WHERE FALSE`;
  const gpCols = sql.raw(MILESTONES.map((m) => `SUM(gp) FILTER (WHERE age <= ${m})::float8 AS d${m}`).join(", "));
  const stepCols = sql.raw(`ARRAY[${Array.from({ length: STEPS }, (_, i) => `COALESCE(SUM(gp) FILTER (WHERE age <= ${(i + 1) * STEP_DAYS}), 0)`).join(", ")}]::float8[] AS steps`);

  type GroupRow = Record<string, unknown> & { cohort: string; grp: string; customers: number; steps: number[]; net_sales: number; est_sales: number };
  const rows = await db.execute<GroupRow>(sql`
    WITH o AS (
      SELECT id, customer_key, created_at, region, COALESCE(subtotal_price, total_price) - refunded_net AS net_sales
      FROM performance_orders
      WHERE brand_id = ${b} AND channel = 'shopify' AND cancelled = FALSE AND test = FALSE AND customer_key IS NOT NULL
    ), first AS (
      SELECT DISTINCT ON (customer_key) customer_key, id AS first_id, created_at AS first_at, region
      FROM o ORDER BY customer_key, created_at, id
    ), members AS (
      -- anti-join (no performance_customers row = 0 hidden orders): keeps the row estimate sane
      SELECT f.* FROM first f
      WHERE NOT EXISTS (SELECT 1 FROM performance_customers c WHERE c.brand_id = ${b} AND c.customer_key = f.customer_key AND c.hidden_orders > 0) ${regionFilter}
    ), grp AS MATERIALIZED (
      -- carries first_at so per_order needs no second join with members (a 1-row misestimate there
      -- made the planner nested-loop members × orders: CA 9 s → 0.4 s)
      SELECT m.customer_key, m.first_at,
             COUNT(DISTINCT l.product_line) FILTER (WHERE l.product_line <> ${OTHER_PRODUCT.key}) AS n,
             MAX(l.product_line) FILTER (WHERE l.product_line <> ${OTHER_PRODUCT.key}) AS one
      FROM members m LEFT JOIN performance_order_lines l ON l.order_id = m.first_id
      GROUP BY m.customer_key, m.first_at
    ), margins(pl, m) AS (${marginRows}),
    order_cost AS (
      SELECT l.order_id,
             SUM(CASE WHEN l.unit_cost IS NOT NULL THEN l.unit_cost * l.quantity ELSE l.net * (1 - COALESCE(mg.m, ${other}::numeric)) END) AS cogs,
             COALESCE(SUM(l.net) FILTER (WHERE l.unit_cost IS NULL), 0) AS est_net,
             SUM(l.net) AS line_net
      FROM performance_order_lines l LEFT JOIN margins mg ON mg.pl = l.product_line
      WHERE l.brand_id = ${b}
      GROUP BY l.order_id
    ), per_order AS (
      SELECT g.customer_key,
             to_char(g.first_at AT TIME ZONE ${tz}, 'YYYY-MM') AS cohort,
             CASE WHEN g.n = 0 THEN ${OTHER_PRODUCT.key} WHEN g.n = 1 THEN g.one ELSE ${MULTI_GROUP} END AS grp,
             EXTRACT(EPOCH FROM (o.created_at - g.first_at)) / 86400.0 AS age,
             o.net_sales - COALESCE(oc.cogs, o.net_sales * (1 - ${other}::numeric)) AS gp,
             o.net_sales,
             CASE WHEN COALESCE(oc.line_net, 0) > 0 THEN o.net_sales * oc.est_net / oc.line_net ELSE o.net_sales END AS est_sales
      FROM grp g
      JOIN o ON o.customer_key = g.customer_key
      LEFT JOIN order_cost oc ON oc.order_id = o.id
    )
    SELECT cohort, grp, COUNT(DISTINCT customer_key)::int AS customers, ${gpCols}, ${stepCols},
           SUM(net_sales)::float8 AS net_sales, SUM(est_sales)::float8 AS est_sales
    FROM per_order GROUP BY 1, 2
  `);

  const spendBy = await monthlySpend(config, region);
  const [meta] = (await db.execute<{ first_ms: number | null; no_customer: number }>(sql`
    SELECT (EXTRACT(EPOCH FROM MIN(created_at)) * 1000)::float8 AS first_ms,
           (COUNT(*) FILTER (WHERE customer_key IS NULL))::int AS no_customer
    FROM performance_orders WHERE brand_id = ${b} AND channel = 'shopify' AND cancelled = FALSE AND test = FALSE
  `)).rows;

  const byMonth = new Map<string, CohortRow>();
  for (const r of rows.rows) {
    const row = byMonth.get(r.cohort) ?? { month: r.cohort, spend: spendBy.get(r.cohort) ?? 0, customers: 0, byGroup: {} };
    const gp: Record<string, number> = {};
    for (const m of MILESTONES) gp[String(m)] = Number(r[`d${m}`] ?? 0);
    row.byGroup[r.grp] = { customers: Number(r.customers), gp, steps: (r.steps ?? []).map(Number), netSales: Number(r.net_sales ?? 0), estimatedNetSales: Number(r.est_sales ?? 0) };
    row.customers += Number(r.customers);
    byMonth.set(r.cohort, row);
  }

  const groups = [
    ...config.productLines.map((l) => ({ key: l.key, label: `${l.label} only` })),
    ...(config.productLines.length >= 2 ? [{ key: MULTI_GROUP, label: config.productLines.length === 2 ? "Both" : "Multiple" }] : []),
    { key: OTHER_PRODUCT.key, label: "Other" },
  ];
  const first = meta?.first_ms != null ? new Date(Number(meta.first_ms)) : null;
  const value: CohortResponse = {
    currency: config.shopCurrency ?? "EUR",
    timezone: tz,
    nowMs: Date.now(),
    history: { from: first ? first.toISOString() : null, fullHistory: first != null && first.getTime() <= backfillStart().getTime() + 3 * 86_400_000 },
    marginsSet: config.otherFallbackMargin != null && config.productLines.every((l) => l.fallbackMargin != null),
    excludedNoCustomer: Number(meta?.no_customer ?? 0),
    groups,
    cohorts: Array.from(byMonth.values()).sort((a, b2) => a.month.localeCompare(b2.month)),
  };
  return value;
}
