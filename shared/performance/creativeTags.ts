// shared/performance/creativeTags.ts
/**
 * Creatives page: the brand's lists, the value of every ad-record field per creative, and the tables
 * built from them. A creative is one media file with every ad that shows it.
 *
 * Where a value comes from, highest first:
 *   manual  a person set it in Inana
 *   name    an ad name that follows the naming convention
 *   rule    old free-text names (creator first names, "Copy" / "V2" for iterations)
 *   ai      Claude's record; brand fields through the mapping to the confirmed list
 * A value counts as soon as Claude set it; `checked` says whether a person looked at the creative.
 *
 * Pure module: no I/O. Spec: docs/superpowers/specs/2026-12-19-ad-record-teardown-iterations-design.md
 */
import {
  BRAND_FIELDS, FIELDS, FORMAT_CODE, STRUCTURE_CODE, UNCLEAR, fieldDef, isBrandField, stageOf, valueLabel,
  type AdRecord, type BrandFieldId, type FieldId,
} from "./adRecord.js";
import { addTotals, dayDiff, rates, zeroTotals, type CreativeAd, type CreativeSummary, type CreativesResponse, type Rates, type Totals } from "./creatives.js";

// ── The brand's lists ────────────────────────────────────────────────────────

export interface TaxItem {
  /** short code used in ad names: capitals and digits, 2–12 characters */
  code: string;
  label: string;
  /** one line: what belongs here */
  definition: string;
  /** creative keys that show it (from the proposal), for the person who confirms the list */
  examples?: string[];
  /** angles and sub-angles: the product lines (front-end offers) it is for; missing = every one */
  products?: string[];
}
export interface AngleItem extends TaxItem { subAngles: TaxItem[] }

/** an ad that sells several product lines at once */
export const SEVERAL_PRODUCTS = "both";
/** Is this entry for the product? An ad for several products, or one whose product is unknown, can use every entry. */
export function fitsProduct(item: Pick<TaxItem, "products">, product: string | null | undefined): boolean {
  return !item.products?.length || !product || product === SEVERAL_PRODUCTS || item.products.includes(product);
}
/** The angle list of one product line: its angles, each with only its own sub-angles. */
export function anglesFor(tax: Pick<Taxonomy, "angles">, product: string | null): AngleItem[] {
  return tax.angles.filter((a) => fitsProduct(a, product)).map((a) => ({ ...a, subAngles: a.subAngles.filter((s) => fitsProduct(s, product)) }));
}
export interface CreatorItem extends TaxItem { /** other spellings in names, e.g. JACKIE for JP */ aliases: string[] }

export interface Taxonomy {
  angles: AngleItem[];
  profiles: TaxItem[];
  desires: TaxItem[];
  mechanisms: TaxItem[];
  creators: CreatorItem[];
  /** product line key → the PRODUCT code in ad names (e.g. LAUNDRY → LDR); missing = productCodeOf's default */
  productCodes?: Record<string, string>;
  /** share of campaign spend from which an ad is a winner; missing = DEFAULT_WINNER_SHARE */
  winnerShare?: number;
  /** 7-day frequency up to which such an ad is a breakthrough; missing = DEFAULT_MAX_FREQUENCY */
  maxFrequency?: number;
}

/** version of the stored list; older shapes (angles + ICPs + formats + styles, never confirmed) are ignored */
export const LIST_VERSION = 2;
export type TaxonomyStatus = "none" | "proposed" | "confirmed";
export interface TaxonomyState {
  status: TaxonomyStatus;
  taxonomy: Taxonomy;
  proposedAt: string | null;
  confirmedAt: string | null;
  /** a newer proposal for a confirmed list; the confirmed list stays in use until a person merges it */
  pending?: Taxonomy | null;
}

export const EMPTY_TAXONOMY: Taxonomy = { angles: [], profiles: [], desires: [], mechanisms: [], creators: [] };
const PLAIN_LISTS = ["profiles", "desires", "mechanisms"] as const;

/**
 * The confirmed list plus whatever a newer proposal adds (codes the list does not have yet, and
 * sub-angles under existing angles). Nothing is removed or renamed; the person edits the result.
 */
