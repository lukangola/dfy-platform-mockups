/**
 * DESIGN: Studio Control Room — Performance / big chart
 *
 * A dialog with one large line chart over the page's selected date range, modelled on the
 * "GOE weekly tracker": pick the countries, the level of detail (country total or product
 * line), whether the lines are compared or combined into one, the bucket size (hour / day /
 * week) and the metric. "Also chart" stacks more metrics underneath as smaller charts — one
 * metric per chart, never two scales on one axis. A table view shows the same numbers.
 *
 * Numbers come from the shared engine (agg / aggProduct → metrics), exactly like the cards and
 * tables, so a line's range value equals the matching table cell. Ratio metrics without a
 * denominator in a bucket (e.g. NCPA with no new customers) are gaps, not zeros.
 *
 * Colours: a fixed categorical order validated for colour-blind separation on the dashboard's
 * dark surface; a line keeps its colour when others are switched off.
 */
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  HOUR, DAY, agg, aggProduct, bucketStarts, metrics, shiftDays,
  type Dataset, type Grain, type MetricKey, type ProductKey, type RegionKey, type Sums,
} from "@shared/performance/engine";

export interface ChartMetric { k: MetricKey; label: string; fmt: (v: number | null | undefined, cur: string) => string }

type ChartGrain = "hour" | "day" | "week";
type Detail = "region" | "product";
type Grouping = "separate" | "combined";

/** Margin is not tracked per product line (no cost of goods there), so only these make sense by product. */
const PRODUCT_METRICS: ReadonlySet<MetricKey> = new Set<MetricKey>(["spend", "ncRevenue", "ncOrders", "ncRoas", "ncpa", "ncAov", "revenue", "rcOrders", "rcAov"]);

/** Categorical slots in fixed order (validated on #0D0F12: lightness band, chroma, CVD ΔE ≥ 8, contrast ≥ 3:1). */
const SERIES_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
const OVERFLOW_COLOR = "#8a8f98";

interface Entity { key: string; label: string; region: RegionKey; product: ProductKey | null; slot: number }
interface SeriesDef { key: string; label: string; color: string; dashed: boolean; sums: (t0: number, t1: number) => Sums }
interface Bucket { t0: number; t1: number; label: string }

function addSums(a: Sums, b: Sums): Sums {
  return {
    ncO: a.ncO + b.ncO, rcO: a.rcO + b.rcO, ncR: a.ncR + b.ncR, rcR: a.rcR + b.rcR, cogs: a.cogs + b.cogs, spend: a.spend + b.spend,
    plat: { META: a.plat.META + b.plat.META, GOOG: a.plat.GOOG + b.plat.GOOG, TT: a.plat.TT + b.plat.TT },
    salesRows: a.salesRows + b.salesRows, adRows: a.adRows + b.adRows,
  };
}

function hasAny(s: Sums): boolean {
  return s.ncO + s.rcO + s.ncR + s.rcR + s.spend > 0;
}

function buckets(t0: number, t1: number, grain: ChartGrain, tz?: string): Bucket[] {
  const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: tz });
  if (grain === "week") {
    // 7 calendar days ending on the range's last day, counted back; a shorter leftover at the start is dropped
    const out: Bucket[] = [];
    for (let e = t1; ;) {
      const s = shiftDays(e - 1, tz, -6);
      if (s < t0 || s >= e) break;
      out.unshift({ t0: s, t1: e, label: `${day(s)} – ${day(e - 1)}` });
      e = s;
    }
    return out;
  }
  const multiDay = t1 - t0 > DAY + HOUR;
  const starts = bucketStarts(t0, t1, grain, tz);
  return starts.map((t, i) => {
    const time = new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
    return { t0: t, t1: starts[i + 1] ?? t1, label: grain === "hour" ? (multiDay ? `${day(t)} ${time}` : time) : day(t) };
  });
}

