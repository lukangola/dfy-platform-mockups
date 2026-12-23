// shared/performance/pulse.ts
/**
 * Creatives page, Overview tab: the account in a few seconds. Fixed rules on top of the labels, the ad
 * records and the playbook's gaps; nothing here is written by AI.
 *   byLabel             the four lists (and "too early") with their share of spend
 *   toCut               losers that still run
 *   compare             an ad's numbers against the account average
 *   testBatches, testSummary, hitsByWeek   recent tests by launch batch
 *   suggestedIterations what to brief next, each from one ad
 *   angleTree           product line → angle → sub-angle → ads
 * Pure module: no I/O. Spec: docs/superpowers/specs/2026-12-23-creatives-overview-design.md
 */
import { closeTheGaps, isOffer, type GapEntry } from "./coverage.js";
import {
  DEFAULT_MAX_FREQUENCY, LABEL_GROUPS, addTotals, beatsCampaign, dayDiff, rates, testStatus, zeroTotals,
  type LabelGroup, type Rates, type TestStatus, type Totals,
} from "./creatives.js";
import { mixTable, valuesIn, weekOf, type MixRow, type PastCreative, type TaggedCreative, type Taxonomy } from "./creativeTags.js";

const spendOf = (list: TaggedCreative[]): number => list.reduce((s, t) => s + t.c.totals.spend, 0);
const bySpend = (a: TaggedCreative, b: TaggedCreative): number => b.c.totals.spend - a.c.totals.spend;

// ── Labels ───────────────────────────────────────────────────────────────────

export interface LabelShare { id: LabelGroup; ads: TaggedCreative[]; spend: number; /** of the selection's spend */ share: number }

/** Every creative in its label group, biggest spend first. Always all five groups, in the labels' order. */
export function byLabel(list: TaggedCreative[]): LabelShare[] {
  const all = spendOf(list);
  return LABEL_GROUPS.map((g) => {
    const ads = list.filter((t) => g.outcomes.includes(t.c.outcome)).sort(bySpend);
    const spend = spendOf(ads);
    return { id: g.id, ads, spend, share: all > 0 ? spend / all : 0 };
  });
}

export interface CutList { /** losers with an active ad, biggest spend of the last 7 days first */ active: TaggedCreative[]; /** what they spent in the last 7 days */ spend7: number }
export function toCut(losers: TaggedCreative[]): CutList {
  const active = losers.filter((t) => t.c.active).sort((a, b) => b.c.spend7 - a.c.spend7 || bySpend(a, b));
  return { active, spend7: active.reduce((s, t) => s + t.c.spend7, 0) };
}

// ── One ad against the account ───────────────────────────────────────────────

export type Metric = "hookRate" | "holdRate" | "ctr" | "cvr" | "aov" | "cpa" | "cpm";
/** costs: lower is better */
const COSTS: readonly Metric[] = ["cpa", "cpm"];
const METRICS: readonly Metric[] = ["hookRate", "holdRate", "ctr", "cvr", "aov", "cpa", "cpm"];
/** from here a number stands out, in either direction */
export const STANDS_OUT = 1.15, FALLS_SHORT = 0.85;

export interface Compared { metric: Metric; value: number; base: number; /** above 1 = better than the account (for costs: cheaper) */ ratio: number }

/** Each metric the ad and the account both have, in the funnel's order. */
export function compare(r: Rates, base: Rates): Compared[] {
  return METRICS.flatMap((metric) => {
    const value = r[metric], b = base[metric];
    if (value == null || b == null || !(value > 0) || !(b > 0)) return [];
    return [{ metric, value, base: b, ratio: COSTS.includes(metric) ? b / value : value / b }];
  });
}

// ── Recent tests ─────────────────────────────────────────────────────────────

/** Creatives whose first spend falls in the last `days` days ending at `to`. */
export function testsIn(list: TaggedCreative[], to: string, days: number): TaggedCreative[] {
  return list.filter((t) => t.c.firstDay != null && dayDiff(t.c.firstDay, to) < days);
}

const STATUS_RANK: Record<TestStatus, number> = { Scaling: 0, Promising: 1, Testing: 2, "Not picked up": 3, Stopped: 4 };

export interface TestBatch {
  /** the ad set the creatives launched in */
  adset: string;
  /** first spend of the batch */
  firstDay: string;
  ads: Array<{ t: TaggedCreative; status: TestStatus }>;
  totals: Totals; roas: number | null;
  /** how many beat their own campaign */
  beat: number;
}

/** Tests grouped by launch batch, newest batch first; inside a batch the best status first, then spend. */
export function testBatches(tests: TaggedCreative[], levels: number[]): TestBatch[] {
  const by = new Map<string, TaggedCreative[]>();
  for (const t of tests) by.set(t.c.adset, [...(by.get(t.c.adset) ?? []), t]);
  return Array.from(by.entries()).map(([adset, list]) => {
    const totals = zeroTotals();
    for (const t of list) addTotals(totals, t.c.totals);
    const ads = list.map((t) => ({ t, status: testStatus(t.c, levels) })).sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || bySpend(a.t, b.t));
    return { adset, firstDay: list.map((t) => t.c.firstDay!).sort()[0], ads, totals, roas: rates(totals).roas, beat: list.filter((t) => beatsCampaign(t.c)).length };
  }).sort((a, b) => (a.firstDay < b.firstDay ? 1 : a.firstDay > b.firstDay ? -1 : b.totals.spend - a.totals.spend));
}

