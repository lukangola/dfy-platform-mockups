// client/src/components/OfferEconomicsView.tsx
/**
 * Offer economics — cohort gross-profit LTV vs the country CAC, per front-end group (layout "scorecards first").
 *   cards: LTV:CAC at the milestone, customers, GP per customer at 90 / 365 days, payback, estimated share
 *   reference row: NCPA per offer from the Daily dataset (same numbers as "By product line")
 *   curve: GP per customer by day since first order, one line per group, dashed CAC line
 *   progression: LTV:CAC month by month, one line per cohort month, break-even marked (CohortProgressionChart)
 *   table: cohort months × LTV:CAC per milestone, filterable by group
 * Math: shared/performance/cohorts.ts. Data: GET /api/performance/cohorts.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import CohortProgressionChart from "./CohortProgressionChart";
import { getPerformanceCohorts, type PerformanceCohorts } from "@/lib/api";
import {
  MILESTONES, STEP_DAYS, cohortEndMs, curve, eligible, groupSummary, selectCohorts, tableRow,
  type GroupSummary, type Milestone,
} from "@shared/performance/cohorts";
import { aggProduct, money, num, ratio, pct, validTimeZone, ymdOf, ymdStart, type Dataset, type RegionKey } from "@shared/performance/engine";

/** Fixed categorical order (validated on #0D0F12): colour follows the group's slot, never its rank. */
const GROUP_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300"];
const MONTH_CHOICES: Array<{ v: number | null; label: string }> = [
  { v: 3, label: "3 months" },
  { v: 6, label: "6 months" },
  { v: 12, label: "12 months" },
  { v: null, label: "All" },
];
const PICKABLE: Milestone[] = [90, 180, 365];

/** Loosened recharts tooltip props (same workaround as PerformanceChartDialog). */
interface TipProps { active?: boolean; label?: string | number; payload?: Array<{ dataKey?: string | number; value?: unknown }> }

function paybackText(s: GroupSummary): string {
  if (s.payback != null) return `${s.payback * STEP_DAYS} days`;
  if (s.paybackHorizon != null) return `not within ${s.paybackHorizon * STEP_DAYS} days`;
  return "—";
}

