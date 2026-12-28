// client/src/components/RetentionView.tsx
/**
 * Retention — repeat purchases and subscriptions for one brand and country (sections A–G of the Retention page).
 *   A scorecards      take rate, natural repeat rate, days to the 2nd / 3rd order, first renewal, 12-month retention, subscription revenue
 *   B product lines   the same numbers for All products and every product line (click a row to select it)
 *   C subscribers     share who reached renewal 1…12, per plan, and where they are lost
 *   D one-time buyers days between purchases (histogram + median), cumulative repeat curve, monthly repeat rate
 *   E value           gross profit per customer since the first order, one-time buyers vs subscribers, against CAC
 *   F recurring base  net sales per calendar month: new customers, renewals, other returning; subscription table
 *   G cohorts         first-order month × month 1…12: share who ordered in that month
 * Math: shared/performance/retention.ts. Data: GET /api/performance/retention.
 * Colour follows the entity: one-time buyers blue, subscribers / subscriptions orange, new customers green.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getPerformanceRetention, type PerformanceRetention } from "@/lib/api";
import {
  ALL_SEGMENT, baseMonths, cohortTable, gapHistogram, monthlyActivity, renewalCurve, repeatCurve, retentionSummary, valueLines,
  PERIODS, PERIOD_DAYS, type Pick, type Who,
} from "@shared/performance/retention";
import { money, num, validTimeZone, type RegionKey } from "@shared/performance/engine";

export const RETENTION_SECTIONS = [
  { id: "ret-overview", label: "Overview" },
  { id: "ret-lines", label: "Product lines" },
  { id: "ret-subscribers", label: "Subscribers" },
  { id: "ret-onetime", label: "One-time buyers" },
  { id: "ret-value", label: "Value" },
  { id: "ret-base", label: "Recurring base" },
  { id: "ret-cohorts", label: "Cohorts" },
];

const C_OTP = "#3987e5", C_SUB = "#d95926", C_NEW = "#199e70";
/** a plan keeps its colour whatever else is shown: by interval, never by rank */
const PLAN_COLORS: Record<number, string> = { 30: "#c98500", 60: "#3987e5", 90: "#008300", 120: "#199e70", 180: "#d55181" };
const C_ALL_PLANS = "rgba(255,255,255,0.85)";
const MONTH_CHOICES: Array<{ v: number | null; label: string }> = [
  { v: 3, label: "3 months" }, { v: 6, label: "6 months" }, { v: 12, label: "12 months" }, { v: null, label: "All" },
];
/** a plan gets its own line from this many subscribers on (fewer = a jumpy line) */
const PLAN_MIN_SUBSCRIBERS = 30;
/** a renewal step or a retention share is shown from this many subscribers old enough on */
const MIN_BASE = 20;
const AXIS = { fill: "rgba(255,255,255,0.45)", fontSize: 10 };
const GRID = "rgba(255,255,255,0.06)";