export function mergeTaxonomy(base: Taxonomy, extra: Taxonomy): Taxonomy {
  const add = <T extends { code: string }>(a: T[], b: T[]): T[] => [...a, ...b.filter((x) => !a.some((y) => y.code === x.code))];
  const angles = base.angles.map((a) => {
    const other = extra.angles.find((x) => x.code === a.code);
    return other ? { ...a, subAngles: add(a.subAngles, other.subAngles) } : a;
  });
  return {
    ...base, angles: add(angles, extra.angles), profiles: add(base.profiles, extra.profiles), desires: add(base.desires, extra.desires),
    mechanisms: add(base.mechanisms, extra.mechanisms), creators: add(base.creators, extra.creators),
  };
}

const CODE_RE = /^[A-Z][A-Z0-9]{1,11}$/;

/** Capitals and digits only, cut to 12, so a code fits the naming convention. */
export function toCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12);
}

/**
 * Clean lists from the browser or from Claude: codes forced into shape, empty and duplicate codes
 * dropped (first wins), labels trimmed. Never throws.
 */
export function normalizeTaxonomy(raw: unknown): Taxonomy {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const items = (v: unknown, extra?: (src: Record<string, unknown>) => Record<string, unknown>, seen = new Set<string>()): TaxItem[] => {
    const out: TaxItem[] = [];
    for (const it of Array.isArray(v) ? v : []) {
      if (!it || typeof it !== "object") continue;
      const src = it as Record<string, unknown>;
      const code = toCode(String(src.code || src.label || ""));
      if (!CODE_RE.test(code) || seen.has(code)) continue;
      seen.add(code);
      const examples = Array.isArray(src.examples) ? src.examples.map(String).slice(0, 5) : undefined;
      out.push({
        code, label: String(src.label ?? code).trim().slice(0, 60) || code, definition: String(src.definition ?? "").trim().slice(0, 240),
        ...(examples?.length ? { examples } : {}), ...(extra ? extra(src) : {}),
      });
    }
    return out;
  };
  const pc: Record<string, string> = {};
  if (o.productCodes && typeof o.productCodes === "object") {
    for (const [k, v] of Object.entries(o.productCodes as Record<string, unknown>)) { const c = toCode(String(v ?? "")); if (k && c.length >= 2) pc[k] = c; }
  }
  // a sub-angle code is unique across all angles: a creative stores only the sub-angle's code
  const subs = new Set<string>();
  const forProducts = (src: Record<string, unknown>) => { const p = Array.from(new Set((Array.isArray(src.products) ? src.products : []).map(String).filter(Boolean))); return p.length ? { products: p } : {}; };
  const ws = Number(o.winnerShare), mf = Number(o.maxFrequency);
  return {
    ...(Object.keys(pc).length ? { productCodes: pc } : {}), ...(ws >= 0.05 && ws <= 0.9 ? { winnerShare: ws } : {}), ...(mf >= 1 && mf <= 10 ? { maxFrequency: mf } : {}),
    angles: items(o.angles, (src) => ({ ...forProducts(src), subAngles: items(src.subAngles, forProducts, subs) })) as AngleItem[],
    profiles: items(o.profiles), desires: items(o.desires), mechanisms: items(o.mechanisms),
    creators: items(o.creators, (src) => ({
      aliases: Array.from(new Set((Array.isArray(src.aliases) ? src.aliases : []).map((a) => toCode(String(a))).filter((a) => a.length >= 2))),
    })) as CreatorItem[],
  };
}

/** The stored jsonb → state. A missing or old-shape list is "none"; only its product codes are kept. */
export function readTaxonomyState(raw: unknown): TaxonomyState {
  const r = (raw && typeof raw === "object" ? raw : null) as (Partial<TaxonomyState> & { version?: number }) | null;
  const codes = r ? normalizeTaxonomy(r.taxonomy).productCodes : undefined;
  if (!r || r.version !== LIST_VERSION) return { status: "none", taxonomy: { ...EMPTY_TAXONOMY, ...(codes ? { productCodes: codes } : {}) }, proposedAt: null, confirmedAt: null, pending: null };
  return {
    status: r.status === "proposed" || r.status === "confirmed" ? r.status : "none",
    taxonomy: normalizeTaxonomy(r.taxonomy), proposedAt: r.proposedAt ?? null, confirmedAt: r.confirmedAt ?? null,
    pending: r.pending ? normalizeTaxonomy(r.pending) : null,
  };
}

