# LTV Progression by Cohort Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Offer economics, a chart with one line per cohort month showing LTV:CAC from M0 to M12 since the first order, the break-even month marked, filterable by product line (and by country through the existing dropdown).

**Architecture:** Pure math in `shared/performance/cohorts.ts` (`cohortProgression`), tested with vitest on a hand-built fixture. A new focused React component `client/src/components/CohortProgressionChart.tsx` draws it with recharts and is mounted in `OfferEconomicsView.tsx` under the existing gross-profit curve. No server or database change: the cohorts response already carries `gp["0"]` and `steps[k−1]` (GP up to day 30·k) per cohort × group.

**Tech Stack:** TypeScript, React 19, recharts, Tailwind, vitest.

Spec: `docs/superpowers/specs/2026-11-27-ltv-progression-by-cohort-design.md`.

**Repo rules:** commit only when Marcus asks (no commit steps here). Run commands from the worktree root `/Users/macintosh/Leverage Consulting Dropbox/Projekte/Claude/Claude Code/dfy-platform-mockups/.claude/worktrees/performance-dashboard`. vitest needs `--root .`.

---

## File structure

| File | Responsibility |
|---|---|
| `shared/performance/cohorts.ts` (modify) | add `PROGRESSION_MIN_CUSTOMERS`, `ProgressionLine`, `cohortProgression` |
| `shared/performance/cohorts.test.ts` (modify) | new `describe("cohortProgression")` |
| `client/src/components/CohortProgressionChart.tsx` (create) | the chart section: group picker, line chart, break-even chips, notes |
| `client/src/components/OfferEconomicsView.tsx` (modify) | import and mount the chart; header comment |
| `docs/performance-dashboard.md` (modify) | one sentence in the Offer economics bullet |

---

### Task 1: `cohortProgression` in the shared module

**Files:**
- Modify: `shared/performance/cohorts.ts` (append after `tableRow`, end of file)
- Test: `shared/performance/cohorts.test.ts` (extend the import on lines 3–6, append a new describe at the end)

Context you need: `cellOf(row, key)` (private in the same file) returns the group's cell or, for `key = null`, all groups merged; `cohortCac(row)` = spend ÷ customers or null; `eligible(month, days, nowMs, tz)` = month end + days ≤ now. `STEPS = 12`, `STEP_DAYS = 30`. `cell.gp["0"]` = GP up to day 0, `cell.steps[k-1]` = GP up to day 30·k.

- [ ] **Step 1: Write the failing tests**

Change the import at the top of `shared/performance/cohorts.test.ts` to:

```ts
import {
  MULTI_GROUP, PROGRESSION_MIN_CUSTOMERS, cohortEndMs, cohortProgression, curve, eligible, groupSummary, selectCohorts, tableRow,
  type CohortGroupCell, type CohortRow,
} from "./cohorts";
```

Append at the end of the file:

```ts
describe("cohortProgression", () => {
  // NOW = 1 Apr 2026 (UTC). steps: GP up to day 30·k, k = 1…12 (only the first few matter here).
  const twelve = (first: number[]) => [...first, ...Array(12 - first.length).fill(first[first.length - 1])];
  // Dec 2025: CAC 3000 / 40 = 75; month end 1 Jan + 90 d = 1 Apr → M0…M3 eligible
  const DEC: CohortRow = {
    month: "2025-12", spend: 3000, customers: 40,
    byGroup: {
      GGK: cell(30, [1500, 0, 0, 0, 0, 0], twelve([2000, 2250, 2400, 9999])),
      [MULTI_GROUP]: cell(10, [700, 0, 0, 0, 0, 0], twelve([800, 900, 1000, 9999])),
    },
  };
  // Nov 2025: CAC 1000 / 30; GP at day 0 already 1.2 × cost → break-even at M0
  const NOV: CohortRow = { month: "2025-11", spend: 1000, customers: 30, byGroup: { GGK: cell(30, [1200, 0, 0, 0, 0, 0], twelve([1300])) } };
  // Jan 2026: no ad spend → listed, not drawn
  const JAN26: CohortRow = { month: "2026-01", spend: 0, customers: 35, byGroup: { GGK: cell(35, [500, 0, 0, 0, 0, 0], twelve([600])) } };
  // Feb 2026: CAC 2000 / 40 = 50; month end 1 Mar + 30 d = 31 Mar → M0, M1 eligible; never ≥ 1
  const FEB26: CohortRow = { month: "2026-02", spend: 2000, customers: 40, byGroup: { GGK: cell(40, [800, 0, 0, 0, 0, 0], twelve([1200, 9999])) } };
  // Apr 2026: month not over → no point at all, neither drawn nor listed
  const APR26: CohortRow = { month: "2026-04", spend: 500, customers: 40, byGroup: { GGK: cell(40, [100, 0, 0, 0, 0, 0], twelve([100])) } };
  const ROWS = [FEB26, DEC, APR26, NOV, JAN26]; // unsorted on purpose

  it("gives LTV:CAC per month since first order against the cohort's CAC, oldest cohort first", () => {
    const p = cohortProgression(ROWS, "GGK", NOW, TZ);
    expect(p.lines.map((l) => l.month)).toEqual(["2025-11", "2025-12", "2026-02"]);
    const dec = p.lines[1];
    expect(dec.customers).toBe(30);
    expect(dec.cac).toBe(75);
    expect(dec.points).toHaveLength(13);
    expect(dec.points.slice(0, 4).map((v) => Number(v!.toFixed(4)))).toEqual([0.6667, 0.8889, 1, 1.0667]);
    expect(dec.points.slice(4).every((v) => v === null)).toBe(true);
    expect(dec.horizon).toBe(3);
  });

  it("finds the break-even month: at M0, later, or not yet", () => {
    const p = cohortProgression(ROWS, "GGK", NOW, TZ);
    expect(p.lines.find((l) => l.month === "2025-11")!.breakEven).toBe(0);
    expect(p.lines.find((l) => l.month === "2025-12")!.breakEven).toBe(2); // exactly 1.0 counts
    const feb = p.lines.find((l) => l.month === "2026-02")!;
    expect(feb.breakEven).toBeNull();
    expect(feb.horizon).toBe(1);
    expect(feb.points.slice(0, 3)).toEqual([0.4, 0.6, null]);
  });

  it("lists cohorts without ad spend or with too few customers instead of drawing them", () => {
    expect(cohortProgression(ROWS, "GGK", NOW, TZ).noSpend).toEqual(["2026-01"]);
    expect(PROGRESSION_MIN_CUSTOMERS).toBe(30);
    const multi = cohortProgression(ROWS, MULTI_GROUP, NOW, TZ);
    expect(multi.lines).toEqual([]);
    expect(multi.tooSmall).toEqual(["2025-12"]); // 10 customers; other months have no MULTI cell at all
    expect(multi.noSpend).toEqual([]);
  });

  it("merges all groups when key is null", () => {
    const dec = cohortProgression(ROWS, null, NOW, TZ).lines.find((l) => l.month === "2025-12")!;
    expect(dec.customers).toBe(40);
    expect(Number(dec.points[0]!.toFixed(4))).toBe(Number((2200 / (40 * 75)).toFixed(4)));
    expect(Number(dec.points[1]!.toFixed(4))).toBe(Number((2800 / (40 * 75)).toFixed(4)));
  });

  it("M3 equals the table's 90-day LTV:CAC for the same cohort", () => {
    const dec = cohortProgression([DEC], "GGK", NOW, TZ).lines[0];
    const t = tableRow({ ...DEC, byGroup: { GGK: { ...DEC.byGroup.GGK, gp: { ...DEC.byGroup.GGK.gp, "90": 2400 } } } }, "GGK", NOW, TZ);
    expect(dec.points[3]).toBeCloseTo(t.ratios["90"]!, 10);
  });

  it("returns empty lists for no rows", () => {
    expect(cohortProgression([], null, NOW, TZ)).toEqual({ lines: [], noSpend: [], tooSmall: [] });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm vitest run --root . shared/performance/cohorts.test.ts`
Expected: FAIL — `cohortProgression` / `PROGRESSION_MIN_CUSTOMERS` is not exported (import error).

- [ ] **Step 3: Implement**

Append to the end of `shared/performance/cohorts.ts`:

```ts
/** A cohort needs this many customers in the chosen group to get a progression line (fewer = a jumpy line). */
export const PROGRESSION_MIN_CUSTOMERS = 30;

export interface ProgressionLine {
  /** "YYYY-MM" */
  month: string;
  /** customers of the chosen group (all groups when key is null) */
  customers: number;
  /** country CAC of the cohort */
  cac: number;
  /** STEPS + 1 values, index k = month k since first order (M0 = day 0, Mk = day 30·k); null = not old enough */
  points: (number | null)[];
  /** first k whose LTV:CAC is ≥ 1; null = not yet */
  breakEven: number | null;
  /** last k with a value */
  horizon: number;
}

/**
 * LTV:CAC month by month since first order, one line per cohort month (oldest first): the group's GP up to
 * day 30·k ÷ (the group's customers × the cohort's country CAC). Cohorts whose month has not ended or that
 * have no customer in the group are skipped silently; no ad spend → `noSpend`; under
 * PROGRESSION_MIN_CUSTOMERS customers → `tooSmall`.
 */
export function cohortProgression(rows: CohortRow[], key: string | null, nowMs: number, tz: string | undefined): {
  lines: ProgressionLine[]; noSpend: string[]; tooSmall: string[];
} {
  const lines: ProgressionLine[] = [], noSpend: string[] = [], tooSmall: string[] = [];
  for (const r of [...rows].sort((a, b) => a.month.localeCompare(b.month))) {
    const c = cellOf(r, key);
    if (!c || c.customers <= 0 || !eligible(r.month, 0, nowMs, tz)) continue;
    const cac = cohortCac(r);
    if (cac == null) { noSpend.push(r.month); continue; }
    if (c.customers < PROGRESSION_MIN_CUSTOMERS) { tooSmall.push(r.month); continue; }
    const cost = c.customers * cac;
    const points = Array.from({ length: STEPS + 1 }, (_, k) =>
      eligible(r.month, k * STEP_DAYS, nowMs, tz) ? (k === 0 ? (c.gp["0"] ?? 0) : (c.steps[k - 1] ?? 0)) / cost : null);
    let horizon = 0;
    points.forEach((v, k) => { if (v != null) horizon = k; });
    const be = points.findIndex((v) => v != null && v >= 1);
    lines.push({ month: r.month, customers: c.customers, cac, points, breakEven: be < 0 ? null : be, horizon });
  }
  return { lines, noSpend, tooSmall };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm vitest run --root . shared/performance/cohorts.test.ts`
Expected: PASS (all tests in the file, including the 6 new ones).

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: no output.

---

### Task 2: the chart component and mounting it

**Files:**
- Create: `client/src/components/CohortProgressionChart.tsx`
- Modify: `client/src/components/OfferEconomicsView.tsx` (header comment lines 2–8; imports; mount after the curve section that ends with `</section>` followed by `)}` right before `<section className={dim}>` of the cohort table)

Context: `OfferEconomicsView` computes `rows` (cohorts in the chosen range, `selectCohorts`), `res` (the response: `nowMs`, `marginsSet`), `zone` (shop time zone), `view.visibleGroups` (`{ key, label, color, summary }[]`, groups shown on the cards) and `dim` (a class that fades the section while reloading). Styling follows the existing curve section: dark card `rounded-xl border border-white/[0.07] bg-[#0D0F12] p-4`, cyan mono uppercase headers, `seg()` buttons.

- [ ] **Step 1: Create the component**

`client/src/components/CohortProgressionChart.tsx`:

```tsx
// client/src/components/CohortProgressionChart.tsx
/**
 * LTV:CAC month by month since first order, one line per cohort month, break-even (1.0) marked.
 * Filters: product line (own picker here); country and cohort range come in through `rows`.
 * Math: cohortProgression in shared/performance/cohorts.ts. Spec: docs/superpowers/specs/2026-11-27-ltv-progression-by-cohort-design.md
 */
import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PROGRESSION_MIN_CUSTOMERS, STEPS, cohortProgression, type CohortRow } from "@shared/performance/cohorts";
import { ratio } from "@shared/performance/engine";

/** One hue (cyan) on a sequential ramp: oldest cohort dimmest, newest brightest (on #0D0F12). */
function rampColor(i: number, n: number): string {
  const t = n <= 1 ? 1 : i / (n - 1);
  return `hsl(188 75% ${Math.round(30 + 42 * t)}%)`;
}

interface TipProps { active?: boolean; label?: string | number; payload?: Array<{ dataKey?: string | number; value?: unknown }> }

export default function CohortProgressionChart({ rows, groups, nowMs, tz, className = "" }: {
  /** cohorts in the chosen range and country */
  rows: CohortRow[];
  /** groups shown on the cards (key + label) */
  groups: Array<{ key: string; label: string }>;
  nowMs: number;
  tz: string | undefined;
  className?: string;
}) {
  const [group, setGroup] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  // A picked group that is no longer shown (other country or range) falls back to all groups.
  const active = groups.some((g) => g.key === group) ? group : null;

  const prog = useMemo(() => cohortProgression(rows, active, nowMs, tz), [rows, active, nowMs, tz]);
  const colors = useMemo(() => new Map(prog.lines.map((l, i) => [l.month, rampColor(i, prog.lines.length)])), [prog]);
  const chartData = useMemo(
    () => Array.from({ length: STEPS + 1 }, (_, k) => {
      const o: Record<string, number | null> = { k };
      for (const l of prog.lines) o[l.month] = l.points[k];
      return o;
    }),
    [prog],
  );
  const seg = (on: boolean) =>
    `px-3 py-1.5 rounded-md text-[11px] font-mono ${on ? "bg-cyan-500/15 text-cyan-300 border border-cyan-400/30" : "text-white/45 hover:text-white/75 border border-transparent"}`;

  const tip = ({ active: on, label, payload }: TipProps) => {
    if (!on || !payload?.length) return null;
    const vals = payload
      .filter((p) => typeof p.value === "number")
      .map((p) => ({ month: String(p.dataKey), v: p.value as number }))
      .sort((a, b) => (a.month === hover ? -1 : b.month === hover ? 1 : b.v - a.v));
    if (!vals.length) return null;
    return (
      <div className="rounded-md border border-white/[0.1] bg-[#1A1D23] px-2.5 py-2 text-[11px] font-mono shadow-lg max-h-72 overflow-hidden">
        <div className="text-white/45 mb-1">M{label} · day {Number(label) * 30} after first order</div>
        {vals.map((x) => (
          <div key={x.month} className={`flex items-center gap-2 tabular-nums ${hover && x.month !== hover ? "opacity-50" : ""}`}>
            <span className="inline-block h-[2px] w-3 rounded" style={{ background: colors.get(x.month) }} />
            <span className="text-white/60">{x.month}</span>
            <span className={`ml-auto pl-4 ${x.v >= 1 ? "text-emerald-300" : "text-white/90"}`}>{ratio(x.v)}</span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <section className={`rounded-xl border border-white/[0.07] bg-[#0D0F12] p-4 ${className}`}>
      <div className="flex items-center gap-3 flex-wrap mb-2">
        <h2 className="text-[11px] font-mono uppercase tracking-wide text-cyan-300/70">LTV:CAC by month since first order</h2>
        <div className="inline-flex items-center gap-1">
          <button type="button" aria-pressed={active === null} className={seg(active === null)} onClick={() => setGroup(null)}>All groups</button>
          {groups.map((g) => (
            <button key={g.key} type="button" aria-pressed={active === g.key} className={seg(active === g.key)} onClick={() => setGroup(g.key)}>{g.label}</button>
          ))}
        </div>
      </div>

      {prog.lines.length === 0 ? (
        <p className="text-[11px] font-mono text-white/35 py-6">No cohort in this range is old enough yet.</p>
      ) : (
        <>
          <div className="h-[300px]" onMouseLeave={() => setHover(null)}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 48, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="k" tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(k) => `M${k}`} stroke="rgba(255,255,255,0.1)" />
                <YAxis tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(v) => ratio(Number(v))} stroke="rgba(255,255,255,0.1)" width={44} domain={[0, "auto"]} />
                <Tooltip content={tip} cursor={{ stroke: "rgba(255,255,255,0.35)", strokeWidth: 1 }} isAnimationActive={false} />
                <ReferenceLine
                  y={1} stroke="rgba(255,255,255,0.6)" strokeDasharray="4 4" ifOverflow="extendDomain"
                  label={{ value: "break-even", position: "right", fill: "rgba(255,255,255,0.55)", fontSize: 10 }}
                />
                {prog.lines.map((l) => {
                  const on = hover === l.month, faded = hover != null && !on;
                  return (
                    <Line
                      key={l.month}
                      dataKey={l.month}
                      name={l.month}
                      stroke={colors.get(l.month)}
                      strokeWidth={on ? 3 : 2}
                      strokeOpacity={faded ? 0.2 : 1}
                      connectNulls={false}
                      isAnimationActive={false}
                      activeDot={false}
                      onMouseEnter={() => setHover(l.month)}
                      dot={(p: { cx?: number; cy?: number; index?: number }) =>
                        p.index === l.breakEven && p.cx != null && p.cy != null
                          ? <circle key={`${l.month}-be`} cx={p.cx} cy={p.cy} r={4} fill={colors.get(l.month)} stroke="#0D0F12" strokeWidth={2} opacity={faded ? 0.2 : 1} />
                          : <g key={`${l.month}-${p.index}`} />}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {[...prog.lines].reverse().map((l) => (
              <span
                key={l.month}
                onMouseEnter={() => setHover(l.month)}
                onMouseLeave={() => setHover(null)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-mono tabular-nums cursor-default ${hover === l.month ? "border-cyan-400/40 bg-cyan-500/10" : "border-white/[0.07]"}`}
              >
                <span className="inline-block h-[2px] w-3 rounded" style={{ background: colors.get(l.month) }} />
                <span className="text-white/70">{l.month}</span>
                <span className="text-white/35">→</span>
                {l.breakEven != null
                  ? <span className="text-emerald-300">M{l.breakEven}</span>
                  : <span className="text-white/45">not yet · M{l.horizon}</span>}
              </span>
            ))}
          </div>
        </>
      )}

      <p className="mt-2 text-[10px] font-mono text-white/30">
        Each line = customers who first ordered in that month. M0 = the first order, Mk = day 30·k. LTV:CAC = their gross profit so far ÷ (customers × that month's CAC); 1.0 = paid back. The dot marks the month it was reached.
        {prog.noSpend.length > 0 && ` No ad spend: ${prog.noSpend.join(", ")}.`}
        {prog.tooSmall.length > 0 && ` Under ${PROGRESSION_MIN_CUSTOMERS} customers: ${prog.tooSmall.join(", ")}.`}
      </p>
    </section>
  );
}
```

- [ ] **Step 2: Mount it in `OfferEconomicsView.tsx`**

Add the import below the `recharts` import line:

```tsx
import CohortProgressionChart from "./CohortProgressionChart";
```

In the header comment, after the line ` *   curve: GP per customer by day since first order, one line per group, dashed CAC line`, add:

```tsx
 *   progression: LTV:CAC month by month, one line per cohort month, break-even marked (CohortProgressionChart)
```

Directly after the curve block — the `{res.marginsSet && chartData.length > 0 && ( <section …> … </section> )}` that ends just before `<section className={dim}>` (the cohort table) — insert:

```tsx
          {res.marginsSet && (
            <CohortProgressionChart
              rows={rows}
              groups={visibleGroups.map((g) => ({ key: g.key, label: g.label }))}
              nowMs={res.nowMs}
              tz={zone}
              className={dim}
            />
          )}
```

- [ ] **Step 3: Typecheck and tests**

Run: `npx tsc --noEmit -p .` → expected: no output.
Run: `pnpm test` → expected: 22 test files pass, 161 tests (155 before + 6 new).

If `tsc` rejects the `dot` render function type, type the parameter as `any` with a one-line comment (`// recharts' dot prop type is a union that rejects a typed function`) rather than changing behaviour.

- [ ] **Step 4: Docs**

In `docs/performance-dashboard.md`, inside the **Offer economics** bullet, after the sentence that ends `The NCPA per offer from the Daily view is shown as a reference.`, insert:

```
Under the curve, **LTV:CAC by month since first order** draws one line per cohort month (M0 = first order, Mk = day 30·k, up to M12) with a dot where it reaches 1.0 and a chip per cohort with its break-even month; its own buttons pick the product line, the Country dropdown and the cohort range apply. Cohorts without ad spend or with fewer than 30 customers in the group are listed, not drawn.
```

---

### Task 3: live check (controller, in Chrome)

- [ ] Open `http://localhost:3000/workspace/performance` (tab already signed in), Offer economics.
- [ ] Total, 12 months: lines drawn, break-even line at 1.0, chips present. Pick each group button; switch Country to CA and US; switch range to 6 months and All.
- [ ] Tie-out: for one cohort with group = All groups, the M3 value in the tooltip equals that cohort's 90 d cell in the cohort table (table filter All groups).
- [ ] No console errors (`read_console_messages`, pattern `error|warn`).
- [ ] Screenshot saved and sent to Marcus.