function Chip({ active, disabled, onClick, title, children }: { active: boolean; disabled?: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button" aria-pressed={active} disabled={disabled} onClick={onClick} title={title}
      className={`px-2.5 py-1 rounded-full text-xs border transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
        active ? "bg-primary/15 text-primary border-primary/30" : "text-foreground/45 border-foreground/[0.08] hover:text-foreground/80 hover:border-foreground/[0.16]"
      }`}
    >
      {children}
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-mono uppercase tracking-widest text-foreground/35 mb-1.5">{label}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

interface TipProps { active?: boolean; label?: string | number; payload?: Array<{ dataKey?: string | number; value?: unknown }> }

function MetricChart({ metric, series, rows, currency, height }: {
  metric: ChartMetric; series: SeriesDef[]; rows: Array<Record<string, number | string | null>>; currency: string; height: number;
}) {
  const tip = ({ active, label, payload }: TipProps) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="rounded-md border border-foreground/[0.1] bg-card px-2.5 py-2 text-[13px] shadow-lg">
        <div className="text-foreground/45 mb-1">{label}</div>
        {series.map((s) => {
          const hit = payload.find((p) => p.dataKey === s.key);
          return (
            <div key={s.key} className="flex items-center gap-2 tabular-nums">
              <span className="inline-block h-[2px] w-3 rounded" style={{ background: s.color }} />
              <span className="text-foreground/60">{s.label}</span>
              <span className="ml-auto pl-4 text-foreground/90">{typeof hit?.value === "number" ? metric.fmt(hit.value, currency) : "—"}</span>
            </div>
          );
        })}
      </div>
    );
  };
  const showDots = rows.length <= 45;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={{ top: 8, right: 48, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: "rgba(255,255,255,0.4)", fontSize: 10, fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={{ stroke: "rgba(255,255,255,0.1)" }} minTickGap={28} />
        <YAxis
          width={72} tick={{ fill: "rgba(255,255,255,0.4)", fontSize: 10, fontFamily: "var(--font-mono)" }} tickLine={false} axisLine={false}
          tickFormatter={(v: number) => metric.fmt(v, currency)} domain={[(min: number) => Math.min(0, min), "auto"]}
        />
        <ReferenceLine y={0} stroke="rgba(255,255,255,0.12)" />
        <Tooltip content={tip} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} isAnimationActive={false} />
        {series.map((s) => (
          <Line
            key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined}
            dot={showDots ? { r: 2.5, fill: s.color, strokeWidth: 0 } : false} activeDot={{ r: 4, fill: s.color, stroke: "var(--background)", strokeWidth: 2 }}
            connectNulls={false} isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export default function PerformanceChartDialog({ open, onOpenChange, data, t0, t1, pageGrain, spanLabel, currency, tz, metricDefs, initialMetric, initialRegion }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  data: Dataset; t0: number; t1: number; pageGrain: Grain; spanLabel: string; currency: string; tz?: string;
  metricDefs: ChartMetric[]; initialMetric: MetricKey; initialRegion: RegionKey | null;
}) {
  const products = data.products ?? [];
  const days = (t1 - t0) / DAY;
  const hourOk = days <= 14, weekOk = days >= 14;

  const [metric, setMetric] = useState<MetricKey>(initialMetric);
  const [also, setAlso] = useState<MetricKey[]>([]);
  const [detail, setDetail] = useState<Detail>("region");
  const [grouping, setGrouping] = useState<Grouping>("separate");
  const [grain, setGrain] = useState<ChartGrain>(pageGrain);
  const [table, setTable] = useState(false);
  const [regionsOn, setRegionsOn] = useState<RegionKey[]>([]);
  const [productsOn, setProductsOn] = useState<ProductKey[]>([]);

  // Each time the dialog opens: the clicked metric, the page's bucket size, and every region /
  // product line that has numbers in the range (or just the page's country filter).
  useEffect(() => {
    if (!open) return;
    setMetric(initialMetric);
    setGrain(pageGrain);
    // "Other" (countries / products outside the configured ones) only when it has orders — a few stray ad dollars would just add a flat line
    const worth = (key: string, s: Sums) => (key === "OTH" ? s.ncO + s.rcO > 0 : hasAny(s));
    setRegionsOn(initialRegion ? [initialRegion] : data.regions.filter((r) => worth(r.key, agg(data, t0, t1, r.key))).map((r) => r.key));
    setProductsOn(products.filter((p) => worth(p.key, aggProduct(data, t0, t1, null, p.key))).map((p) => p.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const effGrain: ChartGrain = grain === "hour" && !hourOk ? "day" : grain === "week" && !weekOk ? "day" : grain;
  const byProduct = detail === "product" && products.length > 0;
  const metricOk = (k: MetricKey) => !byProduct || PRODUCT_METRICS.has(k);
  const mainMetric = metricDefs.find((m) => m.k === metric && metricOk(m.k)) ?? metricDefs.find((m) => metricOk(m.k)) ?? metricDefs[0];

  const model = useMemo(() => {
    // every possible line, in a fixed order — a line's colour slot never depends on what else is switched on
    const all: Entity[] = byProduct
      ? data.regions.flatMap((r, ri) => products.map((p, pi) => ({ key: `${r.key}|${p.key}`, label: `${r.label} / ${p.label}`, region: r.key, product: p.key, slot: ri * products.length + pi })))
      : data.regions.map((r, ri) => ({ key: r.key, label: r.label, region: r.key, product: null, slot: ri }));
    const on = all.filter((e) => regionsOn.includes(e.region) && (e.product == null || productsOn.includes(e.product)));
    const sumsOf = (e: Entity) => (a: number, b: number) => (e.product == null ? agg(data, a, b, e.region) : aggProduct(data, a, b, e.region, e.product));
    let series: SeriesDef[];
    if (grouping === "combined" && on.length > 0) {
      const fns = on.map(sumsOf);
      series = [{ key: "combined", label: on.length === 1 ? on[0].label : `Combined (${on.length} lines)`, color: SERIES_COLORS[0], dashed: false, sums: (a, b) => fns.map((f) => f(a, b)).reduce(addSums) }];
    } else {
      series = on.map((e) => ({ key: e.key, label: e.label, color: SERIES_COLORS[e.slot] ?? OVERFLOW_COLOR, dashed: e.slot >= SERIES_COLORS.length, sums: sumsOf(e) }));
    }
    const bks = buckets(t0, t1, effGrain, tz);
    const perBucket = series.map((s) => bks.map((b) => metrics(s.sums(b.t0, b.t1))));
    const first = bks[0]?.t0 ?? t0, last = bks[bks.length - 1]?.t1 ?? t1;
    const totals = series.map((s) => metrics(s.sums(first, last)));
    const rowsFor = (k: MetricKey) => bks.map((b, i) => {
      const row: Record<string, number | string | null> = { label: b.label };
      series.forEach((s, si) => { const v = perBucket[si][i][k] as number | null; row[s.key] = v == null || !Number.isFinite(v) ? null : v; });
      return row;
    });
    return { series, bks, totals, rowsFor };
  }, [data, products, byProduct, regionsOn, productsOn, grouping, effGrain, t0, t1, tz]);

  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const grainWord = effGrain === "hour" ? "hour" : effGrain === "day" ? "day" : "week";
  const alsoDefs = metricDefs.filter((m) => also.includes(m.k) && m.k !== mainMetric.k && metricOk(m.k));
  const mainRows = model.rowsFor(mainMetric.k);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[min(1280px,96vw)] w-[96vw] max-h-[92vh] overflow-y-auto bg-background border-foreground/[0.08] p-6 gap-5 scrollbar-thin">
        <DialogHeader>
          <div className="text-[10px] font-mono text-foreground/30 uppercase tracking-widest">Performance / Chart</div>
          <DialogTitle className="text-base font-semibold text-foreground/90">{mainMetric.label} by {grainWord}</DialogTitle>
          <DialogDescription className="text-[13px] text-foreground/40">{spanLabel}{effGrain === "week" ? " · full 7-day blocks counted back from the end of the range" : ""}</DialogDescription>
        </DialogHeader>

        {/* Filters — one block above the charts */}
        <div className="rounded-xl border border-foreground/[0.07] p-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Group label="Countries">
            {data.regions.map((r) => <Chip key={r.key} active={regionsOn.includes(r.key)} onClick={() => setRegionsOn((l) => toggle(l, r.key))}>{r.flag} {r.label}</Chip>)}
          </Group>
          <Group label="Level of detail">
            <Chip active={!byProduct} onClick={() => setDetail("region")}>Country total</Chip>
            <Chip active={byProduct} disabled={products.length === 0} onClick={() => setDetail("product")} title={products.length === 0 ? "No product lines configured (Data sources → Advanced settings)" : undefined}>By product</Chip>
          </Group>
          <Group label="Grouping">
            <Chip active={grouping === "separate"} onClick={() => setGrouping("separate")}>Compare separately</Chip>
            <Chip active={grouping === "combined"} onClick={() => setGrouping("combined")}>Combine into one line</Chip>
          </Group>
          <Group label="Points">
            <Chip active={effGrain === "hour"} disabled={!hourOk} onClick={() => setGrain("hour")} title={hourOk ? undefined : "Hourly points need a range of 14 days or less"}>Hour</Chip>
            <Chip active={effGrain === "day"} onClick={() => setGrain("day")}>Day</Chip>
            <Chip active={effGrain === "week"} disabled={!weekOk} onClick={() => setGrain("week")} title={weekOk ? undefined : "Weekly points need a range of 14 days or more"}>Week</Chip>
          </Group>
          {byProduct && (
            <div className="md:col-span-2 xl:col-span-4">
              <Group label="Products">
                {products.map((p) => <Chip key={p.key} active={productsOn.includes(p.key)} onClick={() => setProductsOn((l) => toggle(l, p.key))}>{p.label}</Chip>)}
              </Group>
            </div>
          )}
          <div className="md:col-span-2 xl:col-span-4">
            <Group label="Metric">
              {metricDefs.map((m) => <Chip key={m.k} active={m.k === mainMetric.k} disabled={!metricOk(m.k)} onClick={() => setMetric(m.k)} title={metricOk(m.k) ? undefined : "Not tracked per product line (no cost of goods per product)"}>{m.label}</Chip>)}
            </Group>
          </div>
        </div>

        {/* Main chart */}
        <div className="rounded-xl border border-foreground/[0.07] p-4">
          <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {model.series.map((s, i) => (
                <span key={s.key} className="inline-flex items-center gap-1.5 text-[13px]">
                  <span className="inline-block h-[2px] w-3.5 rounded" style={{ background: s.color }} />
                  <span className="text-foreground/60">{s.label}</span>
                  <span className="text-foreground/90 tabular-nums">{mainMetric.fmt(model.totals[i][mainMetric.k] as number | null, currency)}</span>
                </span>
              ))}
            </div>
            <div className="flex gap-1.5">
              <Chip active={!table} onClick={() => setTable(false)}>Chart</Chip>
              <Chip active={table} onClick={() => setTable(true)}>Table</Chip>
            </div>
          </div>
          {model.series.length === 0 ? (
            <div className="h-[340px] flex items-center justify-center text-[13px] text-foreground/35">Select at least one country{byProduct ? " and one product" : ""}.</div>
          ) : model.bks.length < 2 ? (
            <div className="h-[340px] flex items-center justify-center text-[13px] text-foreground/35">This range gives fewer than two points — pick a longer range or smaller points.</div>
          ) : table ? (
            <div className="max-h-[340px] overflow-auto scrollbar-thin">
              <table className="w-full text-[12px] tabular-nums">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                    <th className="text-left font-normal px-2 py-2 sticky top-0 bg-background">{grainWord}</th>
                    {model.series.map((s) => <th key={s.key} className="text-right font-normal px-2 py-2 sticky top-0 bg-background whitespace-nowrap">{s.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {mainRows.map((row, i) => (
                    <tr key={i} className="border-t border-foreground/[0.05]">
                      <td className="px-2 py-1.5 text-foreground/55 whitespace-nowrap">{row.label}</td>
                      {model.series.map((s) => <td key={s.key} className="px-2 py-1.5 text-right text-foreground/85">{row[s.key] == null ? "—" : mainMetric.fmt(row[s.key] as number, currency)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <MetricChart metric={mainMetric} series={model.series} rows={mainRows} currency={currency} height={340} />
          )}
          <p className="mt-2 text-xs text-foreground/25">The value next to each name covers the whole charted range. A gap in a line means the metric had nothing to divide by in that {grainWord}.</p>
        </div>

        {/* Also chart */}
        <div className="space-y-3">
          <Group label="Also chart">
            {metricDefs.filter((m) => m.k !== mainMetric.k).map((m) => <Chip key={m.k} active={also.includes(m.k)} disabled={!metricOk(m.k)} onClick={() => setAlso((l) => toggle(l, m.k))}>{m.label}</Chip>)}
          </Group>
          {model.series.length > 0 && model.bks.length >= 2 && (
            <div className="grid gap-3 xl:grid-cols-2">
              {alsoDefs.map((m) => (
                <div key={m.k} className="rounded-xl border border-foreground/[0.07] p-4">
                  <div className="text-[10px] font-mono uppercase tracking-widest text-foreground/35 mb-2">{m.label}</div>
                  <MetricChart metric={m} series={model.series} rows={model.rowsFor(m.k)} currency={currency} height={200} />
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
