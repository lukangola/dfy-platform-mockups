/**
 * Loads what the Performance and Retention pages share for the active brand: the brand's
 * performance config, the sync state per source and the hourly dataset (YTD window, which
 * covers every date range). While a sync runs it polls the status every 3 s and reloads the
 * numbers when the sync ends. Nothing loads until `enabled` (manager or admin, brand unlocked).
 * After a brand switch the previous brand's config and numbers are withheld until the new
 * brand's have loaded, so a page never shows one brand's data under another brand's name or currency.
 */
import { useCallback, useEffect, useState } from "react";
import { getPerformanceConfig, getPerformanceHours, getPerformanceStatus, startPerformanceSync, type PerformanceConfig, type PerformanceSyncState } from "@/lib/api";
import { DAY, range, type Dataset, type RangeKey } from "@shared/performance/engine";

/** The data window a range needs: from the earlier of prev/cur start to now. */
export function windowFor(now: number, key: RangeKey): [number, number] {
  const r = range(now, key);
  // one extra day: the shop's calendar day can start up to 14 h before the browser's
  return [Math.min(r.prev[0], r.cur[0]) - DAY, now];
}

/** `hours: false` skips the hourly dataset (several MB) for pages that do not show it; `data` then stays null. */
export function usePerformanceData(brandId: string | null | undefined, enabled: boolean, { hours: withHours = true }: { hours?: boolean } = {}) {
  const [config, setConfig] = useState<PerformanceConfig | null>(null);
  const [sync, setSync] = useState<PerformanceSyncState[]>([]);
  const [running, setRunning] = useState(false);
  const [secretsKeySet, setSecretsKeySet] = useState(true);
  const [data, setData] = useState<Dataset | null>(null);
  const [source, setSource] = useState<"mock" | "live" | null>(null);
  const [loading, setLoading] = useState(false);
  /** when the state above was loaded (ms): changes with every reload */
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** the brand the state above belongs to */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!brandId || !enabled) return;
    setLoading(true);
    setError(null);
    try {
      const now = Date.now();
      // YTD needs the widest window (this year + the same stretch of last year);
      // fetching it once covers every range, so switching ranges is instant.
      const [from, to] = windowFor(now, "ytd");
      const [cfg, hours] = await Promise.all([
        getPerformanceConfig(brandId),
        withHours ? getPerformanceHours(brandId, from, to) : null,
      ]);
      setConfig(cfg.config);
      setSync(cfg.sync);
      setRunning(cfg.running);
      setSecretsKeySet(cfg.secretsKeySet);
      setData(hours?.dataset ?? null);
      setSource(hours?.source ?? cfg.config.dataSource);
      setLoadedFor(brandId);
      setLoadedAt(now);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [brandId, enabled, withHours]); // enabled: the brand list (and with it the unlock) can arrive after mount

  useEffect(() => { void load(); }, [load]);

  // Refresh: on live data, pull from the connected sources first (the poll below reloads the
  // numbers once the sync is done); on mock data there is nothing to pull, so just reload.
  const refresh = useCallback(async () => {
    if (!brandId || source !== "live") { void load(); return; }
    setError(null);
    try {
      await startPerformanceSync(brandId); // 202 even when a sync is already running
      setRunning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      void load();
    }
  }, [brandId, source, load]);

  // While a sync runs, poll its status every 3s; when it finishes, reload the numbers.
  useEffect(() => {
    if (!running || !brandId) return;
    let cancelled = false;
    const t = setInterval(async () => {
      try {
        const st = await getPerformanceStatus(brandId);
        if (cancelled) return;
        setSync(st.sync);
        if (!st.running) { setRunning(false); void load(); }
      } catch { /* keep polling */ }
    }, 3000);
    return () => { cancelled = true; clearInterval(t); };
  }, [running, brandId, load]);

  const fresh = loadedFor === brandId;
  return {
    config: fresh ? config : null, setConfig, sync: fresh ? sync : [], running: fresh && running, setRunning, secretsKeySet,
    data: fresh ? data : null, source: fresh ? source : null, loadedAt, loading, error, load, refresh,
  };
}
