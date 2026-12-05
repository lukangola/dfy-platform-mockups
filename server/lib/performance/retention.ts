// server/lib/performance/retention.ts
/**
 * Retention report: loads the brand's Shopify orders once and hands them to the shared builder
 * (shared/performance/retention.ts), which counts repeats, subscriptions and value per first-order
 * month. Read-only on our own tables; nothing is fetched from Shopify here.
 *
 * One load builds the report for every country selection (all, each region, OTH), because the
 * expensive part is reading ~100k orders, not counting them. Cached per brand like the cohort
 * report: a config save or a history re-pull drops the cache, a routine sync only marks it stale
 * (the next request gets the stale report at once and a fresh one is built in the background).
 */
import { sql } from "drizzle-orm";
import { db } from "../db.js";
import { OTHER_PRODUCT } from "../../../shared/performance/engine.js";
import { buildRetention, type RetOrder, type RetentionResponse } from "../../../shared/performance/retention.js";
import { backfillStart } from "./time.js";
import { monthlySpend } from "./cohorts.js";
import type { PerformanceClientConfig } from "./config.js";

type Reports = Map<string, RetentionResponse>; // region key, "all" for every country
const cache = new Map<string, { at: number; gen: number; value: Reports }>();
const inflight = new Map<string, Promise<Reports>>();
/** bumped by clearRetentionCache; a result only enters the cache when the generation it started under is still current */
const generation = new Map<string, number>();
const TTL_MS = 30 * 60_000;
const ALL = "all";

/** soft: keep the reports as stale (served while fresh ones are built); otherwise drop them. */
export function clearRetentionCache(brandId: string, opts: { soft?: boolean } = {}): void {
  generation.set(brandId, (generation.get(brandId) ?? 0) + 1);
  if (!opts.soft) cache.delete(brandId);
  inflight.delete(brandId); // a load already running reads pre-clear data: later requests start a fresh one
}

export async function retentionReport(config: PerformanceClientConfig, region: string | null): Promise<RetentionResponse> {
  const key = config.brandId;
  const hit = cache.get(key);
  const gen = generation.get(key) ?? 0;
  const pick = (r: Reports): RetentionResponse => {
    const v = r.get(region ?? ALL);
    if (!v) throw new Error(`No retention report for region "${region}"`);
    return v;
  };
  if (hit && hit.gen === gen && Date.now() - hit.at < TTL_MS) return pick(hit.value);
  const running = inflight.get(key) ?? start(config, key, gen);
  if (!hit) return pick(await running);
  running.catch((err) => console.error(`[performance] retention refresh failed — ${err instanceof Error ? err.message : String(err)}`));
  return pick(hit.value);
}