export default function OfferEconomicsView({ brandId, region, currency, tz, data, productLines, syncing, reloadKey }: {
  brandId: string;
  region: RegionKey | null;
  currency: string;
  /** the page's validated shop time zone (validTimeZone(config.timezone)); the response's zone wins once loaded */
  tz: string | undefined;
  /** the Daily dataset (for the NCPA reference row); null while loading */
  data: Dataset | null;
  productLines: Array<{ key: string; label: string }>;
  /** a sync (or history backfill) is running; the page reloads when it ends */
  syncing: boolean;
  /** changes whenever the page reloads its data (after a sync or config save): refetch the cohorts then */
  reloadKey: number;
}) {
  // The response is tagged with its brand, so switching brands never shows the previous brand's cohorts.
  const [loaded, setLoaded] = useState<{ brandId: string; value: PerformanceCohorts } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [months, setMonths] = useState<number | null>(12);
  /** the milestone the user clicked; null = automatic (the largest reachable one) */
  const [picked, setPicked] = useState<Milestone | null>(null);
  const [tableGroup, setTableGroup] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    getPerformanceCohorts(brandId, region)
      .then((r) => { if (!cancelled) setLoaded({ brandId, value: r }); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [brandId, region, reloadKey]);

  const res = loaded?.brandId === brandId ? loaded.value : null;
  // The shop zone the server bucketed cohorts in; the page's zone until the response is here.
  const zone = validTimeZone(res?.timezone) ?? tz;

  const rows = useMemo(() => (res ? selectCohorts(res.cohorts, months, res.nowMs, zone) : []), [res, months, zone]);
  const reachable = useMemo(
    () => new Set(res ? PICKABLE.filter((m) => rows.some((r) => eligible(r.month, m, res.nowMs, zone))) : []),
    [rows, res, zone],
  );
  // Derived, not stored: the user's pick while it is reachable, else the largest reachable milestone, else none.
  const milestone: Milestone | null = picked != null && reachable.has(picked)
    ? picked
    : ([...PICKABLE].reverse().find((m) => reachable.has(m)) ?? null);
  // Without a reachable milestone the cards still show counts and GP; ratios are "—", the note names 90 days.
  const summaryAt: Milestone = milestone ?? PICKABLE[0];

  // Everything derived from the response, computed once per input change (not on every chart hover).
  const view = useMemo(() => {
    if (!res) return null;
    const totalCustomers = rows.reduce((s, r) => s + r.customers, 0);
    const visibleGroups = res.groups
      .map((g, i) => ({ ...g, color: GROUP_COLORS[i] ?? "#7d858f", summary: groupSummary(rows, g.key, summaryAt, res.nowMs, zone) }))
      .filter((g) => g.summary.customers > 0 && (g.key !== "OTH" || g.summary.customers / Math.max(1, totalCustomers) >= 0.03));
    const all = groupSummary(rows, null, summaryAt, res.nowMs, zone);
    const curves = visibleGroups.map((g) => {
      const c = curve(rows, g.key, res.nowMs, zone);
      return { ...g, c, last: [...c.points].reverse().find((p) => p.value != null) ?? null };
    });
    const cac = curve(rows, null, res.nowMs, zone).cac;
    const chartData = curves[0]?.c.points.map((p, i) => {
      const o: Record<string, number | null> = { day: p.day };
      for (const g of curves) o[g.key] = g.c.points[i]?.value ?? null;
      return o;
    }) ?? [];

    // NCPA per offer for the same months, from the Daily dataset (matches "By product line").
    // The Daily dataset may start later than the first cohort: then the row says from when it counts.
    let reference: { from: string | null; lines: Array<{ key: string; label: string; ncpa: number | null }> } = { from: null, lines: [] };
    if (data && rows.length) {
      const first = ymdStart(`${rows[0].month}-01`, zone) ?? 0;
      const t0 = Math.max(first, data.startMs);
      const t1 = Math.min(cohortEndMs(rows[rows.length - 1].month, zone), data.now);
      if (t1 > t0) {
        reference = {
          from: t0 > first ? ymdOf(t0, zone) : null,
          lines: productLines.map((p) => {
            const s = aggProduct(data, t0, t1, region, p.key);
            return { ...p, ncpa: s.ncO > 0 ? s.spend / s.ncO : null };
          }),
        };
      }
    }
    return { totalCustomers, visibleGroups, all, curves, cac, chartData, reference };
  }, [res, rows, summaryAt, zone, data, region, productLines]);

  // A group filter that is no longer shown (other country, other months) falls back to all groups.
  const activeTableGroup = view?.visibleGroups.some((g) => g.key === tableGroup) ? tableGroup : null;
  const tableRows = useMemo(() => {
    if (!res) return [];
    return [...rows].reverse().map((r) => ({
      ...tableRow(r, activeTableGroup, res.nowMs, zone),
      old: Object.fromEntries(MILESTONES.map((m) => [String(m), eligible(r.month, m, res.nowMs, zone)])) as Record<string, boolean>,
    }));
  }, [res, rows, activeTableGroup, zone]);

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
        <AlertTriangle size={13} /> {error}
      </div>
    );
  }
  if (!res || !view) {
    return <div className="flex items-center gap-2 text-foreground/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading cohorts…</div>;
  }

  const { totalCustomers, visibleGroups, all, curves, cac, chartData, reference } = view;
  const cacLabel = region ? "country CAC" : "CAC";
  const dim = loading ? "opacity-50 transition-opacity" : "transition-opacity";
  const gp = (v: number | null | undefined) => (v == null ? "—" : money(v, 0, currency));
  const seg = (active: boolean) =>
    `px-3 py-1.5 rounded-md text-[13px] ${active ? "bg-primary/15 text-primary border border-primary/30" : "text-foreground/45 hover:text-foreground/75 border border-transparent"}`;

  const tip = ({ active, label, payload }: TipProps) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="rounded-md border border-foreground/[0.1] bg-card px-2.5 py-2 text-[13px] shadow-lg">
        <div className="text-foreground/45 mb-1">Day {label} after first order</div>
        {curves.map((g) => {
          const hit = payload.find((p) => p.dataKey === g.key);
          return (
            <div key={g.key} className="flex items-center gap-2 tabular-nums">
              <span className="inline-block h-[2px] w-3 rounded" style={{ background: g.color }} />
              <span className="text-foreground/60">{g.label}</span>
              <span className="ml-auto pl-4 text-foreground/90">{typeof hit?.value === "number" ? money(hit.value, 0, currency) : "—"}</span>
            </div>
          );
        })}
        <div className="flex items-center gap-2 tabular-nums">
          <span className="inline-block w-3 border-t border-dashed border-foreground/60" />
          <span className="text-foreground/60">{cacLabel}</span>
          <span className="ml-auto pl-4 text-foreground/90">{cac == null ? "—" : money(cac, 0, currency)}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {!res.history.fullHistory && (
        <p className="text-[13px] text-warning inline-flex items-center gap-1.5">
          <AlertTriangle size={12} /> Only orders since {res.history.from?.slice(0, 10) ?? "—"} are synced: older customers can look new and earlier cohorts are missing. Data sources → Re-pull order history (keeps data).
        </p>
      )}
      {syncing && (
        <p className="text-[13px] text-foreground/45 inline-flex items-center gap-1.5">
          <Loader2 size={12} className="animate-spin" /> Syncing… the numbers update when it finishes.
        </p>
      )}
      {!res.marginsSet && (
        <p className="text-[13px] text-warning inline-flex items-center gap-1.5">
          <AlertTriangle size={12} /> Set a fallback margin per product line and for Other (Data sources → Advanced) to see gross profit, LTV:CAC and payback.
        </p>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">Cohorts</span>
          {MONTH_CHOICES.map((c) => (
            <button key={c.label} type="button" aria-pressed={months === c.v} className={seg(months === c.v)} onClick={() => setMonths(c.v)}>{c.label}</button>
          ))}
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">LTV after</span>
          {PICKABLE.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={milestone === m}
              disabled={!reachable.has(m)}
              title={reachable.has(m) ? undefined : `No selected cohort is ${m} days old yet`}
              className={`${seg(milestone === m)} disabled:opacity-30`}
              onClick={() => setPicked(m)}
            >
              {m} days
            </button>
          ))}
        </div>
        {loading && <Loader2 size={12} className="animate-spin text-foreground/40" />}
        <span className="text-xs text-foreground/30">
          {num(totalCustomers)} new customers · {cacLabel} {cac == null ? "—" : money(cac, 0, currency)} · {res.excludedNoCustomer ? `${num(res.excludedNoCustomer)} orders without a customer left out · ` : ""}Shopify only
        </span>
      </div>

      {totalCustomers === 0 ? (
        <p className="text-[13px] text-foreground/35 rounded-xl border border-foreground/[0.07] bg-background px-4 py-3">No new customers in this range.</p>
      ) : (
        <>
          <section className={`grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-4 ${dim}`}>
            {visibleGroups.map((g) => (
              <div key={g.key} className="rounded-xl border border-foreground/[0.07] bg-background p-4">
                <div className="flex items-center gap-2 text-[12px] text-foreground/80">
                  <span className="w-2 h-2 rounded-full" style={{ background: g.color }} />{g.label}
                </div>
                <div className="mt-2 text-2xl font-display font-medium tracking-tight text-foreground tabular-nums">
                  {res.marginsSet && milestone != null ? ratio(g.summary.ltvCac) : "—"}
                  <span className="ml-2 text-xs font-normal text-foreground/40">LTV:CAC {summaryAt} d</span>
                </div>
                <dl className="mt-3 space-y-1 text-[13px]">
                  <div className="flex justify-between">
                    <dt className="text-foreground/45">New customers</dt>
                    <dd className="text-foreground/80">{num(g.summary.customers)} ({pct(g.summary.customers / Math.max(1, totalCustomers))})</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-foreground/45">GP per customer 90 d</dt>
                    <dd className="text-foreground/80">{res.marginsSet ? gp(g.summary.gpPerCustomer["90"]) : "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-foreground/45">GP per customer 365 d</dt>
                    <dd className="text-foreground/80">{res.marginsSet ? gp(g.summary.gpPerCustomer["365"]) : "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-foreground/45">Payback</dt>
                    <dd className="text-foreground/80">{res.marginsSet ? paybackText(g.summary) : "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-foreground/45">Estimated cost</dt>
                    <dd className="text-foreground/60">{pct(g.summary.estimatedShare)} of net sales</dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs text-foreground/30">
                  {g.summary.months.length
                    ? `cohorts ${g.summary.months[0]} – ${g.summary.months[g.summary.months.length - 1]}`
                    : `no cohort is ${summaryAt} days old yet`}
                </p>
              </div>
            ))}
          </section>

          {reference.lines.length > 0 && (
            <p className="text-[13px] text-foreground/45">
              Reference, NCPA per offer {reference.from ? `from ${reference.from}` : "(Daily view, same months)"}:{" "}
              {reference.lines.map((r, i) => (
                <span key={r.key}>{i > 0 && " · "}{r.label} <span className="text-foreground/80">{r.ncpa == null ? "—" : money(r.ncpa, 2, currency)}</span></span>
              ))}
              {" "}· {cacLabel} <span className="text-foreground/80">{cac == null ? "—" : money(cac, 2, currency)}</span>
            </p>
          )}

          {res.marginsSet && chartData.length > 0 && (
            <section className={`rounded-xl border border-foreground/[0.07] bg-background p-4 ${dim}`}>
              <div className="flex items-center gap-4 flex-wrap mb-2">
                <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">Gross profit per customer since first order</h2>
                {curves.map((g) => (
                  <span key={g.key} className="inline-flex items-center gap-1.5 text-[13px] text-foreground/60">
                    <span className="w-3 h-0.5" style={{ background: g.color }} />{g.label}{" "}
                    <span className="text-foreground/85">{g.last ? `${gp(g.last.value)} @ ${g.last.day} d` : "—"}</span>
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground/60">
                  <span className="w-3 border-t border-dashed border-foreground/60" />{cacLabel}{" "}
                  <span className="text-foreground/85">{cac == null ? "—" : money(cac, 0, currency)}</span>
                </span>
              </div>
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 48, bottom: 4, left: 4 }}>
                    <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="day" tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(d) => `${d} d`} stroke="rgba(255,255,255,0.1)" />
                    <YAxis
                      tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }}
                      tickFormatter={(v) => money(Number(v), 0, currency)}
                      stroke="rgba(255,255,255,0.1)"
                      width={70}
                    />
                    <Tooltip content={tip} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} isAnimationActive={false} />
                    {cac != null && <ReferenceLine y={cac} stroke="rgba(255,255,255,0.6)" strokeDasharray="4 4" ifOverflow="extendDomain" />}
                    {curves.map((g) => (
                      <Line key={g.key} dataKey={g.key} name={g.label} stroke={g.color} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-xs text-foreground/30">Later days use only cohorts old enough to have them.</p>
            </section>
          )}

          {res.marginsSet && (
            <CohortProgressionChart
              rows={rows}
              groups={visibleGroups.map((g) => ({ key: g.key, label: g.label, color: g.color }))}
              nowMs={res.nowMs}
              tz={zone}
              brandId={brandId}
              regions={data?.regions ?? []}
              months={months}
              reloadKey={reloadKey}
              className={dim}
            />
          )}

          <section className={dim}>
            <div className="flex items-center gap-3 mb-2 flex-wrap">
              <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">Cohorts · LTV:CAC by days since first order</h2>
              <div className="inline-flex items-center gap-1">
                <button type="button" aria-pressed={activeTableGroup === null} className={seg(activeTableGroup === null)} onClick={() => setTableGroup(null)}>All groups</button>
                {visibleGroups.map((g) => (
                  <button key={g.key} type="button" aria-pressed={activeTableGroup === g.key} className={seg(activeTableGroup === g.key)} onClick={() => setTableGroup(g.key)}>{g.label}</button>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
              <table className="w-full text-[12px] tabular-nums">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                    <th className="text-left font-normal px-4 py-3">Cohort</th>
                    <th className="text-right font-normal px-3 py-3">New</th>
                    <th className="text-right font-normal px-3 py-3">CAC</th>
                    {MILESTONES.map((m) => <th key={m} className="text-right font-normal px-3 py-3">{m} d</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-foreground/[0.06]">
                  {tableRows.map((t) => (
                    <tr key={t.month}>
                      <td className="px-4 py-2 text-foreground/80">{t.month}</td>
                      <td className="px-3 py-2 text-right text-foreground/60">{num(t.customers)}</td>
                      <td className="px-3 py-2 text-right text-foreground/60">{t.cac == null ? "—" : money(t.cac, 0, currency)}</td>
                      {MILESTONES.map((m) => {
                        // blank = the cohort is not that old yet; "—" = old enough but no margins or no CAC
                        if (!t.old[String(m)]) return <td key={m} className="px-3 py-2" />;
                        const v = res.marginsSet ? t.ratios[String(m)] : null;
                        const tone = v == null ? "text-foreground/30" : v >= 1 ? "text-ok" : "text-foreground/75";
                        return <td key={m} className={`px-3 py-2 text-right ${tone}`}>{v == null ? "—" : ratio(v)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-foreground/25">
              Cohort = month of a customer's first order ({res.timezone}). Group = product lines in that first order.
              GP = net sales after discounts and refunds − cost of goods (Shopify cost, else the fallback margin).
              CAC = all ad spend in the {region ? "country" : "shop"} that month ÷ its new customers, the same for every group.
              Empty cells: the cohort is not that old yet. "—": no margins set, or no ad spend that month.
              Overall LTV:CAC {summaryAt} d: {res.marginsSet && milestone != null ? ratio(all.ltvCac) : "—"}.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
