// shared/performance/coverage.ts
/**
 * Creatives page: which awareness levels the spend is on, and what to test next. Fixed rules, so the
 * reason for every entry is visible. The playbook (levels, structures that fit, order of swaps) is that
 * of Marcus's skills `creative-coverage-audit` and `ad-iterations`.
 *
 * Everything here points at where to test, not at what will work: a pattern across a few ads is a hypothesis.
 * Pure module: no I/O. Spec: docs/superpowers/specs/2026-12-19-ad-record-teardown-iterations-design.md
 */
import { LEVELS, UNCLEAR, stageOf, type FieldId } from "./adRecord.js";
import { DEFAULT_MAX_FREQUENCY, addTotals, rates, zeroTotals, type Totals } from "./creatives.js";
import { fitsProduct, mixTable, tail, valuesIn, type MixRow, type PastCreative, type TaggedCreative, type Taxonomy } from "./creativeTags.js";

// ── Awareness ────────────────────────────────────────────────────────────────

/** levels each structure usually serves; structures not listed fit every level */
const STRUCTURE_LEVELS: Record<string, ReadonlyArray<readonly [number, number]>> = {
  three_reasons_why: [[7, 10]], head_to_head_test: [[7, 10]], comparison: [[7, 10]], side_effects: [[7, 10]], top_benefits: [[7, 10]],
  timeline: [[2, 6]], ranking: [[2, 6]], warning_signs: [[2, 6]], transformation: [[2, 6]], animated_story: [[2, 6]],
  movie_skit: [[1, 6]], one_against_many: [[1, 1]], song_ad: [[1, 3]], reverse_psychology: [[1, 3], [9, 12]], offer_ad: [[11, 12]],
};
export function structureFits(structure: string, level: string): boolean {
  const n = Number(level), r = STRUCTURE_LEVELS[structure];
  return !r || !(n >= 1) || r.some(([a, b]) => n >= a && n <= b);
}

/** The playbook's working order: levels 7–10 first, then 2–6, then 1; 11 and 12 are always on. */
export type LevelPriority = "first" | "second" | "third" | "always";
export function levelPriority(level: string): LevelPriority {
  const n = Number(level);
  return n >= 11 ? "always" : n >= 7 ? "first" : n >= 2 ? "second" : "third";
}

export interface AwarenessRow { level: string; stage: string; priority: LevelPriority; /** null = no spend in this selection */ row: MixRow | null; /** it ran at some time, if not in this selection */ ranBefore: boolean; structures: string[] }

/** The 12 levels, coldest first. */
export function awareness(list: TaggedCreative[], past: PastCreative[]): AwarenessRow[] {
  const ever = new Set(past.map((p) => p.tags.values.level?.[0]));
  const rows = new Map(mixTable(list, "level", { includeUnchecked: true }).map((r) => [r.value, r]));
  return LEVELS.map((level) => ({
    level, stage: stageOf(level), priority: levelPriority(level), row: rows.get(level) ?? null, ranBefore: ever.has(level),
    structures: Object.keys(STRUCTURE_LEVELS).filter((s) => structureFits(s, level)),
  }));
}

// ── Opportunities ────────────────────────────────────────────────────────────

export const OPPORTUNITY_RULES = {
  /** different videos or images (the same file uploaded twice counts once) */
  minVideos: 3,
  minSpend: 2000,
  /** ROAS vs. campaign from which something is worth scaling */
  good: 1.1,
  /** … and from which a value counts as working; one breakthrough is enough too */
  works: 1,
  /** more spend than this is already scaled */
  maxShare: 0.1,
  /** one video with more of the spend than this: the pattern is that one ad */
  maxOneVideo: 0.7,
  entries: 10,
  perProven: 2,
} as const;

/** the playbook's seven fields */
const PLAYBOOK: readonly FieldId[] = ["angle", "subAngle", "profile", "level", "structure", "format", "creator"];
const real = (v: string): boolean => tail(v) === 0 && v !== "none";
const valueOf = (t: TaggedCreative, id: FieldId): string | null => { const v = valuesIn(t, id)[0]; return real(v) ? v : null; };

interface Group { list: TaggedCreative[]; totals: Totals; videos: number; oneVideo: number; breakthroughs: number }
function group(list: TaggedCreative[]): Group {
  const totals = zeroTotals(), by = new Map<string, number>();
  for (const t of list) { addTotals(totals, t.c.totals); by.set(t.video, (by.get(t.video) ?? 0) + t.c.totals.spend); }
  return { list, totals, videos: by.size, oneVideo: totals.spend > 0 ? Math.max(0, ...Array.from(by.values())) / totals.spend : 0, breakthroughs: list.filter((t) => t.c.outcome === "breakthrough").length };
}
/** An ad that only sells the discount says nothing about the creative: it is no pattern to scale and no model for another ad. */
export const isOffer = (t: TaggedCreative): boolean => valuesIn(t, "structure")[0] === "offer_ad";
const extraOf = (t: Totals): number => t.value - t.expected;
const enough = (g: Group): boolean =>
  g.videos >= OPPORTUNITY_RULES.minVideos && g.totals.spend >= OPPORTUNITY_RULES.minSpend && g.oneVideo <= OPPORTUNITY_RULES.maxOneVideo;