/** Percent with one decimal below 10%, none above. */
const pc = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(v !== 0 && Math.abs(v) < 0.0995 ? 1 : 0)}%`);
const days = (v: number | null | undefined): string => (v == null ? "—" : `${Number.isInteger(v) ? v : v.toFixed(1)} days`);
const planLabel = (d: number): string => (d === 0 ? "Plan unknown" : d % 30 === 0 ? `Every ${d / 30 === 1 ? "month" : `${d / 30} months`}` : `Every ${d} days`);
const monthName = (m: string): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

/** Loosened recharts tooltip props (same workaround as OfferEconomicsView). */
interface TipProps { active?: boolean; label?: string | number; payload?: Array<{ dataKey?: string | number; value?: unknown; payload?: Record<string, unknown> }> }

function TipBox({ title, rows }: { title: string; rows: Array<{ color?: string; dashed?: boolean; label: string; value: string }> }) {
  return (
    <div className="rounded-md border border-foreground/[0.1] bg-card px-2.5 py-2 text-[13px] shadow-lg">
      <div className="text-foreground/45 mb-1">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 tabular-nums">
          {r.color && <span className={r.dashed ? "inline-block w-3 border-t border-dashed" : "inline-block h-[2px] w-3 rounded"} style={r.dashed ? { borderColor: r.color } : { background: r.color }} />}
          <span className="text-foreground/60">{r.label}</span>
          <span className="ml-auto pl-4 text-foreground/90">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

function Card({ label, value, unit, sub, hint }: { label: string; value: string; unit?: string; sub: React.ReactNode; hint: string }) {
  return (
    <div className="rounded-xl border border-foreground/[0.07] bg-background p-4" title={hint}>
      <div className="text-[10px] font-mono uppercase tracking-wider text-foreground/40">{label}</div>
      <div className="mt-2 text-2xl font-display font-medium tracking-tight text-foreground tabular-nums">
        {value}{unit && <span className="ml-2 text-xs font-normal text-foreground/40">{unit}</span>}
      </div>
      <div className="mt-2 text-[13px] text-foreground/45 leading-relaxed">{sub}</div>
    </div>
  );
}

function Head({ id, title, note, children }: { id: string; title: string; note: string; children?: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-16 flex items-end justify-between gap-3 flex-wrap mb-3">
      <div>
        <h2 className="text-sm font-medium text-foreground/85">{title}</h2>
        <p className="text-[13px] text-foreground/40 mt-0.5">{note}</p>
      </div>
      {children}
    </div>
  );
}

function Legend({ items }: { items: Array<{ color: string; label: string; value?: string; dashed?: boolean }> }) {
  return (
    <div className="flex items-center gap-4 flex-wrap mb-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-[13px] text-foreground/60">
          <span className={i.dashed ? "w-3 border-t border-dashed" : "w-3 h-0.5"} style={i.dashed ? { borderColor: i.color } : { background: i.color }} />
          {i.label}{i.value != null && <span className="text-foreground/85"> {i.value}</span>}
        </span>
      ))}
    </div>
  );
}

const box = "rounded-xl border border-foreground/[0.07] bg-background p-4";
const foot = "mt-2 text-xs text-foreground/30 leading-relaxed";
const seg = (active: boolean) =>
  `px-3 py-1.5 rounded-md text-[13px] ${active ? "bg-primary/15 text-primary border border-primary/30" : "text-foreground/45 hover:text-foreground/75 border border-transparent"}`;

export default function RetentionView({ brandId, region, currency, tz, syncing, reloadKey }: {
  brandId: string;
  region: RegionKey | null;
  currency: string;
  /** the page's validated shop time zone; the response's zone wins once loaded */
  tz: string | undefined;
  /** a sync (or history re-pull) is running; the page reloads when it ends */
  syncing: boolean;
  /** changes whenever the page reloads its data: refetch then */
  reloadKey: number;
}) {
  // Tagged with its brand, so switching brands never shows the previous brand's numbers.
  const [loaded, setLoaded] = useState<{ brandId: string; value: PerformanceRetention } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [segment, setSegment] = useState<string>(ALL_SEGMENT);
  const [months, setMonths] = useState<number | null>(null);
  const [gap, setGap] = useState<"gap12" | "gap23">("gap12");
  const [who, setWho] = useState<Who>("otp");

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    getPerformanceRetention(brandId, region)
      .then((r) => { if (!cancelled) setLoaded({ brandId, value: r }); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [brandId, region, reloadKey]);

  const res = loaded?.brandId === brandId ? loaded.value : null;
  const zone = validTimeZone(res?.timezone) ?? tz;
  // A product line that the brand no longer has (or another brand's) falls back to all products.
  const activeSegment = res?.segments.some((s) => s.key === segment) ? segment : ALL_SEGMENT;

  const view = useMemo(() => {
    if (!res) return null;
    const pick: Pick = { segment: activeSegment, months, tz: zone };
    const summary = retentionSummary(res, pick);
    const lineRows = res.segments.map((s) => {
      const share = s.key === ALL_SEGMENT ? res.last30 : res.last30.lines[s.key];
      return { ...s, summary: retentionSummary(res, { ...pick, segment: s.key }), subShare: share && share.rev > 0 ? share.subRev / share.rev : null };
    });
    const allPlans = renewalCurve(res, pick, null, MIN_BASE);
    const planCurves = res.plans
      .map((p) => ({ plan: p, color: PLAN_COLORS[p] ?? "#7d858f", curve: renewalCurve(res, pick, p, MIN_BASE) }))
      .filter((p) => p.plan > 0 && p.curve.subscribers >= PLAN_MIN_SUBSCRIBERS);
    const renewalData = allPlans.points.map((pt, i) => {
      const o: Record<string, number | null> = { k: pt.k, all: pt.share };
      for (const p of planCurves) o[`p${p.plan}`] = p.curve.points[i].share;
      return o;
    });
    const hist = gapHistogram(res, pick, gap);
    const histData = hist.bins.map((b) => ({ ...b, label: `${b.from}–${b.to}`, share: hist.total > 0 ? b.count / hist.total : 0 }));
    const binOf = (d: number | null) => (d == null ? null : histData.find((b) => d >= b.from && d <= b.to)?.label ?? null);
    const curve = repeatCurve(res, pick);
    const monthly = monthlyActivity(res, pick);
    const value = valueLines(res, pick);
    const valueData = value.otp.points.map((pt, i) => ({ day: pt.day, otp: pt.value, sub: value.sub.points[i].value }));
    const base = baseMonths(res, months, zone);
    const table = cohortTable(res, pick, who);
    const tableMax = Math.max(0.0001, ...table.flatMap((r) => r.cells.filter((c): c is number => c != null)));
    return { pick, summary, lineRows, allPlans, planCurves, renewalData, hist, histData, binOf, curve, monthly, value, valueData, base, table, tableMax };
  }, [res, activeSegment, months, zone, gap, who]);

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
        <AlertTriangle size={13} /> {error}
      </div>
    );
  }
  if (!res || !view) {
    return <div className="flex items-center gap-2 text-foreground/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading retention… the first load reads the whole order history and can take a few seconds.</div>;
  }

  const { summary: s, lineRows, allPlans, planCurves, renewalData, hist, histData, binOf, curve, monthly, value, valueData, base, table, tableMax } = view;
  const dim = loading ? "opacity-50 transition-opacity" : "transition-opacity";
  // the currency the server reported with these numbers (the page's is the fallback)
  const cur = res.currency || currency;
  const segLabel = res.segments.find((x) => x.key === activeSegment)?.label ?? "All products";
  const gp = (v: number | null | undefined) => (v == null ? "—" : money(v, 0, cur));
  const subShare30 = res.last30.rev > 0 ? res.last30.subRev / res.last30.rev : null;
  const medianBin = binOf(hist.median);
  // plan marks on the histogram: the plans with enough subscribers in the brand overall, whatever the range
  const shownPlans = planCurves.map((p) => p.plan).filter((p) => p <= 365);
  const lost = allPlans.points.filter((p) => p.k >= 1 && p.lost != null);
  const paybackText = (l: typeof value.otp) => (l.payback != null ? `${l.payback * PERIOD_DAYS} days` : l.paybackHorizon != null ? `not within ${l.paybackHorizon * PERIOD_DAYS} days` : "—");
  const pctAxis = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <div className="space-y-10">
      {/* banners */}
      <div className="space-y-1.5 empty:hidden">
        {!res.history.fullHistory && (
          <p className="text-[13px] text-warning flex items-center gap-1.5">
            <AlertTriangle size={12} /> Only orders since {res.history.from?.slice(0, 10) ?? "—"} are synced: older customers can look new, and repeat numbers need more history. Performance → Data sources → Re-pull order history (keeps data).
          </p>
        )}
        {res.markersAt == null && (
          <p className="text-[13px] text-warning flex items-center gap-1.5">
            <AlertTriangle size={12} /> Subscription orders are only marked on recently synced orders. Until the order history is read once more, the subscription numbers are incomplete and renewals of older orders count as repeats: Performance → Data sources → Re-pull order history (keeps data).
          </p>
        )}
        {syncing && (
          <p className="text-[13px] text-foreground/45 flex items-center gap-1.5">
            <Loader2 size={12} className="animate-spin" /> Syncing… the numbers update when it finishes.
          </p>
        )}
      </div>

      {/* controls */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">Product line</span>
          {res.segments.map((x) => (
            <button key={x.key} type="button" aria-pressed={activeSegment === x.key} className={seg(activeSegment === x.key)} onClick={() => setSegment(x.key)}
              title={x.key === ALL_SEGMENT ? "Every customer" : `Customers whose first order contained ${x.label}. Every later order of theirs counts.`}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1" title="Customers by the month of their first order; subscribers by the month their subscription started">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">First ordered in the last</span>
          {MONTH_CHOICES.map((c) => (
            <button key={c.label} type="button" aria-pressed={months === c.v} className={seg(months === c.v)} onClick={() => setMonths(c.v)}>{c.label}</button>
          ))}
        </div>
        {loading && <Loader2 size={12} className="animate-spin text-foreground/40" />}
        <span className="text-xs text-foreground/30">
          {num(s.customers)} customers · {num(s.otp)} one-time buyers · {num(s.subscribers)} subscribers{res.excludedNoCustomer ? ` · ${num(res.excludedNoCustomer)} orders without a customer left out` : ""}
        </span>
      </div>

      {/* A. scorecards */}
      <section className={dim}>
        <Head id="ret-overview" title={`Overview · ${segLabel}`} note="Do customers come back on their own, how many subscribe, and how long do subscribers stay?" />
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          <Card label="Natural repeat rate" value={pc(s.repeatBy["365"])} unit="within 12 months"
            hint="One-time buyers who ordered again by themselves within 365 days ÷ all one-time buyers of first-order months that ended at least 365 days ago. Renewals made by the subscription app do not count."
            sub={<>within 90 days <span className="text-foreground/80">{pc(s.repeatBy["90"])}</span> · 180 days <span className="text-foreground/80">{pc(s.repeatBy["180"])}</span><br />in an average month <span className="text-foreground/80">{pc(s.monthlyRepeat)}</span> (rule of thumb: 5% minimum, 10% good){s.repeatBy["365"] == null && <><br />no first-order month in this range is 12 months old yet</>}</>} />
          <Card label="Days to 2nd order" value={days(s.median12)} unit="median"
            hint="Median days between a one-time buyer's first and second purchase. This is the customer's natural rhythm. Orders on the same day count as one purchase; gaps up to 365 days."
            sub={<>from {num(s.n12)} second purchases{months != null && <><br />recent months only show their fast returners</>}</>} />
          <Card label="Days from 2nd to 3rd order" value={days(s.median23)} unit="median"
            hint="Median days between a one-time buyer's second and third purchase; gaps up to 365 days."
            sub={<>from {num(s.n23)} third purchases</>} />
          <Card label="Subscription take rate" value={pc(s.takeRate)} unit="of new customers"
            hint="New customers whose first order is a subscription ÷ all new customers."
            sub={<>{num(s.sub)} of {num(s.customers)} started on a subscription<br />{num(s.otpLaterSub)} one-time buyers subscribed later</>} />
          {res.hasSubscriptions ? (
            <>
              <Card label="First renewal" value={pc(s.firstRenewal)} unit="of subscribers"
                hint="Subscribers who received their first renewal order ÷ subscribers whose first renewal was due at least 15 days ago. Rule of thumb from the video: 60–65% with a good product alone, 75–80% and up with onboarding."
                sub={<>of {num(s.firstRenewalOf)} subscribers old enough<br />rule of thumb 60–65%, with onboarding 75–80%</>} />
              <Card label="12-month retention" value={pc(s.retention12)} unit="of subscribers"
                hint="Subscribers with a subscription order on or after day 350 ÷ subscribers who started more than 12 months and one plan interval ago. Rule of thumb: under 10% the brand lives on new customers, 20–25% compounds."
                sub={<>of {num(s.retention12Of)} subscribers old enough<br />rule of thumb: under 10% weak, 20–25% compounding</>} />
              <Card label="Subscription revenue" value={money(res.last30.subRev, 0, cur)} unit="last 30 days"
                hint="Net sales of subscription orders (first orders and renewals) in the last 30 days, all products, in the selected country. Active = last subscription order not older than 1.5 plan intervals (an estimate: cancellations are not visible in Shopify orders)."
                sub={<>{pc(subShare30)} of net sales · all products<br />about {num(res.activeNow)} active subscribers</>} />
            </>
          ) : (
            <div className={`${box} sm:col-span-2 xl:col-span-3 flex items-center text-[13px] text-foreground/45`}>No subscription orders found for this brand.</div>
          )}
        </div>
      </section>

      {/* B. by product line */}
      {lineRows.length > 1 && (
        <section className={dim}>
          <Head id="ret-lines" title="By product line" note="A row is the customers whose first order contained that line. Every later order of theirs counts as a repeat. Click a row to see it below." />
          <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
            <table className="w-full text-[12px] tabular-nums">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                  <th className="text-left font-normal px-4 py-3">First order contained</th>
                  <th className="text-right font-normal px-3 py-3">One-time buyers</th>
                  <th className="text-right font-normal px-3 py-3" title="Ordered again within 12 months">Repeat rate 12 mo</th>
                  <th className="text-right font-normal px-3 py-3" title="Median">Days to 2nd order</th>
                  <th className="text-right font-normal px-3 py-3" title="Median">Days 2nd → 3rd</th>
                  <th className="text-right font-normal px-3 py-3">Take rate</th>
                  <th className="text-right font-normal px-3 py-3">First renewal</th>
                  <th className="text-right font-normal px-3 py-3">12-month retention</th>
                  <th className="text-right font-normal px-3 py-3" title="Subscription net sales ÷ net sales of the line's products, last 30 days">Sub. share 30 d</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/[0.06]">
                {lineRows.map((r) => (
                  <tr key={r.key} onClick={() => setSegment(r.key)} className={`cursor-pointer hover:bg-foreground/[0.03] ${r.key === activeSegment ? "bg-primary/[0.06]" : ""}`}>
                    <td className={`px-4 py-2.5 ${r.key === activeSegment ? "text-primary" : "text-foreground/85"}`}>{r.label}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/60">{num(r.summary.otp)}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/85">{pc(r.summary.repeatBy["365"])}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/85">{r.summary.median12 ?? "—"}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/85">{r.summary.median23 ?? "—"}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/75">{pc(r.summary.takeRate)}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/75" title={`${num(r.summary.firstRenewalOf)} subscribers old enough`}>{r.summary.firstRenewalOf >= MIN_BASE ? pc(r.summary.firstRenewal) : "—"}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/75" title={`${num(r.summary.retention12Of)} subscribers old enough`}>{r.summary.retention12Of >= MIN_BASE ? pc(r.summary.retention12) : "—"}</td>
                    <td className="px-3 py-2.5 text-right text-foreground/75">{pc(r.subShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={foot}>A customer whose first order holds two lines is in both rows, so the rows add up to more than All products. "—" means no first-order month in the range is old enough yet, or fewer than {MIN_BASE} subscribers are.</p>
        </section>
      )}

      {/* C. subscribers */}
      {res.hasSubscriptions && (
        <section className={dim}>
          <Head id="ret-subscribers" title={`Subscribers: how long they stay · ${segLabel}`} note="Share of subscribers who received renewal 1, 2, 3 … Each step only counts subscribers whose renewal was due at least 15 days ago." />
          <div className={box}>
            {allPlans.subscribers === 0 ? (
              <p className="text-[13px] text-foreground/35">No subscriptions started in this range.</p>
            ) : (
              <>
                <Legend items={[
                  { color: C_ALL_PLANS, label: "All plans", value: `${num(allPlans.subscribers)} subscribers` },
                  ...planCurves.map((p) => ({ color: p.color, label: planLabel(p.plan), value: num(p.curve.subscribers) })),
                ]} />
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={renewalData} margin={{ top: 8, right: 24, bottom: 4, left: 4 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="k" tick={AXIS} tickFormatter={(k) => (k === 0 ? "Start" : `Renewal ${k}`)} stroke="rgba(255,255,255,0.1)" interval={0} />
                      <YAxis tick={AXIS} tickFormatter={pctAxis} domain={[0, 1]} stroke="rgba(255,255,255,0.1)" width={44} />
                      <Tooltip isAnimationActive={false} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} content={({ active, label, payload }: TipProps) => {
                        if (!active || !payload?.length) return null;
                        const k = Number(label);
                        const val = (key: string) => { const v = payload.find((p) => p.dataKey === key)?.value; return typeof v === "number" ? pc(v) : "—"; };
                        return <TipBox title={k === 0 ? "Subscription started" : `Reached renewal ${k} · ${num(allPlans.points[k]?.of)} old enough`} rows={[
                          { color: C_ALL_PLANS, label: "All plans", value: val("all") },
                          ...planCurves.map((p) => ({ color: p.color, label: planLabel(p.plan), value: val(`p${p.plan}`) })),
                        ]} />;
                      }} />
                      {planCurves.map((p) => <Line key={p.plan} dataKey={`p${p.plan}`} stroke={p.color} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />)}
                      <Line dataKey="all" stroke={C_ALL_PLANS} strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                {lost.length > 0 && (
                  <p className="mt-3 text-[13px] text-foreground/50 leading-relaxed">
                    Where they are lost, all plans (share of subscribers):{" "}
                    {lost.map((p, i) => (
                      <span key={p.k}>{i > 0 && " · "}
                        <span className={p.k === allPlans.biggestDrop ? "text-warning" : "text-foreground/80"}>
                          {p.k === 1 ? "before renewal 1" : `renewal ${p.k - 1} → ${p.k}`}: {pc(p.lost)}
                        </span>
                      </span>
                    ))}
                    {allPlans.biggestDrop != null && <span className="text-foreground/35"> · largest in amber</span>}
                  </p>
                )}
              </>
            )}
            <p className={foot}>
              A subscriber is a customer with a subscription order; they count from their first one, in the month it was placed. Reached renewal k = at least k renewal orders made by the subscription app.
              Counted per customer, not per subscription. Later steps rest on older subscribers only, so a line can rise slightly. Skips and pauses are not visible in Shopify orders: a skipped delivery shows up as a late renewal.
              Plans with fewer than {PLAN_MIN_SUBSCRIBERS} subscribers are only in "All plans". A step is shown once {MIN_BASE} subscribers are old enough for it.
            </p>
          </div>
        </section>
      )}

      {/* D. one-time buyers */}
      <section className={dim}>
        <Head id="ret-onetime" title={`One-time buyers: when they come back · ${segLabel}`} note="Purchases customers placed themselves. This is the natural rhythm a subscription should ship at.">
          <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1">
            <button type="button" aria-pressed={gap === "gap12"} className={seg(gap === "gap12")} onClick={() => setGap("gap12")}>1st → 2nd order</button>
            <button type="button" aria-pressed={gap === "gap23"} className={seg(gap === "gap23")} onClick={() => setGap("gap23")}>2nd → 3rd order</button>
          </div>
        </Head>
        <div className={box}>
          <Legend items={[
            { color: C_OTP, label: gap === "gap12" ? "Second purchases by days since the first" : "Third purchases by days since the second", value: num(hist.total) },
            { color: "rgba(255,255,255,0.75)", dashed: true, label: "Median", value: days(hist.median) },
            ...(shownPlans.length ? [{ color: C_SUB, dashed: true, label: "Subscription plans ship every", value: `${shownPlans.join(" / ")} days` }] : []),
          ]} />
          {hist.total === 0 ? (
            <p className="text-[13px] text-foreground/35 py-6">No {gap === "gap12" ? "second" : "third"} purchases in this range yet.</p>
          ) : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={histData} margin={{ top: 18, right: 12, bottom: 4, left: 4 }} barCategoryGap={2}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} stroke="rgba(255,255,255,0.1)" interval={1} tickFormatter={(l: string) => l.split("–")[1]} />
                  <YAxis tick={AXIS} stroke="rgba(255,255,255,0.1)" width={44} tickFormatter={(v) => num(Number(v))} />
                  <Tooltip isAnimationActive={false} cursor={{ fill: "rgba(255,255,255,0.05)" }} content={({ active, payload }: TipProps) => {
                    const b = payload?.[0]?.payload as { from: number; to: number; count: number; share: number } | undefined;
                    if (!active || !b) return null;
                    return <TipBox title={`${b.from}–${b.to} days after the ${gap === "gap12" ? "first" : "second"} order`} rows={[{ color: C_OTP, label: "Buyers", value: `${num(b.count)} (${pc(b.share)})` }]} />;
                  }} />
                  <Bar dataKey="count" fill={C_OTP} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  {shownPlans.map((p) => {
                    const x = binOf(p);
                    return x ? <ReferenceLine key={p} x={x} stroke={C_SUB} strokeDasharray="3 4" strokeOpacity={0.8} /> : null;
                  })}
                  {medianBin && <ReferenceLine x={medianBin} stroke="rgba(255,255,255,0.75)" strokeDasharray="4 4" label={{ value: `median ${days(hist.median)}`, position: "top", fill: "rgba(255,255,255,0.7)", fontSize: 10 }} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className={foot}>
            Bars are 15 days wide; the axis shows the last day of each bar. Orders within 24 hours of the previous one count as the same purchase. Gaps longer than 365 days are left out.
            If most buyers come back later than the shortest plan ships, that plan ships too fast for them.
          </p>
        </div>

        <div className="grid gap-3 grid-cols-1 xl:grid-cols-2 mt-3">
          <div className={box}>
            <h3 className="text-[11px] font-mono uppercase tracking-wide text-primary/70 mb-2">Bought again by day …</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 8, right: 24, bottom: 4, left: 4 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="day" type="number" domain={[0, 365]} ticks={[30, 90, 180, 270, 365]} tick={AXIS} tickFormatter={(d) => `${d} d`} stroke="rgba(255,255,255,0.1)" />
                  <YAxis tick={AXIS} tickFormatter={pctAxis} stroke="rgba(255,255,255,0.1)" width={44} />
                  <Tooltip isAnimationActive={false} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} content={({ active, label, payload }: TipProps) => {
                    if (!active || !payload?.length) return null;
                    const v = payload[0]?.value;
                    return <TipBox title={`By day ${label} after the first order`} rows={[{ color: C_OTP, label: "One-time buyers who bought again", value: typeof v === "number" ? pc(v) : "—" }]} />;
                  }} />
                  <Line dataKey="share" stroke={C_OTP} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className={foot}>Share of one-time buyers with a second purchase by that day. Each point uses only first-order months old enough to have reached it.</p>
          </div>
          <div className={box}>
            <h3 className="text-[11px] font-mono uppercase tracking-wide text-primary/70 mb-2">Monthly repeat rate</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthly} margin={{ top: 8, right: 84, bottom: 4, left: 4 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="k" tick={AXIS} tickFormatter={(k) => `M${k}`} stroke="rgba(255,255,255,0.1)" interval={0} />
                  <YAxis tick={AXIS} tickFormatter={pctAxis} stroke="rgba(255,255,255,0.1)" width={44} domain={[0, (max: number) => Math.max(0.16, Math.ceil(max * 20) / 20)]} />
                  <Tooltip isAnimationActive={false} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} content={({ active, label, payload }: TipProps) => {
                    if (!active || !payload?.length) return null;
                    const v = payload[0]?.value, k = Number(label);
                    return <TipBox title={`Month ${k}: days ${(k - 1) * PERIOD_DAYS + 1}–${k * PERIOD_DAYS} after the first order`} rows={[{ color: C_OTP, label: "One-time buyers who ordered", value: typeof v === "number" ? pc(v) : "—" }]} />;
                  }} />
                  {[0.05, 0.1, 0.15].map((y) => (
                    <ReferenceLine key={y} y={y} stroke="rgba(255,255,255,0.3)" strokeDasharray="2 4" label={{ value: `${y * 100}% ${y === 0.05 ? "minimum" : y === 0.1 ? "good" : "excellent"}`, position: "right", fill: "rgba(255,255,255,0.4)", fontSize: 9 }} />
                  ))}
                  <Line dataKey="otp" stroke={C_OTP} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className={foot}>Share of one-time buyers who placed an order in each 30-day month after their first. The dotted lines are the video's rule of thumb for products used daily; products bought less often run lower.</p>
          </div>
        </div>
      </section>

      {/* E. value */}
      <section className={dim}>
        <Head id="ret-value" title={`Value per customer · ${segLabel}`} note="Gross profit per customer since the first order: does it keep growing, or is it all made in the first weeks?" />
        <div className={box}>
          {!res.marginsSet ? (
            <p className="text-[13px] text-warning inline-flex items-center gap-1.5"><AlertTriangle size={12} /> Set a fallback margin per product line and for Other (Performance → Data sources → Advanced) to see gross profit.</p>
          ) : (
            <>
              <Legend items={[
                { color: C_OTP, label: "One-time buyers", value: `${num(value.otp.customers)} · payback ${paybackText(value.otp)} · ${pc(value.otp.first90Share)} of 12-month profit in the first 90 days` },
                ...(value.sub.customers > 0 ? [{ color: C_SUB, label: "Subscribers from day one", value: `${num(value.sub.customers)} · payback ${paybackText(value.sub)} · ${pc(value.sub.first90Share)} in the first 90 days` }] : []),
                { color: "rgba(255,255,255,0.6)", dashed: true, label: region ? "Country CAC" : "CAC", value: gp(value.cac) },
              ]} />
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={valueData} margin={{ top: 8, right: 24, bottom: 4, left: 4 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="day" tick={AXIS} tickFormatter={(d) => `${d} d`} stroke="rgba(255,255,255,0.1)" />
                    <YAxis tick={AXIS} tickFormatter={(v) => money(Number(v), 0, cur)} stroke="rgba(255,255,255,0.1)" width={70} />
                    <Tooltip isAnimationActive={false} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} content={({ active, label, payload }: TipProps) => {
                      if (!active || !payload?.length) return null;
                      const val = (key: string) => { const v = payload.find((p) => p.dataKey === key)?.value; return typeof v === "number" ? money(v, 0, cur) : "—"; };
                      return <TipBox title={`Day ${label} after the first order`} rows={[
                        { color: C_OTP, label: "One-time buyers", value: val("otp") },
                        ...(value.sub.customers > 0 ? [{ color: C_SUB, label: "Subscribers from day one", value: val("sub") }] : []),
                        { color: "rgba(255,255,255,0.6)", dashed: true, label: "CAC", value: gp(value.cac) },
                      ]} />;
                    }} />
                    {value.cac != null && <ReferenceLine y={value.cac} stroke="rgba(255,255,255,0.6)" strokeDasharray="4 4" ifOverflow="extendDomain" />}
                    <Line dataKey="otp" stroke={C_OTP} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                    {value.sub.customers > 0 && <Line dataKey="sub" stroke={C_SUB} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
          <p className={foot}>
            Gross profit = net sales after discounts and refunds − cost of goods, as in Offer economics. One-time buyers who subscribe later stay in the blue line.
            CAC = ad spend of the first-order month ÷ its new customers, the same for both lines. Later days use only months old enough. A high share in the first 90 days means the profit is front-loaded.
          </p>
        </div>
      </section>

      {/* F. recurring base */}
      <section className={dim}>
        <Head id="ret-base" title="Recurring base by month · all products" note="What existing customers bring in each month without ads. Net sales of all Shopify orders in the selected country." />
        <div className={box}>
          <Legend items={[
            { color: C_NEW, label: "New customers" },
            ...(res.hasSubscriptions ? [{ color: C_SUB, label: "Subscription renewals" }] : []),
            { color: C_OTP, label: res.hasSubscriptions ? "Other orders by returning customers" : "Returning customers" },
          ]} />
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={base} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="month" tick={AXIS} tickFormatter={monthName} stroke="rgba(255,255,255,0.1)" />
                <YAxis tick={AXIS} tickFormatter={(v) => money(Number(v), 0, cur)} stroke="rgba(255,255,255,0.1)" width={76} />
                <Tooltip isAnimationActive={false} cursor={{ fill: "rgba(255,255,255,0.05)" }} content={({ active, payload }: TipProps) => {
                  const m = payload?.[0]?.payload as (typeof base)[number] | undefined;
                  if (!active || !m) return null;
                  const total = m.newRev + m.renewRev + m.otherRev;
                  return <TipBox title={monthName(m.month)} rows={[
                    { color: C_NEW, label: "New customers", value: money(m.newRev, 0, cur) },
                    ...(res.hasSubscriptions ? [{ color: C_SUB, label: "Subscription renewals", value: money(m.renewRev, 0, cur) }] : []),
                    { color: C_OTP, label: res.hasSubscriptions ? "Other returning" : "Returning customers", value: money(m.otherRev, 0, cur) },
                    { label: "From existing customers", value: pc(total > 0 ? (m.renewRev + m.otherRev) / total : null) },
                  ]} />;
                }} />
                <Bar dataKey="otherRev" stackId="a" fill={C_OTP} stroke="var(--background)" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="renewRev" stackId="a" fill={C_SUB} stroke="var(--background)" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="newRev" stackId="a" fill={C_NEW} stroke="var(--background)" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        {res.hasSubscriptions && (
          <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin mt-3">
            <table className="w-full text-[12px] tabular-nums">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                  <th className="text-left font-normal px-4 py-3">Month</th>
                  <th className="text-right font-normal px-3 py-3">Net sales</th>
                  <th className="text-right font-normal px-3 py-3" title="Renewals + other orders by returning customers ÷ net sales">From existing customers</th>
                  <th className="text-right font-normal px-3 py-3">Subscription orders</th>
                  <th className="text-right font-normal px-3 py-3" title="First orders and renewals">Subscription net sales</th>
                  <th className="text-right font-normal px-3 py-3">Share of net sales</th>
                  <th className="text-right font-normal px-3 py-3" title="Subscription orders placed by customers">New subscriptions</th>
                  <th className="text-right font-normal px-3 py-3" title="Customers whose last subscription order is not older than 1.5 plan intervals at the end of the month. An estimate.">Active subscribers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-foreground/[0.06]">
                {[...base].reverse().map((m) => {
                  const total = m.newRev + m.renewRev + m.otherRev;
                  return (
                    <tr key={m.month}>
                      <td className="px-4 py-2 text-foreground/80">{m.month}</td>
                      <td className="px-3 py-2 text-right text-foreground/75">{money(total, 0, cur)}</td>
                      <td className="px-3 py-2 text-right text-foreground/75">{pc(total > 0 ? (m.renewRev + m.otherRev) / total : null)}</td>
                      <td className="px-3 py-2 text-right text-foreground/60">{num(m.subOrders)}</td>
                      <td className="px-3 py-2 text-right text-foreground/85">{money(m.subRev, 0, cur)}</td>
                      <td className="px-3 py-2 text-right text-foreground/75">{pc(total > 0 ? m.subRev / total : null)}</td>
                      <td className="px-3 py-2 text-right text-foreground/60">{num(m.newSubs)}</td>
                      <td className="px-3 py-2 text-right text-foreground/60">{num(m.activeSubs)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className={foot}>
          Net sales = after discounts and refunds, without tax and shipping (the Daily view may show revenue with tax). New customers = orders the Daily view counts as new-customer orders, including a subscription's first order.
          This section covers every order in the country, whatever the product line picker says. The current month is not finished.
        </p>
      </section>

      {/* G. cohort table */}
      <section className={dim}>
        <Head id="ret-cohorts" title={`Cohorts · ${segLabel}`} note="Share of each first-order month's customers who ordered in month 1, 2, 3 … after their first order.">
          <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] bg-background p-1">
            <button type="button" aria-pressed={who === "otp"} className={seg(who === "otp")} onClick={() => setWho("otp")} title="Orders they placed themselves">One-time buyers</button>
            {res.hasSubscriptions && <button type="button" aria-pressed={who === "sub"} className={seg(who === "sub")} onClick={() => setWho("sub")} title="Subscribers from day one; renewals count">Subscribers</button>}
            <button type="button" aria-pressed={who === "any"} className={seg(who === "any")} onClick={() => setWho("any")} title="Every customer; renewals count">All customers</button>
          </div>
        </Head>
        <div className="rounded-xl border border-foreground/[0.07] bg-background overflow-x-auto scrollbar-thin">
          <table className="w-full text-[12px] tabular-nums">
            <thead>
              <tr className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">
                <th className="text-left font-normal px-4 py-3">First order</th>
                <th className="text-right font-normal px-3 py-3">Customers</th>
                {Array.from({ length: PERIODS }, (_, i) => <th key={i} className="text-right font-normal px-2 py-3">M{i + 1}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-foreground/[0.06]">
              {table.map((r) => (
                <tr key={r.month}>
                  <td className="px-4 py-2 text-foreground/80">{r.month}</td>
                  <td className="px-3 py-2 text-right text-foreground/60">{num(r.customers)}</td>
                  {r.cells.map((c, i) => (
                    <td key={i} className="px-2 py-2 text-right text-foreground/85"
                      style={c != null && c > 0 ? { background: `rgba(${who === "sub" ? "217,89,38" : "57,135,229"},${(0.06 + 0.5 * (c / tableMax)).toFixed(3)})` } : undefined}>
                      {c == null ? "" : pc(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={foot}>
          Month k = days {`30·(k−1)+1`} to 30·k after the first order ({res.timezone}). One-time buyers: orders they placed themselves. Subscribers and All customers: renewals count too.
          Empty cells: the month is not that old yet. Darker = higher share.
        </p>
      </section>
    </div>
  );
}
