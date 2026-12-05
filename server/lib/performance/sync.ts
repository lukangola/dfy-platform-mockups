/**
 * Sync orchestration: pulls Shopify orders, Meta spend, Google spend and Amazon orders for a
 * brand into the performance_* tables and records freshness per source.
 *
 *   runBrandSync(brandId)      — one pass over every connected source (serial, per source
 *                                status running → ok | error; sources that aren't connected
 *                                are skipped and shown as "not connected")
 *   startPerformanceSyncLoop() — every minute, run brands whose source is live and whose
 *                                last successful sync is older than sync_every_minutes
 *
 * No source may run forever: a request or database call whose connection died (laptop sleep,
 * network change) never answers, and the brand would stay "syncing…" until the server restarts.
 * Each source is therefore cut off after SOURCE_TIMEOUT_MS (first pulls: BACKFILL_TIMEOUT_MS),
 * marked as an error, and retried by the next loop tick.
 */
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db.js";
import { amazonConnected, getClientConfig, liveBrandIds, type PerformanceClientConfig, shopifyConnected } from "./config.js";
import { syncAmazonOrders } from "./amazon.js";
import { syncGoogleSpend } from "./googleAds.js";
import { syncMetaSpend } from "./meta.js";
import { syncShopifyOrders } from "./shopify.js";
import { clearCohortCache } from "./cohorts.js";
import { clearRetentionCache } from "./retention.js";

export type SyncSource = "shopify" | "meta" | "google" | "amazon";
/** Amazon last: its first backfill is slow (Orders API rate limits) and must not hold up the spend sources. */
export const SYNC_SOURCES: SyncSource[] = ["shopify", "meta", "google", "amazon"];

const running = new Set<string>(); // brandIds with a sync in flight

/** Regular (incremental) runs take seconds; Amazon's rate-limited Orders API gets more room. */
const SOURCE_TIMEOUT_MS: Record<SyncSource, number> = { shopify: 10 * 60_000, meta: 10 * 60_000, google: 10 * 60_000, amazon: 30 * 60_000 };
/** First pull / full re-sync of a source (whole history). */
const BACKFILL_TIMEOUT_MS = 3 * 60 * 60_000;

