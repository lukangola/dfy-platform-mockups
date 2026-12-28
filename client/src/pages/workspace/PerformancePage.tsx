/**
 * DESIGN: Studio Control Room — Performance
 *
 * Ecom performance dashboard for the ACTIVE brand: 14 KPI cards with
 * hourly/daily sparklines, date range (Today / Yesterday / Last 3, 7, 30 days /
 * This month / Year to date / Custom start and end date), compare
 * to the previous period of equal length, country filter, by-region table and
 * by-ad-platform table. Layout and behaviour ported from the reference
 * dashboard (performance-dashboard repo, index.html); metrics come from the
 * shared engine (`@shared/performance/engine`), data from
 * GET /api/performance/hours (mock today, live per client later).
 *
 * Reconciliation invariants (the dashboard is wrong if any breaks):
 *   - every KPI card == the Total row's matching column (same agg → same numbers)
 *   - region rows sum to the Total row for additive columns
 *   - platform-table spend == the Meta / Google / TikTok columns of the Total row
 *
 * Deltas: green = good direction, red = bad; cost metrics invert (lower NCPA is
 * green); spend is neutral (grey). Spec: INANA_DASHBOARD_SPEC.md.
 *
 * Access: managers + admins, on brands an admin unlocked in Settings → Clients
 * (brands.performance_enabled). Locked brands show a lock screen here and the
 * API answers 403, so a hand-typed URL can't bypass it.
 */
import { useMemo, useRef, useState } from "react";
import { BarChart3, Calendar, Loader2, RefreshCw, ShieldAlert, Lock, AlertTriangle, Plug, ChevronDown, ChevronUp, LineChart as LineChartIcon, Maximize2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useBrand } from "@/contexts/BrandContext";
import { usePerformanceData } from "@/hooks/usePerformanceData";
import { EmptyState, SegButton, selectCls } from "@/components/PerformanceUi";
import PerformanceSourcesPanel, { relTime } from "@/components/PerformanceSourcesPanel";
import PerformanceChartDialog, { type ChartMetric } from "@/components/PerformanceChartDialog";
import {
  PLATFORMS, RANGE_LABELS, HOUR, DAY,
  agg, aggProduct, hourOfDay, metrics, range, customRange, shiftDays, ymdOf, ymdStart, series, platSeries, platformStats,
  money, validTimeZone, num, ratio, pct, delta, fmtDelta,
  type Dataset, type Grain, type Metrics, type MetricKey, type RangeKey, type RegionKey, type Sums,
} from "@shared/performance/engine";

// ─────────────────────────────────────────────────────────────────────────────
// Column / card definitions (mirror the reference exactly — no extra KPIs)
// ─────────────────────────────────────────────────────────────────────────────

/** `cur` = the shop's currency code; ignored by the non-money formatters. */
type Fmt = (v: number | null | undefined, cur: string) => string;
/** up: true = higher is good, false = lower is good (costs), null = neutral (spend). */
interface MetricDef { k: MetricKey | "pMETA" | "pGOOG" | "pTT"; label: string; fmt: Fmt; up: boolean | null }

const eur0: Fmt = (v, cur) => money(v, undefined, cur);
const eur2: Fmt = (v, cur) => money(v, 2, cur);

const CARDS: MetricDef[] = [
  { k: "revenue", label: "Total revenue", fmt: eur0, up: true },
  { k: "ncRevenue", label: "New customer revenue", fmt: eur0, up: true },
  { k: "cm", label: "Total CM", fmt: eur0, up: true },
  { k: "ncRoas", label: "NC ROAS", fmt: ratio, up: true },
  { k: "ncpa", label: "NCPA", fmt: eur2, up: false },
  { k: "ncCm", label: "NC CM", fmt: eur0, up: true },
  { k: "rcCm", label: "RC CM", fmt: eur0, up: true },
  { k: "spend", label: "Ad spend", fmt: eur0, up: null },
  { k: "cmPct", label: "CM%", fmt: pct, up: true },
  { k: "ncCmPct", label: "NC CM%", fmt: pct, up: true },
  { k: "ncOrders", label: "NC orders", fmt: num, up: true },
  { k: "rcOrders", label: "RC orders", fmt: num, up: true },
  { k: "ncAov", label: "NC AOV", fmt: eur2, up: true },
  { k: "rcAov", label: "RC AOV", fmt: eur2, up: true },
  { k: "grossMargin", label: "Gross margin %", fmt: pct, up: true },
];

