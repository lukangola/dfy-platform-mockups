# LTV progression by cohort month

Date: 2026-11-27 · Branch: `performance-dashboard` · Status: design approved by Marcus (option A), awaiting spec review

## Goal

In Offer economics, show month by month how each acquisition cohort's LTV:CAC grows and in which month it breaks even. Filters: country (existing dropdown) and product line (new picker on the chart). This answers questions like "do the cohorts we bought this spring pay back faster than last winter's, for Laundry in the US?".

It builds on the offer economics view (`docs/superpowers/specs/2026-11-26-offer-economics-cohort-ltv-design.md`). No server or database change.

## Decisions made

| Topic | Decision |
|---|---|
| Lines | One line per cohort month (the month of the customers' first order) |
| Y axis | LTV:CAC, so break-even is the line at 1.0 for every cohort |
| X axis | Months since first order: M0 (the first order, day 0), M1 = day 30, … M12 = day 360 |
| Layout | Option A: line chart with a break-even row under it (not the cohort triangle) |
| Placement | A new section "LTV:CAC by month since first order" under the existing gross-profit curve |

## Definitions

**Value of cohort c at Mk.** For the chosen group (or all groups merged):
GP of the group's customers up to day 30·k (M0: day 0) ÷ (the group's customers × the cohort's country CAC).
This is the same rule as the cards and the cohort table: every group is priced at the country CAC of its cohort month. Data: `gp["0"]` for M0 and `steps[k−1]` for Mk, both already in the cohorts response.

**Eligibility.** A point Mk exists only when the cohort's month end + 30·k days has passed (the existing `eligible` rule). Lines therefore get shorter for newer cohorts, and the running month has no point at all until it ends.

**Break-even month.** The first k (0…12) whose value is ≥ 1.0. If no eligible point reaches 1.0: "not yet" plus the last month with data (for example "not yet · M5"). With no eligible point at all, the cohort is not drawn.

**Left out, with a note under the chart:**
- cohorts without ad spend that month (no CAC): "no ad spend: 2025-01".
- cohorts where the chosen group has fewer than 30 customers (a jumpy line built on a few people): "under 30 customers: 2025-06, 2025-07".

## Shared math

New pure function in `shared/performance/cohorts.ts`:

```ts
export const PROGRESSION_MIN_CUSTOMERS = 30;
export interface ProgressionLine {
  month: string;            // "2026-03"
  customers: number;        // of the chosen group
  cac: number;              // country CAC of the cohort
  points: (number | null)[]; // 13 values, index k = Mk; null = not old enough
  breakEven: number | null; // first k with value ≥ 1, null = not yet
  horizon: number;          // last k with a value
}
export function cohortProgression(rows: CohortRow[], key: string | null, nowMs: number, tz: string | undefined):
  { lines: ProgressionLine[]; noSpend: string[]; tooSmall: string[] };
```

Lines come sorted by month (oldest first). It reuses `cellOf`, `cohortCac` and `eligible`. Unit tests on a hand-built fixture: values at M0 and Mk, eligibility cut-off, break-even at M0, at a later month and never ("not yet"), the zero-spend and under-30 exclusions, `key = null` merging groups.

## UI (`OfferEconomicsView.tsx`)

- Section header with the product-line picker: **All groups** plus one button per visible group (same buttons as the cohort table, but with their own state).
- Inputs: the cohort range buttons (3 / 6 / 12 months / All) and the Country dropdown, which both already exist. The chart follows them.
- recharts `LineChart`, x = M0…M12, y = LTV:CAC with a dashed reference line at 1.0 labelled "break-even".
- Colour: one hue (cyan) on a sequential ramp, oldest cohort dimmest and newest brightest, so the order reads without a legend for every line. 2 px lines; a filled dot (radius 4, surface ring) on each line's break-even point and a small dot where each line ends, so a cohort with only M0 is still visible. Break-even counts from 1 − 1e-9 (float tolerance), and a value below 1 is never shown as "1.00". The tooltip lists at most 14 cohorts plus "+k more".
- Hover: the hovered line is drawn bright and thicker and the others fade. The tooltip shows the month (Mk) and every cohort's value at that month, sorted by value, with the hovered cohort first.
- Break-even row under the chart, one chip per cohort: `2026-01 → M2`, `2026-06 → not yet · M4`. Hovering a chip highlights its line.
- Notes for left-out cohorts as defined above.
- Hidden when margins are not set (same rule as the curve). With no line to draw: "No cohort in this range is old enough yet."

## Average view (added 2026-11-27, approved by Marcus)

A switch on the chart, **Lines: Cohort months | Product lines | Countries**:
- *Cohort months*: the per-cohort lines above.
- *Product lines*: one averaged line per visible group (card colours); the Country dropdown filters.
- *Countries*: one averaged line per country (Other only with ≥ 3% of customers); the product-line buttons filter. The chart loads each country's cohorts (`GET /cohorts?region=<key>`, cached per country on the server).

Average at Mk = Σ GP up to day 30·k ÷ Σ (customers × the cohort's country CAC) over the cohorts in the range with ad spend that are at least 30·k days past their month end (`averageProgression` in `shared/performance/cohorts.ts`). That is the cards' weighting, so the break-even month equals the cards' payback step from M1 on. No minimum cohort size (small cohorts weigh little). The tooltip shows how many cohorts feed each point, and the note explains that later months use only older cohorts.

## Error handling

Nothing new on the server. A cohort without a CAC or with too few customers is listed in the note, never drawn with a made-up value.

## Testing and checks

- `pnpm vitest run --root . shared/performance/cohorts.test.ts` with the new cases; full `pnpm test` and `npx tsc --noEmit -p .`.
- In Chrome on live Guests on Earth data: Total and Canada and US, All groups and each group, ranges 6 and 12 months and All. Check the break-even chip of one cohort against its row in the cohort table (the M3 value must equal the table's 90 d cell for that cohort, because day 90 = step 3).
- Screenshot sent to Marcus.

## Out of scope

- The cohort triangle (heatmap).
- Months beyond M12 (the server sends 12 steps; extending needs a server change).
- A GP-in-currency version of this chart: the existing curve covers it.