const beats = (g: Group, vs: number): boolean => (rates(g.totals).vsCampaign ?? 0) >= vs;
/** Shown to the same people again and again: a good ROAS then says little about new customers. Not known = not warm. */
const isWarm = (t: Totals, maxFrequency: number): boolean => { const f = rates(t).frequency; return f != null && f > maxFrequency; };

/** Each product line has its own angles and its own budget, so it is looked at alone. Ads without one are left out when there are product lines. */
function byProduct(list: TaggedCreative[]): Array<[string, TaggedCreative[]]> {
  const m = new Map<string, TaggedCreative[]>();
  for (const t of list) if (t.tags.recorded) { const p = valuesIn(t, "product")[0]; m.set(p, [...(m.get(p) ?? []), t]); }
  const named = Array.from(m.entries()).filter(([p]) => p);
  return named.length ? named : Array.from(m.entries());
}

export interface ScaleEntry {
  product: string;
  /** one value, or a pair */
  values: Array<{ field: FieldId; value: string }>;
  ads: TaggedCreative[]; videos: number; totals: Totals; vsCampaign: number;
  /** of the product line's analysed spend */
  share: number;
  /** purchase value above what the same spend brings on average */
  extra: number;
  /** its ads reach the same people again and again (frequency above the brand's limit) */
  warm: boolean;
}

/** Values and pairs that beat their campaigns but get little spend: those that reach new people first, then by gain over the average. */
export function scaleWhatWorks(list: TaggedCreative[], maxFrequency = DEFAULT_MAX_FREQUENCY): ScaleEntry[] {
  const found: ScaleEntry[] = [];
  for (const [product, ads] of byProduct(list)) {
    const spend = ads.reduce((s, t) => s + t.c.totals.spend, 0);
    const groups = new Map<string, { values: ScaleEntry["values"]; ads: TaggedCreative[] }>();
    const put = (values: ScaleEntry["values"], t: TaggedCreative) => {
      const k = values.map((v) => `${v.field}=${v.value}`).join("&");
      const g = groups.get(k) ?? { values, ads: [] };
      g.ads.push(t); groups.set(k, g);
    };
    for (const t of ads.filter((x) => !isOffer(x))) {
      const has = PLAYBOOK.flatMap((field) => { const value = valueOf(t, field); return value ? [{ field, value }] : []; });
      has.forEach((a, i) => {
        put([a], t);
        for (const b of has.slice(i + 1)) if (!(a.field === "angle" && b.field === "subAngle")) put([a, b], t);
      });
    }
    for (const { values, ads: in_ } of Array.from(groups.values())) {
      const g = group(in_), share = spend > 0 ? g.totals.spend / spend : 0;
      if (enough(g) && beats(g, OPPORTUNITY_RULES.good) && share < OPPORTUNITY_RULES.maxShare)
        found.push({ product, values, ads: g.list, videos: g.videos, totals: g.totals, vsCampaign: rates(g.totals).vsCampaign!, share, extra: extraOf(g.totals), warm: isWarm(g.totals, maxFrequency) });
    }
  }
  found.sort((a, b) => Number(a.warm) - Number(b.warm) || b.extra - a.extra || a.values.length - b.values.length);
  // the same few ads show up under many names: keep the first, drop what is mostly the same spend
  const out: ScaleEntry[] = [];
  for (const e of found) {
    const mine = new Set(e.ads.map((t) => t.c.key));
    const repeats = out.some((o) => {
      const both = o.ads.filter((t) => mine.has(t.c.key)).reduce((s, t) => s + t.c.totals.spend, 0);
      return both >= 0.6 * Math.min(e.totals.spend, o.totals.spend);
    });
    if (!repeats) out.push(e);
    if (out.length === OPPORTUNITY_RULES.entries) break;
  }
  return out;
}

export interface GapEntry {
  product: string;
  /** the ad that shows the rest of the combination works */
  proven: TaggedCreative;
  field: FieldId; from: string | null; to: string;
  /** the value the new one was never combined with; null = the new value was never run at all */
  anchor: { field: FieldId; value: string } | null;
  /** how the new value does elsewhere; null for a level, which only has to be the next one */
  works: { videos: number; spend: number; vsCampaign: number; breakthroughs: number } | null;
  /** other empty warm levels of this product line */
  alsoEmpty: string[];
}

/** order of the playbook's swaps */
const SWAPS: readonly FieldId[] = ["format", "profile", "subAngle", "structure", "angle", "level"];
/** what a new ad may be modelled on; a spend winner above the frequency limit ("warm_spender") is not: it carries spend without reaching new people */
const RANK = { breakthrough: 0, spend_winner: 1, kpi_winner: 2 } as Record<string, number>;