/** The list behind a brand field. */
export function listOf(tax: Taxonomy, id: BrandFieldId): TaxItem[] {
  switch (id) {
    case "angle": return tax.angles;
    case "subAngle": return tax.angles.flatMap((a) => a.subAngles);
    case "profile": return tax.profiles;
    case "desire": return tax.desires;
    case "mechanism": return tax.mechanisms;
    case "creator": return tax.creators;
  }
}

/** PRODUCT code for ad names: the list's mapping, else the product line key's first word (max 4), BOTH for no product line. */
export function productCodeOf(tax: Taxonomy, productLine: string): string {
  if (!productLine) return "BOTH";
  return tax.productCodes?.[productLine] ?? toCode(productLine).slice(0, 4);
}

// ── What is stored per creative ──────────────────────────────────────────────

/** What Claude had to work with: the video, the still image, or only the copy and one frame. */
export type Basis = "video" | "image" | "copy";
export type TagSource = "manual" | "name" | "rule" | "ai";
/** field values a person set; a value is one string or, for list fields, several */
export type ManualValues = Partial<Record<FieldId, string[]>> & { parent?: string; /** product line key, or SEVERAL_PRODUCTS */ product?: string };
/** brand fields as codes, plus the product line the ad sells (its content decides, not its campaign) */
export type MappedValues = Partial<Record<BrandFieldId | "product", string>>;

export interface StoredCreativeTags {
  creativeKey: string;
  /** C0001, … assigned once per creative, in order of first spend */
  code: string | null;
  hookLine: string | null;
  /** only the values: evidence, texts and transcript come with CreativeDetail */
  record: Pick<AdRecord, "values"> | null;
  recordAt: string | null;
  basis: Basis | null;
  /** brand fields as codes of the confirmed list; "new:…" = nothing in the list fits */
  mapped: MappedValues | null;
  manual: ManualValues;
  checkedAt: string | null;
  /** why the creative has no record, or was read without its video */
  mediaNote: string | null;
}

/** One creative in full, loaded when a person opens it. */
export interface CreativeDetail {
  creativeKey: string; code: string | null; basis: Basis | null; recordAt: string | null; mediaNote: string | null;
  record: AdRecord | null;
  /** "[0:03] text" lines */
  transcript: string | null;
  adCopy: string | null;
  /** landing page the record was judged against */
  page: string | null;
  mapped: MappedValues | null;
}

export interface ResolvedTags {
  values: Partial<Record<FieldId, string[]>>;
  source: Partial<Record<FieldId, TagSource>>;
  /** the creative this one iterates on (its ID), when known */
  parent: string | null;
  recorded: boolean;
  checked: boolean;
  basis: Basis | null;
}

// ── Naming convention ────────────────────────────────────────────────────────

/**
 * {ID}_{PRODUCT}_{ANGLE}-{SUBANGLE}_{PROFILE}_L{LEVEL}_{STRUCTURE}_{FORMAT}_{CREATOR}_{STRATEGIST}-{EDITOR}_{HOOK}_{ORIGIN}
 * e.g. C0512_LDR_SCENT-CANDLE_DESIGNHOST_L8_COMPARISON_CREATOR_BRYN_MZ-AK_H1_NEW or …_ITR-C0397. "X" = unknown.
 */
export interface ParsedName {
  id: string; product: string; angle: string; subAngle: string; profile: string; level: string; structure: string; format: string;
  creator: string; strategist: string; editor: string; hook: string; parent: string | null; isNew: boolean;
}

const NAME_RE = /^(C\d{4})_([A-Z0-9]+)_([A-Z0-9]+)(?:-([A-Z0-9]+))?_([A-Z0-9]+)_L(\d{1,2}|X)_([A-Z0-9]+)_([A-Z0-9]+)_([A-Z0-9]+)_([A-Z0-9]+)-([A-Z0-9]+)_(H\d+(?:-[A-Z0-9]+)*)_(NEW|ITR-(C\d{4}))$/;