function start(config: PerformanceClientConfig, key: string, gen: number): Promise<Reports> {
  const p: Promise<Reports> = computeReports(config)
    .then((value) => {
      if ((generation.get(key) ?? 0) === gen) cache.set(key, { at: Date.now(), gen, value });
      return value;
    })
    .finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

async function computeReports(config: PerformanceClientConfig): Promise<Reports> {
  const b = config.brandId;
  const tz = config.shopTimezone ?? "UTC";
  const other = config.otherFallbackMargin ?? 0;
  const nowMs = Date.now();
  const marginRows = config.productLines.length
    ? sql`VALUES ${sql.join(config.productLines.map((l) => sql`(${l.key}::text, ${l.fallbackMargin}::numeric)`), sql`, `)}`
    : sql`SELECT NULL::text, NULL::numeric WHERE FALSE`;

  // Every countable order with its gross profit (same formula as the cohort report) and its product lines.
  type Row = { id: string; c: string; t: number; r: string; net: number; gp: number; kind: string | null; iv: number | null; nc: boolean; pl: string[] | null };
  const rows = (await db.execute<Row>(sql`
    WITH margins(pl, m) AS (${marginRows}),
    order_cost AS (
      SELECT l.order_id,
             SUM(CASE WHEN l.unit_cost IS NOT NULL THEN l.unit_cost * l.quantity ELSE l.net * (1 - COALESCE(mg.m, ${other}::numeric)) END) AS cogs,
             ARRAY_AGG(DISTINCT l.product_line) FILTER (WHERE l.product_line <> ${OTHER_PRODUCT.key}) AS pl
      FROM performance_order_lines l LEFT JOIN margins mg ON mg.pl = l.product_line
      WHERE l.brand_id = ${b}
      GROUP BY l.order_id
    ), o AS (
      SELECT id, customer_key, created_at, region, subscription_kind, plan_interval_days, is_new_customer,
             COALESCE(subtotal_price, total_price) - refunded_net AS net_sales
      FROM performance_orders
      WHERE brand_id = ${b} AND channel = 'shopify' AND cancelled = FALSE AND test = FALSE AND customer_key IS NOT NULL
    )
    SELECT o.id::text AS id, o.customer_key AS c, (EXTRACT(EPOCH FROM o.created_at) * 1000)::float8 AS t, o.region AS r,
           o.net_sales::float8 AS net,
           (o.net_sales - COALESCE(oc.cogs, o.net_sales * (1 - ${other}::numeric)))::float8 AS gp,
           o.subscription_kind AS kind, o.plan_interval_days AS iv, o.is_new_customer AS nc, oc.pl
    FROM o LEFT JOIN order_cost oc ON oc.order_id = o.id
  `)).rows;

  // Line items of the last 30 days: net sales per product line, and the part bought on a plan.
  const lineRows = (await db.execute<{ id: string; pl: string; net: number; plan_net: number }>(sql`
    SELECT l.order_id::text AS id, l.product_line AS pl, SUM(l.net)::float8 AS net,
           COALESCE(SUM(l.net) FILTER (WHERE l.plan_interval_days IS NOT NULL), 0)::float8 AS plan_net
    FROM performance_order_lines l JOIN performance_orders o ON o.id = l.order_id
    WHERE l.brand_id = ${b} AND o.channel = 'shopify' AND o.cancelled = FALSE AND o.test = FALSE AND o.customer_key IS NOT NULL
      AND o.created_at >= ${new Date(nowMs - 31 * 86_400_000).toISOString()}::timestamptz
      AND l.product_line <> ${OTHER_PRODUCT.key}
    GROUP BY 1, 2
  `)).rows;
  const lines = new Map<string, Record<string, [number, number]>>();
  for (const l of lineRows) (lines.get(l.id) ?? lines.set(l.id, {}).get(l.id)!)[l.pl] = [Number(l.net), Number(l.plan_net)];

  const hidden = new Set((await db.execute<{ key: string }>(sql`
    SELECT customer_key AS key FROM performance_customers WHERE brand_id = ${b} AND hidden_orders > 0
  `)).rows.map((r) => r.key));
  const [meta] = (await db.execute<{ first_ms: number | null; no_customer: number }>(sql`
    SELECT (EXTRACT(EPOCH FROM MIN(created_at)) * 1000)::float8 AS first_ms,
           (COUNT(*) FILTER (WHERE customer_key IS NULL))::int AS no_customer
    FROM performance_orders WHERE brand_id = ${b} AND channel = 'shopify' AND cancelled = FALSE AND test = FALSE
  `)).rows;

  const orders: RetOrder[] = rows.map((r) => ({
    c: r.c, t: Number(r.t), r: r.r, net: Number(r.net), gp: Number(r.gp),
    k: r.kind === "renewal" ? 2 : r.kind === "first" ? 1 : 0,
    iv: r.iv == null ? null : Number(r.iv), pl: r.pl ?? [], nc: Boolean(r.nc), ln: lines.get(r.id),
  }));
  const first = meta?.first_ms != null ? new Date(Number(meta.first_ms)) : null;
  const shared = {
    currency: config.shopCurrency ?? "EUR",
    history: { from: first ? first.toISOString() : null, fullHistory: first != null && first.getTime() <= backfillStart().getTime() + 3 * 86_400_000 },
    markersAt: config.subscriptionMarkersAt ? config.subscriptionMarkersAt.toISOString() : null,
    marginsSet: config.otherFallbackMargin != null && config.productLines.every((l) => l.fallbackMargin != null),
    excludedNoCustomer: Number(meta?.no_customer ?? 0),
  };
  const productLines = config.productLines.map((l) => ({ key: l.key, label: l.label }));

  const out: Reports = new Map();
  for (const region of [null, ...config.regions.map((x) => x.key), "OTH"]) {
    if (out.has(region ?? ALL)) continue;
    const spend = await monthlySpend(config, region);
    const core = buildRetention(orders, { region, tz, nowMs, lines: productLines, hidden, spendByMonth: Object.fromEntries(spend) });
    out.set(region ?? ALL, { ...core, ...shared });
  }
  return out;
}