/** Reject when `work` has not settled after `ms` (the work itself cannot be cancelled; a hung call just stays pending). */
function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not finish within ${Math.round(ms / 60_000)} min (connection lost?). The next run retries.`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export type SyncStateRow = typeof schema.performanceSyncState.$inferSelect;

export async function getSyncStates(brandId: string): Promise<SyncStateRow[]> {
  return db.select().from(schema.performanceSyncState).where(eq(schema.performanceSyncState.brandId, brandId));
}

async function upsertState(brandId: string, source: SyncSource, set: Partial<typeof schema.performanceSyncState.$inferInsert>): Promise<void> {
  await db.insert(schema.performanceSyncState).values({ brandId, source, ...set }).onConflictDoUpdate({
    target: [schema.performanceSyncState.brandId, schema.performanceSyncState.source],
    set,
  });
}

function isConnected(config: PerformanceClientConfig, source: SyncSource): boolean {
  if (source === "shopify") return shopifyConnected(config);
  if (source === "amazon") return amazonConnected(config);
  if (source === "meta") return Boolean(config.meta.token && config.meta.accounts.length);
  return Boolean(config.google.refreshToken && config.google.clientId && config.google.clientSecret && config.google.accounts.length);
}

export function isSyncRunning(brandId: string): boolean {
  return running.has(brandId);
}

function logSyncError(brandName: string, what: string, err: unknown): void {
  console.error(`[performance] ${brandName}: ${what} failed — ${err instanceof Error ? err.message : String(err)}`);
}

/** Run every connected source for the brand. Resolves when all are done; never throws (errors land in sync_state). */
export async function runBrandSync(brandId: string, brandName: string, opts: { full?: boolean; history?: boolean } = {}): Promise<void> {
  if (running.has(brandId)) return;
  running.add(brandId);
  try {
    const config = await getClientConfig(brandId, brandName);
    const states = await getSyncStates(brandId);
    for (const source of SYNC_SOURCES) {
      if (!isConnected(config, source)) {
        await upsertState(brandId, source, { status: "idle", error: null }).catch((err) => logSyncError(brandName, `${source} state write`, err));
        continue;
      }
      const prev = states.find((s) => s.source === source);
      const startedAt = new Date();
      try {
        await upsertState(brandId, source, { status: "running", lastStartedAt: startedAt, error: null });
        let rows = 0;
        // history: re-pull Shopify from the backfill start on top of the stored rows (no wipe) — used once
        // after "Read all orders" is granted, so the cohort view sees every customer's first order.
        const repull = opts.full || (opts.history === true && source === "shopify");
        let cursor: string | null = repull ? null : (prev?.cursor ?? null);
        const lastSynced = opts.full ? null : (prev?.lastSyncedAt ?? null);
        const limit = repull || !prev?.lastSyncedAt ? BACKFILL_TIMEOUT_MS : SOURCE_TIMEOUT_MS[source];
        const work = async (): Promise<void> => {
          if (source === "shopify") {
            // cached lifetime order counts (hidden_orders) go stale once older orders become visible; they are refetched at the end of the sync
            if (repull) await db.delete(schema.performanceCustomers).where(eq(schema.performanceCustomers.brandId, brandId));
            const r = await syncShopifyOrders(config, cursor);
            rows = r.rows; cursor = r.cursor;
          } else if (source === "amazon") {
            const r = await syncAmazonOrders(config, opts.full ? null : cursor);
            rows = r.rows; cursor = r.cursor;
          } else if (source === "meta") {
            rows = (await syncMetaSpend(config, lastSynced)).rows;
          } else {
            rows = (await syncGoogleSpend(config, lastSynced)).rows;
          }
        };
        await withTimeout(work(), limit, `${source} sync`);
        // Plain number: the same `set` also feeds INSERT ... VALUES, where a column reference
        // ("rows_total + n") is invalid — the first run of a brand used to fail right here.
        await upsertState(brandId, source, {
          status: "ok", lastSyncedAt: startedAt, cursor, error: null,
          rowsTotal: (opts.full ? 0 : (prev?.rowsTotal ?? 0)) + rows,
        });
        console.log(`[performance] ${brandName}: ${source} synced ${rows} rows in ${((Date.now() - startedAt.getTime()) / 1000).toFixed(1)}s`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[performance] ${brandName}: ${source} failed — ${message}`);
        // the status write can fail too (database down): log it and go on with the next source
        await upsertState(brandId, source, { status: "error", error: message.slice(0, 1000) }).catch((e) => logSyncError(brandName, `${source} state write`, e));
      }
    }
  } catch (err) {
    // callers fire this without awaiting (`void runBrandSync(...)`): a rejection here would crash the whole API
    logSyncError(brandName, "sync", err);
  } finally {
    running.delete(brandId);
    // a routine sync adds a few orders: keep serving the cached cohorts while they recompute
    try { clearCohortCache(brandId, { soft: !(opts.full || opts.history) }); clearRetentionCache(brandId, { soft: !(opts.full || opts.history) }); } catch (err) { console.error(`[performance] ${brandName}: clearing cohort cache failed — ${err instanceof Error ? err.message : String(err)}`); }
  }
}

/** Background loop: keeps live brands fresh. Call once at boot (only when the feature is enabled). */
export function startPerformanceSyncLoop(): void {
  const tick = async () => {
    try {
      const ids = await liveBrandIds();
      for (const brandId of ids) {
        if (running.has(brandId)) continue;
        const config = await getClientConfig(brandId, brandId);
        const states = await getSyncStates(brandId);
        const connected = SYNC_SOURCES.filter((s) => isConnected(config, s));
        if (!connected.length) continue;
        const due = connected.some((s) => {
          const st = states.find((x) => x.source === s);
          if (!st?.lastSyncedAt) return true;
          return Date.now() - st.lastSyncedAt.getTime() > config.syncEveryMinutes * 60_000;
        });
        if (!due) continue;
        const [brand] = await db.select({ name: schema.brands.name }).from(schema.brands).where(eq(schema.brands.id, brandId)).limit(1);
        void runBrandSync(brandId, brand?.name ?? brandId);
      }
    } catch (err) {
      console.error("[performance] sync loop error", err);
    }
  };
  setTimeout(() => void tick(), 15_000);
  setInterval(() => void tick(), 60_000);
}

/** Reset a brand's live data (used by "Full re-sync"). */
export async function clearBrandData(brandId: string): Promise<void> {
  await db.delete(schema.performanceOrderLines).where(eq(schema.performanceOrderLines.brandId, brandId));
  await db.delete(schema.performanceOrders).where(eq(schema.performanceOrders.brandId, brandId));
  await db.delete(schema.performanceSpendHours).where(eq(schema.performanceSpendHours.brandId, brandId));
  await db.delete(schema.performanceSpendCampaignDays).where(eq(schema.performanceSpendCampaignDays.brandId, brandId));
  await db.delete(schema.performanceVariantCosts).where(eq(schema.performanceVariantCosts.brandId, brandId));
  await db.update(schema.performanceSyncState).set({ cursor: null, lastSyncedAt: null, rowsTotal: 0, status: "idle", error: null })
    .where(and(eq(schema.performanceSyncState.brandId, brandId)));
}