/** Parse an ad name that follows the convention; null when it does not. Case and stray spaces are forgiven. */
export function parseAdName(name: string): ParsedName | null {
  const m = name.trim().toUpperCase().replace(/\s+/g, "").match(NAME_RE);
  if (!m) return null;
  return {
    id: m[1], product: m[2], angle: m[3], subAngle: m[4] ?? "X", profile: m[5], level: m[6], structure: m[7], format: m[8], creator: m[9],
    strategist: m[10], editor: m[11], hook: m[12], isNew: m[13] === "NEW", parent: m[14] ?? null,
  };
}

const keyOfCode = (map: Record<string, string>, code: string): string | undefined => Object.keys(map).find((k) => map[k] === code);

/** Build the convention name. Missing, unclear and new: values become "X"; the hook defaults to H1. */
export function buildAdName(p: { id: string; product: string; tags: Pick<ResolvedTags, "values" | "parent">; strategist?: string; editor?: string; hook?: string }): string {
  const v = (id: FieldId): string => { const x = p.tags.values[id]?.[0]; return !x || x === UNCLEAR || x === "none" || x.startsWith("new:") ? "" : x; };
  const c = (s: string | undefined) => toCode(s ?? "") || "X";
  const sub = v("subAngle");
  return [
    p.id, c(p.product), sub ? `${c(v("angle"))}-${c(sub)}` : c(v("angle")), c(v("profile")), `L${v("level") || "X"}`,
    (STRUCTURE_CODE as Record<string, string>)[v("structure")] ?? "X", (FORMAT_CODE as Record<string, string>)[v("format")] ?? "X",
    c(v("creator")), `${c(p.strategist)}-${c(p.editor)}`, p.hook ?? "H1", p.tags.parent ? `ITR-${p.tags.parent}` : "NEW",
  ].join("_");
}

/** Hook variant from today's free-text name ("Hook 2", "H3", "HOOK 2-2"), else H1. */
export function hookFromName(name: string): string {
  // "_Hook_3": an underscore is a word character, so no \b; the H must not follow a letter (CHLOE)
  const m = name.toUpperCase().match(/(?:^|[^A-Z])H(?:OOK)?[\s_-]*(\d+)/);
  return m ? `H${m[1]}` : "H1";
}

// ── Resolving the values of one creative ─────────────────────────────────────

const words = (...parts: string[]): string => ` ${parts.join(" ").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()} `;

/** Creator code from old names: a creator's code or alias as a whole word. */
function ruleCreator(ad: CreativeAd, tax: Taxonomy): string | undefined {
  const text = words(ad.adsetName, ad.adName);
  for (const c of tax.creators) if ([c.code, ...c.aliases].some((w) => text.includes(` ${w} `))) return c.code;
  return undefined;
}

/** Old names that say "Copy", "Variation", "V2": an iteration of something. */
const ruleIteration = (ad: CreativeAd): boolean => /\bCOPY\b|\bVARIATION\b|\bV[2-9]\b|\bITERATION\b/i.test(`${ad.adsetName} ${ad.adName}`);

/** brand fields where "none" is an answer, and what it means */
const NONE_LABEL: Partial<Record<FieldId, string>> = { profile: "Nobody specific", mechanism: "No mechanism", creator: "Nobody on screen" };
export const NONE_FIELDS: readonly FieldId[] = Object.keys(NONE_LABEL) as FieldId[];

/** Is this a value the field may hold (a code of the list, or the vocabulary)? */
export function isKnownValue(tax: Taxonomy, id: FieldId, v: string): boolean {
  if (isBrandField(id)) return listOf(tax, id).some((x) => x.code === v) || (v === "none" && NONE_FIELDS.includes(id));
  const def = fieldDef(id);
  return def.values.includes(v) || (def.open === true && v.startsWith("new:"));
}

/**
 * Effective values of one creative. `ads` are its ads, biggest spend first. A brand value only
 * counts while its code is in the list; a recorded creative without a usable value is "unclear".
 */
