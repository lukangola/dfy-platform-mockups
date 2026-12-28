// client/src/components/CohortProgressionChart.tsx
/**
 * LTV:CAC month by month since first order, break-even (1.0) marked. A switch picks what the lines are:
 *   cohort months — one line per cohort month (cohortProgression); product-line buttons filter
 *   product lines — one averaged line per group (averageProgression); the Country dropdown filters
 *   countries     — one averaged line per country (each country's cohorts fetched); product-line buttons filter
 * The cohort range (3/6/12/All) applies to every mode.
 * Spec: docs/superpowers/specs/2026-11-27-ltv-progression-by-cohort-design.md
 */
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getPerformanceCohorts, type PerformanceCohorts } from "@/lib/api";
import {
  BREAK_EVEN_EPS, PROGRESSION_MIN_CUSTOMERS, STEPS, averageProgression, cohortProgression, selectCohorts, type CohortRow,
} from "@shared/performance/cohorts";
import { ratio, validTimeZone, type RegionDef } from "@shared/performance/engine";

/** One hue (cyan) on a sequential ramp: oldest cohort dimmest, newest brightest (on #0D0F12). */
function rampColor(i: number, n: number): string {
  const t = n <= 1 ? 1 : i / (n - 1);
  return `hsl(188 75% ${Math.round(30 + 42 * t)}%)`;
}
/** Fixed categorical order (same palette as the cards), for countries. */
const COUNTRY_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300"];
const HOVER_COLOR = "hsl(188 90% 78%)";
const TIP_ROWS = 14;
/** Same tolerance as the break-even test in shared/performance/cohorts.ts. */
const reached = (v: number) => v >= 1 - BREAK_EVEN_EPS;
/** Never show a value just below 1 as "1.00" next to a "not yet" chip: round down below break-even. */
const ratioText = (v: number) => ratio(reached(v) ? v : Math.floor(v * 100) / 100);

type Mode = "cohorts" | "groups" | "countries";
const MODES: Array<{ v: Mode; label: string }> = [
  { v: "cohorts", label: "Cohort months" },
  { v: "groups", label: "Product lines" },
  { v: "countries", label: "Countries" },
];

/** One drawn line, whatever the mode. */
interface Series { id: string; label: string; color: string; points: (number | null)[]; breakEven: number | null; horizon: number | null; cohorts?: number[] }

interface TipProps { active?: boolean; label?: string | number; payload?: Array<{ dataKey?: string | number; value?: unknown }> }

