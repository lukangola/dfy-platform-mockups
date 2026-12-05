// shared/performance/cohorts.ts
/**
 * Offer economics — pure cohort math shared by server and client.
 *
 * The server (server/lib/performance/cohorts.ts) returns, per cohort month and front-end group,
 * raw sums: customers, gross profit up to day N, gross profit at every 30-day step, net sales.
 * Everything that depends on "now" or on a UI choice happens here:
 *   - eligibility: a cohort counts toward day N only once its month end + N days has passed
 *   - weighting: LTV:CAC = Σ GP ÷ Σ (customers × that cohort's country CAC); zero-spend cohorts are
 *     left out of the ratio (no CAC) but stay in GP per customer
 *   - payback: first 30-day step where GP per customer ≥ CAC over the cohorts eligible for it
 * Time zone: pass a validated shop time zone (validTimeZone(res.timezone)); undefined means the browser's zone.
 * Spec: docs/superpowers/specs/2026-11-26-offer-economics-cohort-ltv-design.md
 */
import { ymdOf, ymdStart } from "./engine.js";

export const MILESTONES = [0, 30, 60, 90, 180, 365] as const;
export type Milestone = (typeof MILESTONES)[number];
export const STEP_DAYS = 30;
export const STEPS = 12;
/** Group key for customers whose first order holds two or more product lines. */
export const MULTI_GROUP = "MULTI";
const DAY_MS = 86_400_000;

export interface CohortGroupCell {
  customers: number;
  /** Σ gross profit of the group's customers up to day N after their first order (keys "0", "30", …) */
  gp: Record<string, number>;
  /** Σ gross profit up to day 30·k, k = 1…12 */
  steps: number[];
  netSales: number;
  /** net sales whose cost of goods came from a fallback margin */
  estimatedNetSales: number;
}
export interface CohortRow {
  /** "YYYY-MM" in the shop's time zone */
  month: string;
  /** ad spend in the selected country (or all) during that month */
  spend: number;
  /** all cohort members of that month in the selection (all groups) */
  customers: number;
  byGroup: Record<string, CohortGroupCell>;
}
export interface CohortResponse {
  currency: string;
  timezone: string;
  nowMs: number;
  history: { from: string | null; fullHistory: boolean };
  marginsSet: boolean;
  excludedNoCustomer: number;
  groups: Array<{ key: string; label: string }>;
  cohorts: CohortRow[];
}

/** Start of the month after "YYYY-MM", in `tz`. */
const endCache = new Map<string, number>();
export function cohortEndMs(month: string, tz: string | undefined): number {
  const ck = `${month}|${tz ?? ""}`;
  const hit = endCache.get(ck);
  if (hit !== undefined) return hit;
  const [y, m] = month.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const v = ymdStart(`${ny}-${String(nm).padStart(2, "0")}-01`, tz) ?? Date.UTC(ny, nm - 1, 1);
  endCache.set(ck, v);
  return v;
}