const REGION_COLS: MetricDef[] = [
  { k: "revenue", label: "Revenue", fmt: eur0, up: true },
  { k: "cm", label: "CM", fmt: eur0, up: true },
  { k: "ncCmPct", label: "NC CM%", fmt: pct, up: true },
  { k: "ncpa", label: "NCPA", fmt: eur2, up: false },
  { k: "ncRoas", label: "NC ROAS", fmt: ratio, up: true },
  { k: "ncCm", label: "NC CM", fmt: eur0, up: true },
  { k: "ncOrders", label: "NC orders", fmt: num, up: true },
  { k: "rcOrders", label: "RC orders", fmt: num, up: true },
  { k: "ncAov", label: "NC AOV", fmt: eur2, up: true },
  { k: "rcAov", label: "RC AOV", fmt: eur2, up: true },
  { k: "cmPct", label: "CM%", fmt: pct, up: true },
  { k: "pMETA", label: "∞ Meta", fmt: eur0, up: null },
  { k: "pGOOG", label: "G Google", fmt: eur0, up: null },
  { k: "pTT", label: "♪ TikTok", fmt: eur0, up: null },
  { k: "spend", label: "Ad spend", fmt: eur0, up: null },
];

const RANGE_KEYS: RangeKey[] = ["today", "yesterday", "last3", "last7", "last30", "mtd", "ytd"];
const RANGE_HINTS: Partial<Record<RangeKey, string>> = {
  last3: "The last 3 full days, ending yesterday (today is left out, as in Ads Manager)",
  last7: "The last 7 full days, ending yesterday (today is left out, as in Ads Manager)",
  last30: "The last 30 full days, ending yesterday (today is left out, as in Ads Manager)",
  mtd: "From the 1st of this month until now",
  ytd: "From 1 January until now",
};
/** A preset, or "custom" = the two dates picked in the date fields. */
type RangeChoice = RangeKey | "custom";
type CompareMode = "prev" | "off";
type RowMetrics = Metrics & { pMETA: number; pGOOG: number; pTT: number };

/** The weekly tracker's columns per product line: spend (incl. the distributed share), NC revenue, orders, ROAS, NCPA, AOV + all-customer revenue. */
const PRODUCT_COLS: MetricDef[] = [
  { k: "spend", label: "Ad spend", fmt: eur0, up: null },
  { k: "ncRevenue", label: "NC revenue", fmt: eur0, up: true },
  { k: "ncOrders", label: "NC orders", fmt: num, up: true },
  { k: "ncRoas", label: "NC ROAS", fmt: ratio, up: true },
  { k: "ncpa", label: "NCPA", fmt: eur2, up: false },
  { k: "ncAov", label: "NC AOV", fmt: eur2, up: true },
  { k: "revenue", label: "Revenue", fmt: eur0, up: true },
];

/** By hour of day: what the ads bought in each hour. NC CM = what the new customers return after the ad spend. */
const HOUR_COLS: (MetricDef & { hint: string })[] = [
  { k: "spend", label: "Ad spend", fmt: eur0, up: null, hint: "Ad spend in this hour, all platforms" },
  { k: "ncRevenue", label: "NC revenue", fmt: eur0, up: true, hint: "Revenue from new customers' first orders" },
  { k: "ncRoas", label: "NC ROAS", fmt: ratio, up: true, hint: "NC revenue ÷ ad spend" },
  { k: "ncCm", label: "NC CM", fmt: eur0, up: true, hint: "Estimated return on new customers: gross margin × NC revenue − ad spend" },
  { k: "ncOrders", label: "NC orders", fmt: num, up: true, hint: "First orders" },
  { k: "ncpa", label: "NCPA", fmt: eur2, up: false, hint: "Ad spend ÷ NC orders" },
  { k: "ncAov", label: "NC AOV", fmt: eur2, up: true, hint: "NC revenue ÷ NC orders" },
];

interface ProductRow { key: string; label: string; indent: boolean; cur: Metrics; prev: Metrics }
interface ProductGroup { key: RegionKey | null; label: string; flag: string; rows: ProductRow[] }

function hasAny(s: Sums): boolean {
  return s.ncO + s.rcO + s.ncR + s.rcR + s.spend > 0;
}

function withPlatformCols(m: Metrics): RowMetrics {
  return { ...m, pMETA: m.plat.META, pGOOG: m.plat.GOOG, pTT: m.plat.TT };
}

// ─────────────────────────────────────────────────────────────────────────────
// Small presentational pieces
// ─────────────────────────────────────────────────────────────────────────────