export default function CohortProgressionChart({ rows, groups, nowMs, tz, brandId, regions, months, reloadKey, className = "" }: {
  /** cohorts in the chosen range and country */
  rows: CohortRow[];
  /** groups shown on the cards (key, label, card colour) */
  groups: Array<{ key: string; label: string; color: string }>;
  nowMs: number;
  tz: string | undefined;
  /** for the Countries mode, which loads each country's cohorts */
  brandId: string;
  regions: RegionDef[];
  /** the cohort range (null = all) */
  months: number | null;
  /** changes when the page reloads its data: refetch the countries then */
  reloadKey: number;
  className?: string;
}) {
  const [mode, setMode] = useState<Mode>("cohorts");
  const [group, setGroup] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [byRegion, setByRegion] = useState<{ brandId: string; list: Array<{ region: RegionDef; res: PerformanceCohorts }> } | null>(null);
  const [regionError, setRegionError] = useState<string | null>(null);
  // A picked group that is no longer shown (other country or range) falls back to all groups.
  const active = groups.some((g) => g.key === group) ? group : null;
  const regionKeys = regions.map((r) => r.key).join(",");

  useEffect(() => {
    if (mode !== "countries" || !regions.length) return;
    let cancelled = false;
    setRegionError(null);
    Promise.all(regions.map((r) => getPerformanceCohorts(brandId, r.key).then((res) => ({ region: r, res }))))
      .then((list) => { if (!cancelled) setByRegion({ brandId, list }); })
      .catch((err) => { if (!cancelled) setRegionError(err instanceof Error ? err.message : String(err)); });
    return () => { cancelled = true; };
    // regionKeys stands for `regions` (a new array on every page render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, brandId, regionKeys, reloadKey]);

  const prog = useMemo(() => cohortProgression(rows, active, nowMs, tz), [rows, active, nowMs, tz]);

  const series: Series[] = useMemo(() => {
    if (mode === "cohorts") {
      return prog.lines.map((l, i) => ({ id: l.month, label: l.month, color: rampColor(i, prog.lines.length), points: l.points, breakEven: l.breakEven, horizon: l.horizon }));
    }
    if (mode === "groups") {
      return groups
        .map((g) => ({ g, a: averageProgression(rows, g.key, nowMs, tz) }))
        .filter(({ a }) => a.horizon != null)
        .map(({ g, a }) => ({ id: g.key, label: g.label, color: g.color, ...a }));
    }
    if (!byRegion || byRegion.brandId !== brandId) return [];
    const perRegion = byRegion.list.map(({ region, res }, i) => {
      const zone = validTimeZone(res.timezone) ?? tz;
      const rr = selectCohorts(res.cohorts, months, res.nowMs, zone);
      return { region, color: COUNTRY_COLORS[i] ?? "#7d858f", a: averageProgression(rr, active, res.nowMs, zone) };
    });
    const total = perRegion.reduce((s, x) => s + x.a.customers, 0);
    return perRegion
      // "Other" only when it carries at least 3% of the customers (as on the cards)
      .filter((x) => x.a.horizon != null && (x.region.key !== "OTH" || x.a.customers / Math.max(1, total) >= 0.03))
      .map((x) => ({ id: x.region.key, label: `${x.region.flag} ${x.region.label}`, color: x.color, ...x.a }));
  }, [mode, prog, groups, rows, nowMs, tz, byRegion, brandId, months, active]);

  const colors = useMemo(() => new Map(series.map((s) => [s.id, s.color])), [series]);
  const labels = useMemo(() => new Map(series.map((s) => [s.id, s.label])), [series]);
  // A hovered line that is no longer drawn (reload, other filter) must not fade every line.
  const hov = series.some((s) => s.id === hover) ? hover : null;
  // Hovered line drawn last, so the others don't cover it.
  const drawOrder = useMemo(() => [...series.filter((s) => s.id !== hov), ...series.filter((s) => s.id === hov)], [series, hov]);
  const chartData = useMemo(
    () => Array.from({ length: STEPS + 1 }, (_, k) => {
      const o: Record<string, number | null> = { k };
      for (const s of series) o[s.id] = s.points[k];
      return o;
    }),
    [series],
  );
  const cohortsAt = useMemo(() => new Map(series.map((s) => [s.id, s.cohorts])), [series]);
  const seg = (on: boolean) =>
    `px-3 py-1.5 rounded-md text-[13px] ${on ? "bg-primary/15 text-primary border border-primary/30" : "text-foreground/45 hover:text-foreground/75 border border-transparent"}`;
  const loadingCountries = mode === "countries" && !regionError && (!byRegion || byRegion.brandId !== brandId);

  const tip = ({ active: on, label, payload }: TipProps) => {
    if (!on || !payload?.length) return null;
    const k = Number(label);
    const vals = payload
      .filter((p) => typeof p.value === "number")
      .map((p) => ({ id: String(p.dataKey), v: p.value as number }))
      .sort((a, b) => (a.id === hov ? -1 : b.id === hov ? 1 : b.v - a.v));
    if (!vals.length) return null;
    const shown = vals.slice(0, TIP_ROWS);
    return (
      <div className="rounded-md border border-foreground/[0.1] bg-card px-2.5 py-2 text-[13px] shadow-lg">
        <div className="text-foreground/45 mb-1">M{k} · day {k * 30} after first order</div>
        {shown.map((x) => {
          const n = cohortsAt.get(x.id)?.[k];
          return (
            <div key={x.id} className={`flex items-center gap-2 tabular-nums ${hov && x.id !== hov ? "opacity-50" : ""}`}>
              <span className="inline-block h-[2px] w-3 rounded" style={{ background: colors.get(x.id) }} />
              <span className="text-foreground/60">{labels.get(x.id)}</span>
              {n != null && <span className="text-foreground/30">{n} cohort{n === 1 ? "" : "s"}</span>}
              <span className={`ml-auto pl-4 ${reached(x.v) ? "text-ok" : "text-foreground/90"}`}>{ratioText(x.v)}</span>
            </div>
          );
        })}
        {vals.length > shown.length && <div className="text-foreground/35 mt-0.5">+{vals.length - shown.length} more (lower)</div>}
      </div>
    );
  };

  const empty = mode === "cohorts"
    ? (prog.noSpend.length || prog.tooSmall.length
      ? "No cohort in this range has ad spend and enough customers in this group (see the note below)."
      : "No cohort in this range is old enough yet.")
    : "No cohort with ad spend in this range is old enough yet.";

  return (
    <section className={`rounded-xl border border-foreground/[0.07] bg-background p-4 ${className}`}>
      <div className="flex items-center gap-3 flex-wrap mb-2">
        <h2 className="text-[11px] font-mono uppercase tracking-wide text-primary/70">LTV:CAC by month since first order</h2>
        <div className="inline-flex items-center gap-1 rounded-lg border border-foreground/[0.07] p-1">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">Lines</span>
          {MODES.map((m) => (
            <button key={m.v} type="button" aria-pressed={mode === m.v} className={seg(mode === m.v)} onClick={() => { setMode(m.v); setHover(null); }}>{m.label}</button>
          ))}
        </div>
        {mode !== "groups" && (
          <div className="inline-flex items-center gap-1">
            <button type="button" aria-pressed={active === null} className={seg(active === null)} onClick={() => setGroup(null)}>All groups</button>
            {groups.map((g) => (
              <button key={g.key} type="button" aria-pressed={active === g.key} className={seg(active === g.key)} onClick={() => setGroup(g.key)}>{g.label}</button>
            ))}
          </div>
        )}
      </div>

      {regionError && mode === "countries" ? (
        <p className="text-[13px] text-destructive py-6">Could not load the countries: {regionError}</p>
      ) : loadingCountries ? (
        <p className="text-[13px] text-foreground/40 py-6 inline-flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading every country's cohorts…</p>
      ) : series.length === 0 ? (
        <p className="text-[13px] text-foreground/35 py-6">{empty}</p>
      ) : (
        <>
          <div className="h-[300px]" onMouseLeave={() => setHover(null)}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 80, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="k" tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(k) => `M${k}`} stroke="rgba(255,255,255,0.1)" />
                <YAxis tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(v) => ratio(Number(v))} stroke="rgba(255,255,255,0.1)" width={44} domain={[0, "auto"]} />
                <Tooltip content={tip} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} isAnimationActive={false} />
                <ReferenceLine
                  y={1} stroke="rgba(255,255,255,0.6)" strokeDasharray="4 4" ifOverflow="extendDomain"
                  label={{ value: "break-even", position: "right", fill: "rgba(255,255,255,0.55)", fontSize: 10 }}
                />
                {drawOrder.map((s) => {
                  const on = hov === s.id, faded = hov != null && !on;
                  // cohort months share one hue: the hovered one turns bright; categorical lines keep their colour
                  const color = on && mode === "cohorts" ? HOVER_COLOR : s.color;
                  return (
                    <Line
                      key={s.id}
                      dataKey={s.id}
                      name={s.label}
                      stroke={color}
                      strokeWidth={on || mode !== "cohorts" ? 3 : 2}
                      strokeOpacity={faded ? 0.2 : 1}
                      connectNulls={false}
                      isAnimationActive={false}
                      activeDot={false}
                      onMouseEnter={() => setHover(s.id)}
                      onMouseLeave={() => setHover(null)}
                      dot={(p: { cx?: number; cy?: number; index?: number }) => {
                        if (p.cx == null || p.cy == null) return <g key={`${s.id}-${p.index}`} />;
                        // break-even: radius 4 with a surface ring; line end: small dot (a one-point line stays visible)
                        if (p.index === s.breakEven) return <circle key={`${s.id}-be`} cx={p.cx} cy={p.cy} r={4} fill={color} stroke="var(--background)" strokeWidth={2} opacity={faded ? 0.2 : 1} />;
                        if (p.index === s.horizon) return <circle key={`${s.id}-end`} cx={p.cx} cy={p.cy} r={2} fill={color} opacity={faded ? 0.2 : 1} />;
                        return <g key={`${s.id}-${p.index}`} />;
                      }}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(mode === "cohorts" ? [...series].reverse() : series).map((s) => (
              <span
                key={s.id}
                onMouseEnter={() => setHover(s.id)}
                onMouseLeave={() => setHover(null)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-mono tabular-nums cursor-default ${hover === s.id ? "border-primary/40 bg-primary/10" : "border-foreground/[0.07]"}`}
              >
                <span className="inline-block h-[2px] w-3 rounded" style={{ background: s.color }} />
                <span className="text-foreground/70">{s.label}</span>
                <span className="text-foreground/35">→</span>
                {s.breakEven != null
                  ? <span className="text-ok">M{s.breakEven}</span>
                  : <span className="text-foreground/45">not yet · M{s.horizon}</span>}
              </span>
            ))}
          </div>
        </>
      )}

      <p className="mt-2 text-xs text-foreground/30">
        {mode === "cohorts"
          ? "Each line = customers who first ordered in that month. "
          : `Each line = all cohorts in the range averaged${mode === "groups" ? " per product line" : " per country"}: Σ gross profit ÷ Σ (customers × their month's CAC), bigger months weigh more. Later months only use cohorts old enough to have them (the tooltip shows how many), so a bend can come from the cohort mix. `}
        M0 = the first order, Mk = day 30·k. 1.0 = paid back; the dot marks the month it was reached.
        {mode === "cohorts" && prog.noSpend.length > 0 && ` No ad spend: ${prog.noSpend.join(", ")}.`}
        {mode === "cohorts" && prog.tooSmall.length > 0 && ` Under ${PROGRESSION_MIN_CUSTOMERS} customers: ${prog.tooSmall.join(", ")}.`}
      </p>
    </section>
  );
}