export function resolveTags(ads: CreativeAd[], stored: StoredCreativeTags | undefined, tax: Taxonomy): ResolvedTags {
  const values: ResolvedTags["values"] = {};
  const source: ResolvedTags["source"] = {};
  const offer = (id: FieldId, v: Array<string | undefined> | undefined, src: TagSource) => {
    if (values[id]) return;
    // "unclear" from a person is an answer: it must not fall back to Claude's value
    const ok = (v ?? []).filter((x): x is string => !!x && x !== "X" && (isKnownValue(tax, id, x) || (src === "manual" && x === UNCLEAR)));
    if (ok.length) { values[id] = ok; source[id] = src; }
  };
  const record = stored?.record ?? null;
  const manual = stored?.manual ?? {};
  const named = ads.map((a) => parseAdName(a.adName)).find((p): p is ParsedName => p != null) ?? null;
  const fromName: Partial<Record<FieldId, string | undefined>> = named ? {
    angle: named.angle, subAngle: named.subAngle, profile: named.profile, level: named.level, creator: named.creator,
    structure: keyOfCode(STRUCTURE_CODE, named.structure), format: keyOfCode(FORMAT_CODE, named.format), origin: named.parent ? "iteration" : undefined,
  } : {};
  for (const def of FIELDS) {
    const id = def.id;
    if (id === "stage") continue;
    offer(id, manual[id], "manual");
    offer(id, [fromName[id]], "name");
    if (id === "creator") for (const a of ads) offer(id, [ruleCreator(a, tax)], "rule");
    if (id === "origin" && ads.some(ruleIteration)) offer(id, ["iteration"], "rule");
    offer(id, isBrandField(id) ? [stored?.mapped?.[id]] : record?.values[id], "ai");
  }
  // a sub-angle must belong to the chosen angle
  if (values.subAngle && values.angle && !tax.angles.find((a) => a.code === values.angle![0])?.subAngles.some((s) => s.code === values.subAngle![0])) {
    delete values.subAngle; delete source.subAngle;
  }
  if (values.level) { values.stage = [stageOf(values.level[0])]; source.stage = source.level; }
  if (record) {
    for (const def of FIELDS) {
      if (values[def.id] || def.id === "length" || def.id === "origin") continue;
      // a brand field without a confirmed list is not unclear, only not mapped yet
      if (isBrandField(def.id) && !stored?.mapped) continue;
      values[def.id] = [UNCLEAR]; source[def.id] = "ai";
    }
  }
  return { values, source, parent: manual.parent ?? named?.parent ?? null, recorded: record != null, checked: stored?.checkedAt != null, basis: stored?.basis ?? null };
}

/**
 * A re-sort after a list change, for a creative a person accepted: its values stay while their codes
 * are still in the lists. Only fields that had no usable value take the new one.
 */
export function keepAccepted(old: MappedValues | null, fresh: MappedValues, tax: Taxonomy): MappedValues {
  const out: MappedValues = { ...fresh };
  if (!old) return out;
  if (old.product) out.product = old.product;
  for (const id of BRAND_FIELDS) if (old[id] && isKnownValue(tax, id, old[id]!)) out[id] = old[id];
  // a sub-angle only means something under its own angle
  if (out.subAngle && !tax.angles.find((a) => a.code === out.angle)?.subAngles.some((s) => s.code === out.subAngle)) out.subAngle = fresh.subAngle?.startsWith("new:") ? fresh.subAngle : UNCLEAR;
  return out;
}

/**
 * The ads with their product line completed: campaigns that name no product (promo, retargeting) take
 * the product the ad itself sells, as a person or Claude set it. Ads for several products stay without one.
 */
export function withProducts(ads: CreativeAd[], stored: Record<string, StoredCreativeTags>, products: Array<{ key: string }>): CreativeAd[] {
  return ads.map((a) => {
    const st = stored[a.creativeKey];
    const own = st?.manual.product ?? (a.productLine ? undefined : st?.mapped?.product);
    return own && own !== a.productLine && products.some((p) => p.key === own) ? { ...a, productLine: own } : a;
  });
}

// ── Tagged creatives and the tables built from them ──────────────────────────

export interface TaggedCreative {
  c: CreativeSummary; tags: ResolvedTags; code: string | null; hookLine: string | null;
  /** the same for every upload of one video: the ID of the first */
  video: string;
}

export function tagCreatives(creatives: CreativeSummary[], stored: Record<string, StoredCreativeTags>, tax: Taxonomy): TaggedCreative[] {
  return creatives.map((c) => {
    const st = stored[c.key];
    return { c, tags: resolveTags(c.ads, st, tax), code: st?.code ?? null, hookLine: st?.hookLine ?? null, video: st?.mediaNote?.match(/^Same video as (C\d{4})/)?.[1] ?? st?.code ?? c.key };
  });
}