/** Combinations never run (in all of `past`, not only in the selection) that are one field away from a proven ad. Empty warm levels first, then one swap per field in the playbook's order, and again. */
export function closeTheGaps(list: TaggedCreative[], tax: Taxonomy, past: PastCreative[]): GapEntry[] {
  const groups = byProduct(list), everything = groups.flatMap(([, ads]) => ads);
  const isModel = (t: TaggedCreative) => t.c.outcome in RANK && !isOffer(t);
  const samePeople = (t: TaggedCreative) => Number(isWarm(t.c.totals, tax.maxFrequency ?? DEFAULT_MAX_FREQUENCY));
  const order = (a: TaggedCreative, b: TaggedCreative) => RANK[a.c.outcome] - RANK[b.c.outcome] || samePeople(a) - samePeople(b) || extraOf(b.c.totals) - extraOf(a.c.totals);
  const working = (ads: TaggedCreative[], id: FieldId): Array<{ value: string; g: Group }> => {
    const by = new Map<string, TaggedCreative[]>();
    for (const t of ads) { const v = isOffer(t) ? null : valueOf(t, id); if (v) by.set(v, [...(by.get(v) ?? []), t]); }
    return Array.from(by.entries()).map(([value, l]) => ({ value, g: group(l) })).filter(({ g }) => enough(g) && (g.breakthroughs > 0 || beats(g, OPPORTUNITY_RULES.works))).sort((a, b) => b.g.breakthroughs - a.g.breakthroughs || extraOf(b.g.totals) - extraOf(a.g.totals));
  };

  const warm: GapEntry[] = [];
  const swaps = new Map<FieldId, GapEntry[]>(SWAPS.map((f) => [f, []]));
  for (const [product, ads] of groups) {
    const seen = new Set<string>();
    const proven = ads.filter(isModel).sort(order).filter((t) => !seen.has(t.video) && seen.add(t.video));
    if (!proven.length) continue;
    const before = past.filter((p) => p.products.includes(product)).map((p) => p.tags.values);
    const ran = (a: FieldId, av: string, b: FieldId, bv: string) => before.some((v) => v[a]?.includes(av) && v[b]?.includes(bv));
    const levels = new Set(before.map((v) => v.level?.[0]));

    const empty = ["8", "9", "10", "7"].filter((l) => !levels.has(l));
    if (empty.length) {
      const near = (t: TaggedCreative) => Math.abs(Number(valueOf(t, "level") ?? 99) - Number(empty[0]));
      const model = [...proven].sort((a, b) => near(a) - near(b))[0];
      warm.push({ product, proven: model, field: "level", from: valueOf(model, "level"), to: empty[0], anchor: null, works: null, alsoEmpty: empty.slice(1) });
    }

    const good = new Map(SWAPS.filter((f) => f !== "level").map((f) => [f, working(f === "angle" || f === "subAngle" ? ads : everything, f)]));
    for (const t of proven) {
      const angle = valueOf(t, "angle"), level = valueOf(t, "level"), format = valueOf(t, "format"), profile = valueOf(t, "profile");
      const sub = valueOf(t, "subAngle");
      const message = sub ? { field: "subAngle" as FieldId, value: sub } : angle ? { field: "angle" as FieldId, value: angle } : null;
      const made = format ? { field: "format" as FieldId, value: format } : null;
      for (const field of SWAPS) {
        const from = valueOf(t, field);
        if (field === "level") {
          const to = level ? String(Number(level) - 1) : "0";
          if (to !== "0" && angle && !ran("angle", angle, "level", to)) swaps.get(field)!.push({ product, proven: t, field, from, to, anchor: { field: "angle", value: angle }, works: null, alsoEmpty: [] });
          continue;
        }
        const anchor = field === "subAngle" ? made : field === "angle" ? (profile ? { field: "profile" as FieldId, value: profile } : made) : message;
        if (!anchor) continue;
        const to = good.get(field)!.find(({ value }) => {
          if (value === from || ran(anchor.field, anchor.value, field, value)) return false;
          if (field === "structure") return structureFits(value, level ?? UNCLEAR);
          if (field === "subAngle") return fitsProduct(tax.angles.find((a) => a.code === angle)?.subAngles.find((s) => s.code === value) ?? { products: ["-"] }, product);
          return true;
        });
        if (to) swaps.get(field)!.push({ product, proven: t, field, from, to: to.value, anchor, works: { videos: to.g.videos, spend: to.g.totals.spend, vsCampaign: rates(to.g.totals).vsCampaign!, breakthroughs: to.g.breakthroughs }, alsoEmpty: [] });
      }
    }
  }

  const out = [...warm], used = new Map<string, number>(), taken = new Set<string>();
  for (const l of Array.from(swaps.values())) l.sort((a, b) => order(a.proven, b.proven));
  for (let added = true; added && out.length < OPPORTUNITY_RULES.entries;) {
    added = false;
    for (const f of SWAPS) {
      const e = swaps.get(f)!.find((x) => (used.get(x.proven.video) ?? 0) < OPPORTUNITY_RULES.perProven && !taken.has(`${x.product}|${f}|${x.to}|${x.anchor?.value}`));
      if (!e || out.length >= OPPORTUNITY_RULES.entries) continue;
      used.set(e.proven.video, (used.get(e.proven.video) ?? 0) + 1);
      taken.add(`${e.product}|${f}|${e.to}|${e.anchor?.value}`);
      out.push(e); added = true;
    }
  }
  return out;
}