/** `tz`: a validated shop time zone; undefined means the browser's zone. */
export function eligible(month: string, days: number, nowMs: number, tz: string | undefined): boolean {
  return cohortEndMs(month, tz) + days * DAY_MS <= nowMs;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** The last `months` calendar months up to and including the current one; all rows when null. Sorted by month. */
export function selectCohorts<T extends { month: string }>(rows: T[], months: number | null, nowMs: number, tz: string | undefined): T[] {
  const sorted = [...rows].sort((a, b) => a.month.localeCompare(b.month));
  if (months == null || months < 1) return sorted; // nothing sensible below one month: treat like "all"
  const cur = ymdOf(nowMs, tz).slice(0, 7); // current month in the shop zone; later months are not cohorts yet
  const from = addMonths(cur, -(months - 1));
  return sorted.filter((r) => r.month >= from && r.month <= cur);
}

/** Country CAC of a cohort; null when there was no spend or no customer. */
export function cohortCac(row: CohortRow): number | null {
  return row.spend > 0 && row.customers > 0 ? row.spend / row.customers : null;
}

/** The group's cell, or all groups merged when key is null; undefined when the group has no customers that month. */
function cellOf(row: CohortRow, key: string | null): CohortGroupCell | undefined {
  if (key != null) return row.byGroup[key];
  const cells = Object.values(row.byGroup);
  if (!cells.length) return undefined;
  const gp: Record<string, number> = {};
  for (const m of MILESTONES) gp[String(m)] = cells.reduce((s, c) => s + (c.gp[String(m)] ?? 0), 0);
  return {
    customers: cells.reduce((s, c) => s + c.customers, 0),
    gp,
    steps: Array.from({ length: STEPS }, (_, i) => cells.reduce((s, c) => s + (c.steps[i] ?? 0), 0)),
    netSales: cells.reduce((s, c) => s + c.netSales, 0),
    estimatedNetSales: cells.reduce((s, c) => s + c.estimatedNetSales, 0),
  };
}

export interface GroupSummary {
  key: string | null;
  customers: number;
  /** LTV:CAC at the chosen milestone over eligible cohorts with spend; null when none */
  ltvCac: number | null;
  /** GP per customer at each milestone over eligible cohorts; null when none */
  gpPerCustomer: Record<string, number | null>;
  /** first 30-day step (1…12) where GP per customer reaches CAC; null = not within the data */
  payback: number | null;
  estimatedShare: number | null;
  /** last step (1…12) with at least one eligible cohort that has a CAC; null when none. Tells "never reached" from "data ends" */
  paybackHorizon: number | null;
  /** eligible cohort months (zero-spend months count toward GP per customer only) */
  months: string[];
}

export function groupSummary(rows: CohortRow[], key: string | null, milestone: Milestone, nowMs: number, tz: string | undefined): GroupSummary {
  let customers = 0, net = 0, est = 0;
  for (const r of rows) { const c = cellOf(r, key); if (c) { customers += c.customers; net += c.netSales; est += c.estimatedNetSales; } }

  const gpPerCustomer: Record<string, number | null> = {};
  for (const m of MILESTONES) {
    let gp = 0, n = 0;
    for (const r of rows) { const c = cellOf(r, key); if (c && eligible(r.month, m, nowMs, tz)) { gp += c.gp[String(m)] ?? 0; n += c.customers; } }
    gpPerCustomer[String(m)] = n > 0 ? gp / n : null;
  }

  let gpN = 0, costN = 0;
  const months: string[] = [];
  for (const r of rows) {
    const c = cellOf(r, key);
    if (!c || !eligible(r.month, milestone, nowMs, tz)) continue;
    months.push(r.month);
    const cac = cohortCac(r);
    if (cac == null) continue;
    gpN += c.gp[String(milestone)] ?? 0; costN += c.customers * cac;
  }

  let payback: number | null = null, paybackHorizon: number | null = null;
  for (let k = 1; k <= STEPS; k++) {
    let gp = 0, n = 0, cost = 0;
    for (const r of rows) {
      const c = cellOf(r, key), cac = cohortCac(r);
      if (!c || cac == null || !eligible(r.month, k * STEP_DAYS, nowMs, tz)) continue;
      gp += c.steps[k - 1] ?? 0; n += c.customers; cost += r.spend * c.customers / r.customers;
    }
    if (n > 0) { paybackHorizon = k; if (payback == null && gp >= cost) payback = k; }
  }

  return { key, customers, ltvCac: costN > 0 ? gpN / costN : null, gpPerCustomer, payback, paybackHorizon, estimatedShare: net > 0 ? est / net : null, months };
}

export interface CurvePoint { day: number; value: number | null }

/** GP per customer at day 0 and every 30 days (eligible cohorts only), plus the blended CAC of the rows. */
export function curve(rows: CohortRow[], key: string | null, nowMs: number, tz: string | undefined): { points: CurvePoint[]; cac: number | null } {
  const at = (day: number, pick: (c: CohortGroupCell) => number): CurvePoint => {
    let gp = 0, n = 0;
    for (const r of rows) { const c = cellOf(r, key); if (c && eligible(r.month, day, nowMs, tz)) { gp += pick(c); n += c.customers; } }
    return { day, value: n > 0 ? gp / n : null };
  };
  const points = [at(0, (c) => c.gp["0"] ?? 0)];
  for (let k = 1; k <= STEPS; k++) points.push(at(k * STEP_DAYS, (c) => c.steps[k - 1] ?? 0));
  let spend = 0, n = 0;
  for (const r of rows) if (cohortCac(r) != null) { spend += r.spend; n += r.customers; }
  return { points, cac: n > 0 ? spend / n : null };
}

export interface TableRow { month: string; customers: number; cac: number | null; ratios: Record<string, number | null> }

/** One cohort month: customers of the group, the country CAC, LTV:CAC per milestone (null = not eligible / no CAC). */
export function tableRow(row: CohortRow, key: string | null, nowMs: number, tz: string | undefined): TableRow {
  const c = cellOf(row, key), cac = cohortCac(row);
  const ratios: Record<string, number | null> = {};
  for (const m of MILESTONES) {
    ratios[String(m)] = c && c.customers > 0 && cac != null && eligible(row.month, m, nowMs, tz) ? (c.gp[String(m)] ?? 0) / (c.customers * cac) : null;
  }
  return { month: row.month, customers: c?.customers ?? 0, cac, ratios };
}

/** A cohort needs this many customers in the chosen group to get a progression line (fewer = a jumpy line). */
export const PROGRESSION_MIN_CUSTOMERS = 30;
/** LTV:CAC counts as paid back from 1 − ε (cost = customers × spend/customers can land a hair above spend). */
export const BREAK_EVEN_EPS = 1e-9;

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
    const be = points.findIndex((v) => v != null && v >= 1 - BREAK_EVEN_EPS);
    lines.push({ month: r.month, customers: c.customers, cac, points, breakEven: be < 0 ? null : be, horizon });
  }
  return { lines, noSpend, tooSmall };
}