/** A creative that ran at any time up to the end of the range: its values, and every product line it was used for. */
export interface PastCreative { tags: ResolvedTags; products: string[] }
/** Everything recorded that ever spent, whatever the date range: the base for "never run". */
export function pastCreatives(res: Pick<CreativesResponse, "ads" | "rows">, stored: Record<string, StoredCreativeTags>, tax: Taxonomy): PastCreative[] {
  const spent = new Set(res.rows.filter((r) => r.lifeSpend > 0).map((r) => r.adId));
  const by = new Map<string, CreativeAd[]>();
  for (const a of res.ads) if (spent.has(a.adId) && stored[a.creativeKey]?.record) by.set(a.creativeKey, [...(by.get(a.creativeKey) ?? []), a]);
  return Array.from(by.entries()).map(([key, ads]) => ({ tags: resolveTags(ads, stored[key], tax), products: Array.from(new Set(ads.map((a) => a.productLine))) }));
}

/** no value at all: the creative has no record yet (or no mapping) */
export const UNTAGGED = "__untagged";
/** tables show every "new:…" value in one row: each is rare, and a person adds it to a list or maps it first */
export const OTHER_NEW = "__new";
export type MixDim = FieldId | "product";

/** Display label of a value. */
export function labelOf(tax: Taxonomy, dim: MixDim, v: string, products: Array<{ key: string; label: string }> = []): string {
  if (v === UNTAGGED) return "Not analysed";
  if (v === OTHER_NEW) return "Other (not in the vocabulary)";
  if (dim === "product") return products.find((p) => p.key === v)?.label ?? (v || "Other");
  if (isBrandField(dim)) return v === UNCLEAR ? "Unclear" : v === "none" ? NONE_LABEL[dim] ?? "None" : listOf(tax, dim).find((x) => x.code === v)?.label ?? v;
  return valueLabel(dim, v);
}
export function dimLabel(dim: MixDim): string { return dim === "product" ? "Product line" : fieldDef(dim).label; }

/** Every value a dimension can show, in fixed order (brand list order, or the vocabulary's). */
export function orderOf(tax: Taxonomy, dim: MixDim, products: Array<{ key: string }> = []): string[] {
  if (dim === "product") return products.map((p) => p.key);
  return isBrandField(dim) ? listOf(tax, dim).map((x) => x.code) : [...fieldDef(dim).values];
}

/** Values of a creative in a dimension (several for list fields); product line = the line of its biggest ad. */
export function valuesIn(t: TaggedCreative, dim: MixDim): string[] {
  if (dim === "product") return [t.c.ads[0]?.productLine || ""];
  return t.tags.values[dim]?.map((v) => (v.startsWith("new:") ? OTHER_NEW : v)) ?? [UNTAGGED];
}

/** The value came from Claude and nobody looked at the creative. */
const isUnchecked = (t: TaggedCreative, dim: MixDim): boolean => dim !== "product" && t.tags.source[dim] === "ai" && !t.tags.checked;
/** valuesIn, with unchecked values counted as not analysed when the table leaves them out. */
export function shownValues(t: TaggedCreative, dim: MixDim, includeUnchecked: boolean): string[] {
  return !includeUnchecked && isUnchecked(t, dim) ? [UNTAGGED] : valuesIn(t, dim);
}

export interface MixRow {
  breakthroughs: number;
  value: string; creatives: number; ads: number; totals: Totals; rates: Rates;
  /** of all spend; adds up to more than 100% for list fields */
  share: number;
  /** share of this row's spend whose value came from Claude and nobody checked */
  uncheckedShare: number;
}

/** sort key: real values first, then other, unclear, not analysed */
export const tail = (v: string): number => (v === UNTAGGED ? 3 : v === UNCLEAR ? 2 : v === OTHER_NEW ? 1 : 0);