export interface TestSummary { launched: number; spend: number; roas: number | null; beat: number; byStatus: Record<TestStatus, number> }
export function testSummary(tests: TaggedCreative[], levels: number[]): TestSummary {
  const totals = zeroTotals();
  const byStatus: Record<TestStatus, number> = { Scaling: 0, Promising: 0, Testing: 0, "Not picked up": 0, Stopped: 0 };
  for (const t of tests) { addTotals(totals, t.c.totals); byStatus[testStatus(t.c, levels)]++; }
  return { launched: tests.length, spend: totals.spend, roas: rates(totals).roas, beat: tests.filter((t) => beatsCampaign(t.c)).length, byStatus };
}

export interface WeekHits { /** Monday of the launch week */ week: string; launched: number; /** passed `level` of spend since launch */ passed: number; beat: number }
/** Hit rate per launch week, for launches on or after `from`, newest week first. */
export function hitsByWeek(list: TaggedCreative[], from: string, level: number): WeekHits[] {
  const by = new Map<string, TaggedCreative[]>();
  for (const t of list) if (t.c.firstDay && t.c.firstDay >= from) { const w = weekOf(t.c.firstDay); by.set(w, [...(by.get(w) ?? []), t]); }
  return Array.from(by.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([week, l]) => ({ week, launched: l.length, passed: l.filter((t) => t.c.lifeSpend >= level).length, beat: l.filter((t) => beatsCampaign(t.c)).length }));
}

// ── Suggested iterations ─────────────────────────────────────────────────────

export const ITERATION_RULES = { entries: 8, hooks: 3 } as const;

export type Suggestion =
  /** one field of a proven ad changed to a value that never ran with it */
  | { kind: "gap"; ad: TaggedCreative; gap: GapEntry }
  /** a spend winner shown to the same people again and again: new first seconds reach new ones */
  | { kind: "hooks"; ad: TaggedCreative; frequency: number };

/**
 * What to brief next, each from one ad: gaps next to breakthroughs first, then new hooks for spend winners
 * above the frequency limit, then gaps next to the other proven ads. Losers get nothing: without a teardown
 * nobody knows what to fix. Pure offer ads are left out.
 */
export function suggestedIterations(list: TaggedCreative[], tax: Taxonomy, past: PastCreative[]): Suggestion[] {
  const gaps = closeTheGaps(list, tax, past).map((gap): Suggestion => ({ kind: "gap", ad: gap.proven, gap }));
  const limit = tax.maxFrequency ?? DEFAULT_MAX_FREQUENCY;
  const hooks = list
    .filter((t) => t.c.outcome === "warm_spender" && t.c.active && !isOffer(t) && t.c.campaign.frequency != null && t.c.campaign.frequency > limit)
    .sort(bySpend).slice(0, ITERATION_RULES.hooks)
    .map((ad): Suggestion => ({ kind: "hooks", ad, frequency: ad.c.campaign.frequency! }));
  const first = gaps.filter((s) => s.ad.c.outcome === "breakthrough"), rest = gaps.filter((s) => s.ad.c.outcome !== "breakthrough");
  return [...first, ...hooks, ...rest].slice(0, ITERATION_RULES.entries);
}

// ── Angles ───────────────────────────────────────────────────────────────────

export interface SubAngleNode { value: string; row: MixRow; ads: TaggedCreative[] }
export interface AngleNode { value: string; row: MixRow; subs: SubAngleNode[] }
export interface ProductAngles { /** product line key; "" when the brand has none */ product: string; spend: number; angles: AngleNode[] }

/** Product line → angle → sub-angle → ads, biggest spend first; shares are of the product line's spend. Product lines in the brand's order. */
export function angleTree(list: TaggedCreative[], products: Array<{ key: string }>): ProductAngles[] {
  const by = new Map<string, TaggedCreative[]>();
  for (const t of list) { const p = valuesIn(t, "product")[0]; by.set(p, [...(by.get(p) ?? []), t]); }
  const order = (p: string) => { const i = products.findIndex((x) => x.key === p); return i < 0 ? products.length : i; };
  return Array.from(by.entries()).sort((a, b) => order(a[0]) - order(b[0]) || spendOf(b[1]) - spendOf(a[1])).map(([product, ads]) => {
    const spend = spendOf(ads);
    const angles = mixTable(ads, "angle", { includeUnchecked: true, of: spend }).map((row) => {
      const inside = ads.filter((t) => valuesIn(t, "angle").includes(row.value));
      const subs = mixTable(inside, "subAngle", { includeUnchecked: true, of: spend })
        .map((sub) => ({ value: sub.value, row: sub, ads: inside.filter((t) => valuesIn(t, "subAngle").includes(sub.value)).sort(bySpend) }));
      return { value: row.value, row, subs };
    });
    return { product, spend, angles };
  });
}