export interface AverageProgression {
  /** STEPS + 1 values, index k = Mk; null = no cohort with ad spend is that old yet */
  points: (number | null)[];
  /** how many cohorts feed each point (later months: only the older cohorts) */
  cohorts: number[];
  /** first k whose LTV:CAC is ≥ 1; null = not yet */
  breakEven: number | null;
  /** last k with a value; null = none */
  horizon: number | null;
  /** customers of the group in cohorts that count (finished month, ad spend) */
  customers: number;
}

/**
 * The cohorts averaged into one LTV:CAC line: at Mk, Σ GP up to day 30·k ÷ Σ (customers × the cohort's
 * country CAC) over the cohorts with ad spend that are at least 30·k days past their month end — the same
 * weighting as the cards (its break-even month equals groupSummary's payback step from M1 on). No
 * minimum cohort size: a small cohort only weighs little.
 */
export function averageProgression(rows: CohortRow[], key: string | null, nowMs: number, tz: string | undefined): AverageProgression {
  const points: (number | null)[] = [], cohorts: number[] = [];
  let customers = 0;
  for (let k = 0; k <= STEPS; k++) {
    let gp = 0, cost = 0, n = 0;
    for (const r of rows) {
      const c = cellOf(r, key), cac = cohortCac(r);
      if (!c || c.customers <= 0 || cac == null || !eligible(r.month, k * STEP_DAYS, nowMs, tz)) continue;
      gp += k === 0 ? (c.gp["0"] ?? 0) : (c.steps[k - 1] ?? 0);
      cost += c.customers * cac;
      n++;
      if (k === 0) customers += c.customers;
    }
    points.push(cost > 0 ? gp / cost : null);
    cohorts.push(n);
  }
  let horizon: number | null = null;
  points.forEach((v, k) => { if (v != null) horizon = k; });
  const be = points.findIndex((v) => v != null && v >= 1 - BREAK_EVEN_EPS);
  return { points, cohorts, breakEven: be < 0 ? null : be, horizon, customers };
}