/** One row per value, biggest spend first; "Unclear" and "Not analysed" last. `of` = the spend shares refer to (default: the list's own). */
export function mixTable(list: TaggedCreative[], dim: MixDim, opts: { includeUnchecked: boolean; of?: number }): MixRow[] {
  const by = new Map<string, { creatives: number; ads: number; totals: Totals; unchecked: number; breakthroughs: number }>();
  const spend = opts.of ?? list.reduce((s, t) => s + t.c.totals.spend, 0);
  for (const t of list) {
    const unchecked = isUnchecked(t, dim);
    for (const value of shownValues(t, dim, opts.includeUnchecked)) {
      const g = by.get(value) ?? { creatives: 0, ads: 0, totals: zeroTotals(), unchecked: 0, breakthroughs: 0 };
      if (t.c.outcome === "breakthrough") g.breakthroughs++;
      g.creatives++; g.ads += t.c.ads.length; addTotals(g.totals, t.c.totals);
      if (unchecked && opts.includeUnchecked) g.unchecked += t.c.totals.spend;
      by.set(value, g);
    }
  }
  return Array.from(by.entries())
    .map(([value, g]) => ({
      value, breakthroughs: g.breakthroughs, creatives: g.creatives, ads: g.ads, totals: g.totals, rates: rates(g.totals),
      share: spend > 0 ? g.totals.spend / spend : 0, uncheckedShare: g.totals.spend > 0 ? g.unchecked / g.totals.spend : 0,
    }))
    .sort((a, b) => tail(a.value) - tail(b.value) || b.totals.spend - a.totals.spend);
}

/** The biggest real value when it holds more than `limit` of spend (the concentration risk). */
export function concentration(rows: MixRow[], limit = 0.5): MixRow | null {
  const top = rows.find((r) => tail(r.value) === 0 && r.value !== "none");
  return top && top.share > limit ? top : null;
}

// ── Launch mix ───────────────────────────────────────────────────────────────

/** Monday (YYYY-MM-DD) of the week a day falls in. */
export function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - dow * 86_400_000).toISOString().slice(0, 10);
}

export const LAUNCH_DIMS = ["angle", "structure", "profile", "format"] as const;
export interface LaunchMix { week: string; launched: number; slices: Record<(typeof LAUNCH_DIMS)[number], Array<{ value: string; count: number }>> }

/** What was bet on in a week: creatives whose first spend falls in it, counted (not weighted by spend). */
export function launchMix(list: TaggedCreative[], week: string): LaunchMix {
  const inWeek = list.filter((t) => t.c.firstDay && weekOf(t.c.firstDay) === week);
  const count = (dim: FieldId) => {
    const m = new Map<string, number>();
    for (const t of inWeek) { const v = valuesIn(t, dim)[0]; m.set(v, (m.get(v) ?? 0) + 1); }
    return Array.from(m.entries()).map(([value, n]) => ({ value, count: n })).sort((a, b) => tail(a.value) - tail(b.value) || b.count - a.count);
  };
  return { week, launched: inWeek.length, slices: { angle: count("angle"), structure: count("structure"), profile: count("profile"), format: count("format") } };
}

/** Weeks with launches on or after `from` (the start of the selected range), newest first. */
export function launchWeeks(list: TaggedCreative[], from: string): string[] {
  return Array.from(new Set(list.filter((t) => t.c.firstDay && t.c.firstDay >= from).map((t) => weekOf(t.c.firstDay!)))).sort().reverse();
}

// ── Matrix ───────────────────────────────────────────────────────────────────

export interface MatrixCell { creatives: number; spend: number; roas: number | null; vsCampaign: number | null }
export interface Matrix { rows: string[]; cols: string[]; cells: Record<string, MatrixCell>; /** spend of creatives without a value on either side */ leftOut: number }

/** fields with few values are shown whole, so an empty cell means "never run"; long vocabularies only show what occurs */
const FULL_UP_TO = 6;