function DeltaChip({ cur, prev, up, compare }: { cur: number | null | undefined; prev: number | null | undefined; up: boolean | null; compare: CompareMode }) {
  if (compare === "off") return null;
  const d = delta(cur, prev);
  if (d == null) return <span className="text-[10px] font-mono text-foreground/25 tabular-nums">—</span>;
  let tone = "text-foreground/40";
  if (up === true) tone = d >= 0 ? "text-ok" : "text-destructive";
  if (up === false) tone = d >= 0 ? "text-destructive" : "text-ok";
  return <span className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${tone}`}>{fmtDelta(d)}</span>;
}

function bucketLabel(t0: number, grain: Grain, i: number, tz?: string): string {
  // days are calendar days in the shop's zone (see bucketStarts), not fixed 24-hour steps
  const d = new Date(grain === "hour" ? t0 + i * HOUR : i === 0 ? t0 : shiftDays(t0, tz, i));
  return grain === "hour"
    ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz })
    : d.toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: tz });
}

/**
 * Hand-rolled SVG sparkline (no chart lib — keeps the dashboard dependency-free
 * and pixel-identical to the reference). Hover shows bucket label + value.
 */
function Sparkline({ pts, t0, grain, fmt, cur, tz, height = 34 }: { pts: number[]; t0: number; grain: Grain; fmt: Fmt; cur: string; tz?: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const w = 120, h = height, pad = 2;
  const n = pts.length;
  const geom = useMemo(() => {
    if (n < 2) return null;
    let mn = Math.min(...pts), mx = Math.max(...pts);
    if (mx === mn) mx = mn + 1;
    const xy = pts.map((v, i) => {
      const x = pad + ((w - 2 * pad) * i) / (n - 1);
      const y = h - pad - ((h - 2 * pad) * (v - mn)) / (mx - mn);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const line = xy.join(" ");
    const area = `${line} ${w - pad},${h - pad} ${pad},${h - pad}`;
    return { line, area, xy };
  }, [pts, n, h]);

  if (!geom) return <div style={{ height: h }} className="w-full" />;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const i = Math.round(((e.clientX - rect.left) / rect.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const hx = hover != null ? Number(geom.xy[hover].split(",")[0]) : null;

  return (
    <div className="relative w-full" style={{ height: h }}>
      <svg
        ref={ref}
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="w-full h-full block"
        role="img"
        aria-label="trend"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <polygon points={geom.area} fill="rgba(200,242,90,0.10)" />
        <polyline points={geom.line} fill="none" stroke="var(--primary)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hx != null && <line x1={hx} x2={hx} y1={0} y2={h} stroke="rgba(255,255,255,0.35)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </svg>
      {hover != null && (
        <div
          className="pointer-events-none absolute -top-7 z-20 rounded border border-foreground/[0.08] bg-card px-2 py-1 text-[10px] font-mono text-foreground/80 whitespace-nowrap tabular-nums"
          style={{ left: `${(hover / (n - 1)) * 100}%`, transform: "translateX(-50%)" }}
        >
          {bucketLabel(t0, grain, hover, tz)} · {fmt(pts[hover], cur)}
        </div>
      )}
    </div>
  );
}

function KpiCard({ def, cur, prev, pts, t0, grain, compare, caption, currency, tz, onExpand }: {
  def: MetricDef; cur: RowMetrics; prev: RowMetrics; pts: number[]; t0: number; grain: Grain; compare: CompareMode; caption: string; currency: string; tz?: string; onExpand: () => void;
}) {
  const v = cur[def.k] as number | null;
  const p = prev[def.k] as number | null;
  return (
    <div className="group rounded-xl border border-foreground/[0.07] bg-background p-4 hover:border-foreground/[0.12] transition-colors">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-mono uppercase tracking-widest text-foreground/35">{def.label}</div>
        <button type="button" onClick={onExpand} title={`Open ${def.label} as a big chart`} aria-label={`Open ${def.label} as a big chart`} className="-m-1 p-1 rounded-full text-foreground/25 hover:text-primary group-hover:text-foreground/50 focus-visible:text-primary transition-colors">
          <Maximize2 size={11} />
        </button>
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="text-xl font-display font-medium tracking-tight text-foreground/90 tabular-nums">{def.fmt(v, currency)}</span>
        <DeltaChip cur={v} prev={p} up={def.up} compare={compare} />
      </div>
      <div className="mt-3">
        <Sparkline pts={pts} t0={t0} grain={grain} fmt={def.fmt} cur={currency} tz={tz} />
      </div>
      <div className="mt-2 text-[10px] font-mono text-foreground/25 uppercase tracking-wider">{caption}</div>
    </div>
  );
}

const dateCls = "bg-transparent border border-foreground/[0.08] rounded-md px-2 py-1 text-[13px] text-foreground/80 [color-scheme:dark] focus:outline-none focus:border-primary/40";
// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────

export default function PerformancePage() {
  const { role } = useAuth();
  const { activeBrandId, activeBrand } = useBrand();
  const canUse = role === "admin" || role === "manager";
  const unlocked = Boolean(activeBrand?.performanceEnabled); // admin switch in Settings → Clients

  const [rangeKey, setRangeKey] = useState<RangeChoice>("today");
  // Custom range: what the two date fields show (may be half-typed) and the last complete pair in use.
  const [customDraft, setCustomDraft] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [country, setCountry] = useState<RegionKey | "">("");
  const [compare, setCompare] = useState<CompareMode>("prev");

  const [showSources, setShowSources] = useState(() => { const q = new URLSearchParams(window.location.search); return q.has("shopify") || q.has("google"); }); // back from the Shopify install / Google connect flow
  const [chart, setChart] = useState<{ open: boolean; metric: MetricKey }>({ open: false, metric: "ncRoas" });
  const { config, setConfig, sync, running, setRunning, secretsKeySet, data, source, loading, error, load, refresh } = usePerformanceData(activeBrandId, canUse && unlocked);

  // The shop's currency and time zone (from Shopify); EUR / browser zone until known.
  const currency = config?.currency ?? "EUR";
  const tz = validTimeZone(config?.timezone);

  const view = useMemo(() => {
    if (!data) return null;
    const r = (rangeKey === "custom" && custom ? customRange(data.now, custom.from, custom.to, tz) : null)
      ?? range(data.now, rangeKey === "custom" ? "last7" : rangeKey, tz);
    const reg: RegionKey | null = country || null;
    const cur = withPlatformCols(metrics(agg(data, r.cur[0], r.cur[1], reg)));
    const prev = withPlatformCols(metrics(agg(data, r.prev[0], r.prev[1], reg)));
    const cardSeries = CARDS.map((c) => series(data, r.cur[0], r.cur[1], r.grain, reg, (m) => m[c.k as MetricKey] as number | null, tz));
    const rows = [...data.regions.map((rg) => ({ key: rg.key as RegionKey | null, label: rg.label, flag: rg.flag })), { key: null, label: "Total", flag: "" }]
      .map((row) => {
        const cs = agg(data, r.cur[0], r.cur[1], row.key);
        const ps = agg(data, r.prev[0], r.prev[1], row.key);
        return { ...row, cur: withPlatformCols(metrics(cs)), prev: withPlatformCols(metrics(ps)) };
      });
    const pStats = platformStats(cur);
    const pPrev = platformStats(prev);
    const pSeries = PLATFORMS.map((p) => platSeries(data, r.cur[0], r.cur[1], r.grain, p.key, tz));
    // By product line: one group per region (or just the selected one), the region's totals on top,
    // the product lines underneath; "Other / unassigned" only when it holds something.
    const products = data.products ?? [];
    const groupKeys = reg ? data.regions.filter((rg) => rg.key === reg) : [...data.regions, null];
    const productGroups: ProductGroup[] = products.length ? groupKeys.map((rg) => {
      const key = rg ? (rg.key as RegionKey) : null;
      const head: ProductRow = { key: "__region", label: rg ? rg.label : "Total", indent: false, cur: metrics(agg(data, r.cur[0], r.cur[1], key)), prev: metrics(agg(data, r.prev[0], r.prev[1], key)) };
      const lines = products.flatMap((p) => {
        const cs = aggProduct(data, r.cur[0], r.cur[1], key, p.key), ps = aggProduct(data, r.prev[0], r.prev[1], key, p.key);
        if (p.key === "OTH" && !hasAny(cs) && !hasAny(ps)) return [];
        return [{ key: p.key, label: p.label, indent: true, cur: metrics(cs), prev: metrics(ps) }];
      });
      return { key, label: rg ? rg.label : "Total", flag: rg ? rg.flag : "", rows: [head, ...lines] };
    }).filter((g) => g.key === null || g.rows.some((row) => row.indent && [row.cur, row.prev].some((m) => m.revenue > 0 || m.spend > 0 || m.ncOrders + m.rcOrders > 0))) : [];
    // By hour of day (shop time): each hour of a single day, or the hours added up over a longer range.
    const hourRows = hourOfDay(data, r.cur[0], r.cur[1], reg, tz).map(metrics);
    return { r, cur, prev, cardSeries, rows, pStats, pPrev, pSeries, productGroups, productsConfigured: products.length > 0, hourRows };
  }, [data, rangeKey, custom, country, tz]);

  // ── gates ──────────────────────────────────────────────────────────────────
  if (!canUse) {
    return <EmptyState icon={ShieldAlert} title="Managers and admins only" body="Ask an admin to upgrade your role to see client performance." />;
  }
  if (!activeBrandId) {
    return <EmptyState icon={BarChart3} title="Select a brand" body="Performance is scoped to the active brand. Pick one in the switcher above." />;
  }
  if (!unlocked) {
    return (
      <EmptyState
        icon={Lock}
        title={`Performance is locked for ${activeBrand?.name ?? "this brand"}`}
        body={role === "admin"
          ? "Unlock it in Settings → Clients (Performance switch). Then connect the brand's Shopify and ad accounts here."
          : "Ask an admin to unlock it in Settings → Clients."}
        action={role === "admin" ? { label: "Open Settings → Clients", href: "/workspace/settings?tab=clients" } : undefined}
      />
    );
  }

  const nowD = data ? new Date(data.now) : new Date();
  const dateChip = nowD.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: tz });
  const regions = data?.regions ?? [];
  const regLabel = country ? (regions.find((x) => x.key === country)?.label ?? country) : null;
  // The days the selected range covers, e.g. "10 Nov – 16 Nov" (one date for a single day).
  const dayLabel = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: tz });
  const spanLabel = view
    ? ((a, b) => (a === b ? a : `${a} – ${b}`))(dayLabel(view.r.cur[0]), dayLabel(Math.max(view.r.cur[0], view.r.cur[1] - 1)))
    : "";
  // By hour of day: how many days the range spans, and today's current hour (later hours have no data yet).
  const hourSpanDays = view ? Math.max(1, Math.round((view.r.cur[1] - view.r.cur[0]) / DAY)) : 1;
  const nowHour = view && rangeKey === "today"
    ? Number(new Date(nowD.getTime()).toLocaleString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: tz })) % 24
    : null;
  const caption = `${view?.r.grain === "hour" ? "Hourly" : "Daily"} · ${spanLabel} · ${source === "live" ? "live" : "mock"}`;

  // Date fields: the shop's today is the latest pickable day, the start of the loaded history the earliest.
  const maxDay = ymdOf(nowD.getTime(), tz);
  const minDay = ymdOf(range(nowD.getTime(), "ytd", tz).prev[0], tz);
  const pickable = (d: string) => ymdStart(d) != null && d >= minDay && d <= maxDay;
  const openCustom = () => {
    if (!custom) {
      // start from the last 7 full days so the fields are never empty
      const first = { from: ymdOf(shiftDays(nowD.getTime(), tz, -7), tz), to: ymdOf(shiftDays(nowD.getTime(), tz, -1), tz) };
      setCustom(first);
      setCustomDraft(first);
    }
    setRangeKey("custom");
  };
  const setCustomDay = (side: "from" | "to", value: string) => {
    const next = { ...customDraft, [side]: value };
    setCustomDraft(next);
    if (pickable(next.from) && pickable(next.to)) setCustom(next); // half-typed or out-of-range dates wait
  };

  return (
    <div className="p-8 space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] font-mono text-foreground/30 uppercase tracking-widest">Performance / Market overview</div>
          <h1 className="text-lg font-medium text-foreground/90 mt-1">{activeBrand?.name ?? "Brand"}</h1>
          <p className="text-[13px] text-foreground/40 mt-1">
            {regLabel ? `Market: ${regLabel}` : "Blended (all markets)"}
            {view && <> · {num(view.cur.salesRows)} sales rows · {num(view.cur.adRows)} ad rows · as of {nowD.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz })}{tz ? ` ${tz}` : ""}</>}
          </p>
          {source === "live" && (
            <p className="text-xs text-foreground/30 mt-1">
              {(["shopify", "amazon", "meta", "google"] as const).map((k, i) => {
                const st = sync.find((x) => x.source === k);
                const name = k === "shopify" ? "Shopify" : k === "amazon" ? "Amazon" : k === "meta" ? "Meta" : "Google";
                const txt = !st || st.status === "idle" ? "not connected" : st.status === "running" ? "syncing…" : st.status === "error" ? "error" : `synced ${relTime(st.lastSyncedAt)}`;
                const tone = st?.status === "error" ? "text-destructive" : st?.status === "ok" ? "text-ok/80" : "text-foreground/30";
                return <span key={k}>{i > 0 && " · "}{name} <span className={tone}>{txt}</span></span>;
              })}
            </p>
          )}
          {source === "live" && data?.costCoverage != null && data.costCoverage < 0.95 && (
            <p className="text-xs text-warning mt-1 inline-flex items-center gap-1">
              <AlertTriangle size={10} /> No cost of goods for {Math.round((1 - data.costCoverage) * 100)}% of this window's revenue (Shopify "Cost per item" missing, or Amazon SKUs without a matching Shopify SKU) — margin and CM are overstated until those products get a cost.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSources((v) => !v)}
            title="Connect data sources"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
              source === "live" ? "border-ok/30 bg-ok/10 text-ok hover:bg-ok/20" : "border-warning/30 bg-warning/10 text-warning hover:bg-warning/20"
            }`}
          >
            {running ? <Loader2 size={10} className="animate-spin" /> : <Plug size={10} />}
            {source === "live" ? "Live data" : "Mock data"}
          </button>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-foreground/[0.08] bg-background px-2.5 py-1.5 text-[13px] text-foreground/70">
            <Calendar size={12} className="text-foreground/40" /> {dateChip}
          </span>
        </div>
      </div>

      {/* Control bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading || running}
          title={source === "live" ? "Pull new orders and spend from the connected sources, then reload" : "Reload"}
          className="inline-flex items-center gap-1.5 rounded-full border border-foreground/[0.08] bg-background px-2.5 py-1.5 text-xs text-foreground/70 hover:text-foreground hover:border-foreground/[0.16] disabled:opacity-50 transition-colors"
        >
          {loading || running ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} {running ? "Syncing…" : "Refresh"}
        </button>
        <button
          type="button"
          onClick={() => setShowSources((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs transition-colors ${showSources ? "border-primary/30 bg-primary/15 text-primary" : "border-foreground/[0.08] bg-background text-foreground/70 hover:text-foreground hover:border-foreground/[0.16]"}`}
        >
          <Plug size={12} /> Data sources {showSources ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
        <button
          type="button"
          onClick={() => setChart((c) => ({ ...c, open: true }))}
          disabled={!view}
          title="Open a big chart: pick countries, product lines and metrics"
          className="inline-flex items-center gap-1.5 rounded-full border border-foreground/[0.08] bg-background px-2.5 py-1.5 text-xs text-foreground/70 hover:text-foreground hover:border-foreground/[0.16] disabled:opacity-50 transition-colors"
        >
          <LineChartIcon size={12} /> Charts
        </button>
        <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1">
          {RANGE_KEYS.map((k) => (
            <SegButton key={k} active={rangeKey === k} onClick={() => setRangeKey(k)} title={RANGE_HINTS[k]}>{RANGE_LABELS[k]}</SegButton>
          ))}
          <SegButton active={rangeKey === "custom"} onClick={openCustom} title="Pick any start and end date">Custom</SegButton>
          {rangeKey === "custom" && (
            <span className="inline-flex items-center gap-1.5 pl-1 pr-1 text-xs text-foreground/35">
              <input type="date" aria-label="From date" className={dateCls} value={customDraft.from} min={minDay} max={maxDay} onChange={(e) => setCustomDay("from", e.target.value)} />
              to
              <input type="date" aria-label="To date" className={dateCls} value={customDraft.to} min={minDay} max={maxDay} onChange={(e) => setCustomDay("to", e.target.value)} />
            </span>
          )}
        </div>
        {view && <span className="text-[13px] text-foreground/45" title="The days the numbers below cover">{spanLabel}</span>}
        <div className="flex-1" />
        <label className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">
          Country
          <select className={selectCls} value={country} onChange={(e) => setCountry(e.target.value as RegionKey | "")}>
            <option value="">Total</option>
            {regions.map((rg) => <option key={rg.key} value={rg.key}>{rg.label}</option>)}
          </select>
        </label>
        <label className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">
          Compare
          <select className={selectCls} value={compare} onChange={(e) => setCompare(e.target.value as CompareMode)}>
            <option value="prev">Previous period</option>
            <option value="off">Off</option>
          </select>
        </label>
      </div>

      {showSources && config && activeBrandId && (
        <PerformanceSourcesPanel
          brandId={activeBrandId}
          config={config}
          sync={sync}
          running={running}
          secretsKeySet={secretsKeySet}
          onSaved={(c) => { setConfig(c); void load(); }}
          onSyncStarted={() => setRunning(true)}
        />
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          <AlertTriangle size={13} /> {error}
        </div>
      )}

      {view && data && (
        <PerformanceChartDialog
          open={chart.open}
          onOpenChange={(open) => setChart((c) => ({ ...c, open }))}
          data={data}
          t0={view.r.cur[0]}
          t1={view.r.cur[1]}
          pageGrain={view.r.grain}
          spanLabel={`${spanLabel} · ${source === "live" ? "live" : "mock"} data`}
          currency={currency}
          tz={tz}
          metricDefs={CARDS as ChartMetric[]}
          initialMetric={chart.metric}
          initialRegion={country || null}
        />
      )}

      {!view ? (
        <div className="flex items-center gap-2 text-foreground/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading performance data…</div>
      ) : (
        <>
          {/* KPI cards */}
          <section>
            <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              {CARDS.map((c, i) => (
                <KpiCard key={c.k} def={c} cur={view.cur} prev={view.prev} pts={view.cardSeries[i]} t0={view.r.cur[0]} grain={view.r.grain} compare={compare} caption={caption} currency={currency} tz={tz} onExpand={() => setChart({ open: true, metric: c.k as MetricKey })} />
              ))}
            </div>
          </section>

          {/* By region */}
          <section>
            <div className="flex items-center gap-3 mb-2">
              <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">By region</h2>
              <span className="text-xs text-foreground/25">Shopify + Amazon (sales by country) + platform APIs (ad spend) — {source === "live" ? "live" : "mock"}</span>
            </div>
            <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
              <table className="w-full text-[12px] tabular-nums">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                    <th className="text-left font-normal px-4 py-3 sticky left-0 bg-background">Region</th>
                    {REGION_COLS.map((c) => <th key={c.k} className="text-right font-normal px-3 py-3 whitespace-nowrap">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/[0.06]">
                  {view.rows.map((row) => {
                    const isTotal = row.key === null;
                    const hot = row.key !== null && row.key === country;
                    return (
                      <tr key={row.label} className={`${isTotal ? "bg-foreground/[0.02] font-semibold" : ""} ${hot ? "bg-primary/[0.06]" : ""}`}>
                        <td className={`px-4 py-3 whitespace-nowrap sticky left-0 ${hot ? "bg-[#0F1A1F]" : "bg-background"} ${isTotal ? "text-foreground/90" : "text-foreground/80"}`}>
                          {row.flag && <span className="mr-2">{row.flag}</span>}{row.label}
                        </td>
                        {REGION_COLS.map((c) => {
                          const v = row.cur[c.k] as number | null;
                          const p = row.prev[c.k] as number | null;
                          const noTT = c.k === "pTT" && v === 0;
                          return (
                            <td key={c.k} className="px-3 py-3 text-right whitespace-nowrap">
                              <div className={isTotal ? "text-foreground/90" : "text-foreground/80"}>{noTT ? "—" : c.fmt(v, currency)}</div>
                              {!noTT && <div className="mt-0.5"><DeltaChip cur={v} prev={p} up={c.up} compare={compare} /></div>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* By product line */}
          <section>
            <div className="flex items-center gap-3 mb-2">
              <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">By product line</h2>
              <span className="text-xs text-foreground/25">Shopify line items by product title · campaign spend by name · spend without a product (promo, retargeting) distributed pro-rata — {source === "live" ? "live" : "mock"}</span>
            </div>
            {!view.productsConfigured ? (
              <p className="text-[13px] text-foreground/35 rounded-xl border border-foreground/[0.07] bg-background px-4 py-3">No product lines configured for this brand — Connect data sources → Advanced settings → Product lines.</p>
            ) : view.productGroups.length === 0 ? (
              <p className="text-[13px] text-foreground/35 rounded-xl border border-foreground/[0.07] bg-background px-4 py-3">No product-line data in this range yet — the next sync stores line items and campaign spend.</p>
            ) : (
              <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
                <table className="w-full text-[12px] tabular-nums">
                  <thead>
                    <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                      <th className="text-left font-normal px-4 py-3 sticky left-0 bg-background">Region / product line</th>
                      {PRODUCT_COLS.map((c) => <th key={c.k} className="text-right font-normal px-3 py-3 whitespace-nowrap">{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-foreground/[0.06]">
                    {view.productGroups.map((g) => g.rows.map((row) => {
                      const isHead = !row.indent;
                      const isTotal = isHead && g.key === null;
                      return (
                        <tr key={`${g.label}:${row.key}`} className={isHead ? "bg-foreground/[0.02] font-semibold" : ""}>
                          <td className={`px-4 py-2.5 whitespace-nowrap sticky left-0 bg-background ${isHead ? (isTotal ? "text-foreground/90" : "text-foreground/85") : "text-foreground/65 pl-8"}`}>
                            {isHead && g.flag && <span className="mr-2">{g.flag}</span>}{row.indent ? `— ${row.label}` : row.label}
                          </td>
                          {PRODUCT_COLS.map((c) => {
                            const v = row.cur[c.k as MetricKey] as number | null;
                            const p = row.prev[c.k as MetricKey] as number | null;
                            return (
                              <td key={c.k} className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className={isHead ? "text-foreground/85" : "text-foreground/70"}>{c.fmt(v, currency)}</div>
                                <div className="mt-0.5"><DeltaChip cur={v} prev={p} up={c.up} compare={compare} /></div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    }))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* By ad platform */}
          <section>
            <div className="flex items-center gap-3 mb-2">
              <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">By ad platform</h2>
              <span className="text-xs text-foreground/25">ROAS / CPA use platform-reported attribution — mock factors until Phase 4</span>
            </div>
            <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
              <table className="w-full text-[12px] tabular-nums">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                    <th className="text-left font-normal px-4 py-3">Platform</th>
                    <th className="text-right font-normal px-3 py-3">Spend</th>
                    <th className="text-right font-normal px-3 py-3">ROAS</th>
                    <th className="text-right font-normal px-3 py-3">CPA</th>
                    <th className="text-left font-normal px-3 py-3 w-[260px]">{view.r.grain === "hour" ? "Hourly" : "Daily"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/[0.06]">
                  {view.pStats.map((p, i) => {
                    const q = view.pPrev[i];
                    return (
                      <tr key={p.key}>
                        <td className="px-4 py-3 whitespace-nowrap text-foreground/80">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-foreground/[0.05] text-xs text-foreground/60 mr-2">{p.sym}</span>{p.label}
                        </td>
                        <td className="px-3 py-3 text-right"><div className="text-foreground/80">{money(p.spend, undefined, currency)}</div><div className="mt-0.5"><DeltaChip cur={p.spend} prev={q.spend} up={null} compare={compare} /></div></td>
                        <td className="px-3 py-3 text-right"><div className="text-foreground/80">{ratio(p.roas)}</div><div className="mt-0.5"><DeltaChip cur={p.roas} prev={q.roas} up={true} compare={compare} /></div></td>
                        <td className="px-3 py-3 text-right"><div className="text-foreground/80">{p.cpa == null ? "—" : money(p.cpa, 2, currency)}</div><div className="mt-0.5"><DeltaChip cur={p.cpa} prev={q.cpa} up={false} compare={compare} /></div></td>
                        <td className="px-3 py-2 w-[260px]"><Sparkline pts={view.pSeries[i]} t0={view.r.cur[0]} grain={view.r.grain} fmt={eur0} cur={currency} tz={tz} height={28} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* By hour of day */}
          <section>
            <div className="flex items-center gap-3 mb-2 flex-wrap">
              <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">By hour of day</h2>
              <span className="text-xs text-foreground/25">
                {hourSpanDays <= 1 ? `Each hour of ${spanLabel}` : `Each hour of the day, added up over ${hourSpanDays} days (${spanLabel})`} · {regLabel ?? "all markets"} · {tz ?? "browser time"} — {source === "live" ? "live" : "mock"}
              </span>
            </div>
            <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
              <table className="w-full text-[12px] tabular-nums">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                    <th className="text-left font-normal px-4 py-3 sticky left-0 bg-background">Hour</th>
                    {HOUR_COLS.map((c) => <th key={c.k} title={c.hint} className="text-right font-normal px-3 py-3 whitespace-nowrap cursor-help">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/[0.04]">
                  {view.hourRows.map((m, h) => {
                    const later = nowHour != null && h > nowHour; // today: hours still to come
                    const empty = m.spend === 0 && m.ncOrders + m.rcOrders === 0;
                    return (
                      <tr key={h} className={later ? "opacity-30" : empty ? "opacity-50" : "hover:bg-foreground/[0.02]"}>
                        <td className="px-4 py-1.5 whitespace-nowrap sticky left-0 bg-background text-foreground/70">
                          {String(h).padStart(2, "0")}:00
                          {h === nowHour && <span className="ml-2 text-[10px] uppercase tracking-wider text-primary/60">so far</span>}
                        </td>
                        {HOUR_COLS.map((c) => (
                          <td key={c.k} className="px-3 py-1.5 text-right whitespace-nowrap text-foreground/80">{later ? "—" : c.fmt(m[c.k as MetricKey] as number | null, currency)}</td>
                        ))}
                      </tr>
                    );
                  })}
                  <tr className="bg-foreground/[0.02] font-semibold">
                    <td className="px-4 py-2.5 whitespace-nowrap sticky left-0 bg-[#111316] text-foreground/90">Total</td>
                    {HOUR_COLS.map((c) => (
                      <td key={c.k} className="px-3 py-2.5 text-right whitespace-nowrap text-foreground/90">{c.fmt(view.cur[c.k as MetricKey] as number | null, currency)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <p className="text-xs text-foreground/25">
            Gross margin = (revenue − cost of goods from Shopify) ÷ revenue{view?.cur.grossMargin != null ? ` = ${pct(view.cur.grossMargin)}` : ""} · CM = gross profit − ad spend · NC CM = margin × NC revenue − ad spend · RC CM = margin × RC revenue · currency {currency} (the shop's) · days start at midnight {tz ?? "in your browser's zone"} · dates en-GB
          </p>
        </>
      )}
    </div>
  );
}