/** rows × cols of two dimensions. Creatives without a value on one side are left out (and counted). */
export function matrix(list: TaggedCreative[], rowDim: FieldId, colDim: FieldId, tax: Taxonomy): Matrix {
  const cells: Record<string, { creatives: number; totals: Totals }> = {};
  const seen = { r: new Set<string>(), c: new Set<string>() };
  let leftOut = 0;
  for (const t of list) {
    const rs = valuesIn(t, rowDim).filter((v) => tail(v) < 2), cs = valuesIn(t, colDim).filter((v) => tail(v) < 2);
    if (!rs.length || !cs.length) { leftOut += t.c.totals.spend; continue; }
    for (const r of rs) for (const c of cs) {
      seen.r.add(r); seen.c.add(c);
      const k = `${r}|${c}`;
      const cell = cells[k] ?? { creatives: 0, totals: zeroTotals() };
      cell.creatives++; addTotals(cell.totals, t.c.totals);
      cells[k] = cell;
    }
  }
  const axis = (dim: FieldId, used: Set<string>): string[] => {
    const all = orderOf(tax, dim);
    const extra = Array.from(used).filter((v) => !all.includes(v)).sort();
    return [...(isBrandField(dim) || dim === "level" || all.length <= FULL_UP_TO ? all : all.filter((v) => used.has(v))), ...extra];
  };
  const out: Record<string, MatrixCell> = {};
  for (const [k, v] of Object.entries(cells)) { const r = rates(v.totals); out[k] = { creatives: v.creatives, spend: v.totals.spend, roas: r.roas, vsCampaign: r.vsCampaign }; }
  return { rows: axis(rowDim, seen.r), cols: axis(colDim, seen.c), cells: out, leftOut };
}

// ── Names ────────────────────────────────────────────────────────────────────

export interface RenameRow { adId: string; campaign: string; adset: string; oldName: string; newName: string }

/** New names for the active ads of the given creatives that have an ID. Strategist and editor follow in phase 3. */
export function renameSheet(list: TaggedCreative[], productCode: (productLine: string) => string): RenameRow[] {
  const out: RenameRow[] = [];
  for (const t of list) {
    if (!t.code || !t.tags.recorded) continue;
    for (const a of t.c.ads) {
      if (a.status !== "ACTIVE" || parseAdName(a.adName)) continue;
      out.push({ adId: a.adId, campaign: a.campaignName, adset: a.adsetName, oldName: a.adName, newName: buildAdName({ id: t.code, product: productCode(a.productLine), tags: t.tags, hook: hookFromName(a.adName) }) });
    }
  }
  return out;
}

// ── Review ───────────────────────────────────────────────────────────────────

/** Recorded creatives nobody checked yet, biggest spend first. */
export function reviewQueue(list: TaggedCreative[]): TaggedCreative[] {
  return list.filter((t) => t.tags.recorded && !t.tags.checked);
}

export interface ReviewStatus { spend: number; recordedShare: number; checkedShare: number; /** creatives left until `target` of the spend is checked */ leftToTarget: number }

/** How much of the spend has a record and was checked; `leftToTarget` counts the biggest unchecked creatives still needed. */
export function reviewStatus(list: TaggedCreative[], target = 0.8): ReviewStatus {
  const sum = (l: TaggedCreative[]) => l.reduce((s, t) => s + t.c.totals.spend, 0);
  const spend = sum(list), recorded = sum(list.filter((t) => t.tags.recorded));
  let done = sum(list.filter((t) => t.tags.checked)), left = 0;
  const checkedShare = spend > 0 ? done / spend : 0;
  for (const t of reviewQueue(list).sort((a, b) => b.c.totals.spend - a.c.totals.spend)) {
    if (done >= spend * target) break;
    done += t.c.totals.spend; left++;
  }
  return { spend, recordedShare: spend > 0 ? recorded / spend : 0, checkedShare, leftToTarget: left };
}

/** Values Claude proposed that no list or vocabulary has yet ("new:…"), with how often they occur. */
export function newValues(stored: Record<string, StoredCreativeTags>): Array<{ field: FieldId; value: string; count: number }> {
  const m = new Map<string, number>();
  for (const s of Object.values(stored)) {
    for (const id of BRAND_FIELDS) { const v = s.mapped?.[id]; if (v?.startsWith("new:")) m.set(`${id}|${v}`, (m.get(`${id}|${v}`) ?? 0) + 1); }
    for (const id of ["structure", "format"] as const) { const v = s.record?.values[id]?.[0]; if (v?.startsWith("new:")) m.set(`${id}|${v}`, (m.get(`${id}|${v}`) ?? 0) + 1); }
  }
  return Array.from(m.entries()).map(([k, count]) => ({ field: k.slice(0, k.indexOf("|")) as FieldId, value: k.slice(k.indexOf("|") + 1), count })).sort((a, b) => b.count - a.count);
}

/** Days since a creative's first spend, from `to`. */
export function ageAt(t: TaggedCreative, to: string): number | null {
  return t.c.firstDay ? dayDiff(t.c.firstDay, to) : null;
}
