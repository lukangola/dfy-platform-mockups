// shared/performance/coverage.test.ts
import { describe, expect, it } from "vitest";
import { normalizeRecord } from "./adRecord.js";
import { awareness, closeTheGaps as gapsOf, levelPriority, scaleWhatWorks, structureFits } from "./coverage.js";
import { NO_FILTER, buildCreatives, type CreativesResponse } from "./creatives.js";
import { normalizeTaxonomy, pastCreatives, tagCreatives, type PastCreative, type StoredCreativeTags, type TaggedCreative } from "./creativeTags.js";

const TAX = normalizeTaxonomy({
  angles: [
    { code: "SCENT", subAngles: [{ code: "LUX" }, { code: "NOTICED" }, { code: "BOOSTERS", products: ["LDR"] }] },
    { code: "NONTOX", subAngles: [{ code: "WORKS" }] },
  ],
  profiles: [{ code: "MOM" }, { code: "HOST" }],
});

interface Ad { spend: number; roas: number; angle?: string; sub?: string; profile?: string; level?: number; structure?: string; format?: string; product?: string; campaign?: string; copyOf?: string; freq?: number }
/** Every ad is 30 days old. A filler without a record sets each campaign's average to 2.00x. */
function build(ads: Ad[]): TaggedCreative[] {
  const campaigns = Array.from(new Set(ads.map((a) => a.campaign ?? "c")));
  const all = [...ads.map((a, i) => ({ ...a, key: `v:${i + 1}`, filler: false })), ...campaigns.map((campaign) => {
    const own = ads.filter((a) => (a.campaign ?? "c") === campaign);
    const spend = 1_000_000, value = 2 * (spend + own.reduce((s, a) => s + a.spend, 0)) - own.reduce((s, a) => s + a.spend * a.roas, 0);
    return { spend, roas: value / spend, campaign, key: `v:fill-${campaign}`, filler: true } as Ad & { key: string; filler: boolean };
  })];
  const tags: Record<string, StoredCreativeTags> = {};
  all.forEach((a, i) => {
    if (a.filler) return;
    tags[a.key] = {
      creativeKey: a.key, code: `C000${i + 1}`, hookLine: null, recordAt: null, basis: "video", manual: {}, checkedAt: null, mediaNote: a.copyOf ? `Same video as ${a.copyOf}` : null,
      record: normalizeRecord({ who: { awareness_level: a.level ?? 8 }, how: { script_structure: a.structure ?? "comparison", visual_format: a.format ?? "creator_to_camera" } }),
      mapped: { angle: a.angle ?? "SCENT", subAngle: a.sub ?? "LUX", profile: a.profile ?? "none" },
    };
  });
  const res = {
    currency: "CAD", timezone: null, from: "2026-12-01", to: "2026-12-30", regions: [], products: [], ladder: [], coverage: null, tags, budgetRose: [],
    reach: Object.fromEntries(all.flatMap((a) => (a.freq ? [[`${a.campaign ?? "c"}|${a.key}`, { day: "2026-12-27", impressions: a.freq * 100, reach: 100 }]] : []))), taxonomy: { status: "confirmed", taxonomy: TAX, proposedAt: null, confirmedAt: null },
    ads: all.map((a) => ({ adId: a.key, accountId: "a", adName: a.key, adsetName: "s", campaignId: a.campaign ?? "c", campaignName: a.campaign ?? "c", status: "ACTIVE", createdAt: null, creativeKey: a.key, mediaType: "video", thumbnailUrl: null, link: null, title: null, hasUrlTags: false, productLine: a.product ?? "GGK" })),
    rows: all.map((a) => ({ adId: a.key, region: "CA", spend: a.spend, impressions: 1, outboundClicks: 0, lpv: 0, atc: 0, purchases: 1, value: a.spend * a.roas, v3s: 0, thruplays: 0, s7: 0, v7: 0, sp7: 0, vp7: 0, lifeSpend: a.spend, firstDay: "2026-12-01" })),
  } as unknown as CreativesResponse;
  return tagCreatives(buildCreatives(res, NO_FILTER, { winnerShare: 0.02 }).all, tags, TAX);
}
const asPast = (l: TaggedCreative[]): PastCreative[] => l.filter((t) => t.tags.recorded).map((t) => ({ tags: t.tags, products: t.c.ads.map((a) => a.productLine) }));
const closeTheGaps = (l: TaggedCreative[], tax: typeof TAX, earlier: TaggedCreative[] = []) => gapsOf(l, tax, asPast([...l, ...earlier]));
const many = (n: number, a: Ad): Ad[] => Array.from({ length: n }, () => ({ ...a }));
const scaled = (l: TaggedCreative[]) => scaleWhatWorks(l).map((e) => e.values.map((v) => v.value).join("+"));

describe("playbook", () => {
  it("orders levels and knows which structures fit", () => {
    expect(["9", "3", "1", "12"].map(levelPriority)).toEqual(["first", "second", "third", "always"]);
    expect([structureFits("comparison", "8"), structureFits("comparison", "3"), structureFits("reverse_psychology", "10"), structureFits("reverse_psychology", "5"), structureFits("testimonial", "3"), structureFits("offer_ad", "unclear")]).toEqual([true, false, true, false, true, true]);
  });
  it("shows all 12 levels, empty ones included", () => {
    const now = build([{ spend: 3000, roas: 3, level: 8 }, { spend: 1000, roas: 1, level: 3 }]);
    const a = awareness(now, asPast([...now, ...build([{ spend: 100, roas: 1, level: 9 }])]));
    expect(a.filter((r) => r.ranBefore).map((r) => r.level)).toEqual(["3", "8", "9"]);
    expect(a).toHaveLength(12);
    expect(a.filter((r) => r.row).map((r) => [r.level, r.row!.totals.spend, r.row!.rates.vsCampaign])).toEqual([["3", 1000, 0.5], ["8", 3000, 1.5]]);
    expect(a[0].structures).toEqual(["movie_skit", "one_against_many", "song_ad", "reverse_psychology"]);
  });
});

describe("scale what works", () => {
  const rest = many(6, { spend: 10_000, roas: 2, angle: "NONTOX", sub: "WORKS", format: "static_image", level: 3, structure: "ranking" });
  it("finds what beats its campaigns with little spend, once", () => {
    const l = build([...rest, ...many(3, { spend: 1000, roas: 3 })]);
    const out = scaleWhatWorks(l);
    expect(out).toHaveLength(1); // angle, sub-angle, level, … and their pairs are the same three ads
    expect(out[0]).toMatchObject({ product: "GGK", videos: 3, extra: 3000 });
    expect(out[0].values).toHaveLength(1);
    expect(out[0].vsCampaign).toBeCloseTo(1.5);
  });
  it("needs three different videos, 2,000 of spend, 10% better, under 10% of spend, and not one ad alone", () => {
    expect(scaled(build([...rest, { spend: 1000, roas: 3 }, { spend: 1000, roas: 3, copyOf: "C0007" }, { spend: 1000, roas: 3, copyOf: "C0007" }]))).toEqual([]);
    expect(scaled(build([...rest, ...many(3, { spend: 600, roas: 3 })]))).toEqual([]);
    expect(scaled(build([...rest, ...many(3, { spend: 1000, roas: 2.1 })]))).toEqual([]);
    expect(scaled(build([...rest, ...many(3, { spend: 5000, roas: 3 })]))).toEqual([]);
    expect(scaled(build([...rest, { spend: 4000, roas: 3 }, ...many(2, { spend: 500, roas: 3 })]))).toEqual([]);
  });
  it("ignores ads that only sell the discount", () => {
    expect(scaled(build([...rest, ...many(3, { spend: 1000, roas: 3, structure: "offer_ad" })]))).toEqual([]);
  });
  it("puts what reaches new people before what is shown to the same people again", () => {
    const warm = many(3, { spend: 1500, roas: 3, freq: 3, level: 5 }), fresh = many(3, { spend: 1000, roas: 3, freq: 1.2, angle: "NONTOX", sub: "WORKS", level: 6, structure: "timeline", format: "podcast" });
    const out = scaleWhatWorks(build([...many(6, { spend: 10_000, roas: 2, angle: "none", sub: "none", format: "static_image", level: 3, structure: "ranking" }), ...warm, ...fresh]));
    expect(out.map((e) => [e.extra, e.warm])).toEqual([[3000, false], [4500, true]]);
  });
  it("looks at each product line alone", () => {
    const l = build([...rest, ...many(2, { spend: 1000, roas: 3 }), { spend: 1000, roas: 3, product: "LDR" }]);
    expect(scaleWhatWorks(l).filter((e) => e.product === "GGK")).toEqual([]);
  });
});

describe("close the gaps", () => {
  // works: static_image (3 ads, better than average). Proven: the creator ad with LUX, never run as a static
  const statics = many(3, { spend: 2000, roas: 2.4, sub: "NOTICED", format: "static_image", level: 9 });
  const base: Ad[] = [...statics, { spend: 5000, roas: 4, sub: "LUX", profile: "HOST", level: 8 }, { spend: 1000, roas: 1, level: 10 }, { spend: 1000, roas: 1, level: 7 }];
  it("swaps one field of a proven ad for a value that works elsewhere", () => {
    const out = closeTheGaps(build(base), TAX);
    const f = out.find((e) => e.field === "format")!;
    expect(f).toMatchObject({ product: "GGK", from: "creator_to_camera", to: "static_image", anchor: { field: "subAngle", value: "LUX" }, works: { videos: 3, spend: 6000 } });
    expect(f.proven.code).toBe("C0004");
    expect(out.some((e) => e.field === "level" && e.to === "7")).toBe(false); // SCENT already ran at level 7
  });
  it("starts from breakthroughs, whatever their ROAS, and never from a warm spender", () => {
    const big = { spend: 30_000, roas: 1.5, sub: "LUX", level: 8 };
    expect(closeTheGaps(build([...statics, { ...big, freq: 1.2 }, { spend: 5000, roas: 4, sub: "LUX", profile: "HOST", level: 8 }]), TAX).find((e) => e.field === "format")!.proven.code).toBe("C0004");
    expect(closeTheGaps(build([...statics.map((a) => ({ ...a, roas: 1 })), { ...big, freq: 3 }]), TAX)).toEqual([]);
  });
  it("counts a value as working when it carries a breakthrough, even below the campaign's ROAS", () => {
    const weak = many(2, { spend: 5000, roas: 1.5, sub: "NOTICED", format: "podcast", level: 9 });
    const proven = { spend: 5000, roas: 4, sub: "LUX", profile: "HOST", level: 8 };
    const to = (freq: number) => closeTheGaps(build([...weak, { ...weak[0], spend: 22_000, freq }, { ...weak[0], spend: 8000 }, proven]), TAX).some((e) => e.field === "format" && e.to === "podcast");
    expect([to(1.2), to(3)]).toEqual([true, false]);
  });
  it("does not take offer ads as proof that a value works", () => {
    const out = closeTheGaps(build(base.map((a) => (a.format === "static_image" ? { ...a, structure: "offer_ad" } : a))), TAX);
    expect(out.some((e) => e.to === "static_image")).toBe(false);
  });
  it("skips combinations that already ran", () => {
    const out = closeTheGaps(build([...base, { spend: 1500, roas: 1, sub: "LUX", format: "static_image" }]), TAX);
    expect(out.some((e) => e.field === "format" && e.proven.code === "C0004")).toBe(false);
  });
  it("also counts what ran before the date range", () => {
    const earlier = build([{ spend: 1500, roas: 1, sub: "LUX", format: "static_image" }]);
    expect(closeTheGaps(build(base), TAX, earlier).some((e) => e.field === "format" && e.proven.code === "C0004")).toBe(false);
    const l = build([{ spend: 5000, roas: 4 }]);
    const res = { ads: l.flatMap((t) => t.c.ads), rows: l.flatMap((t) => t.c.ads).map((a, i) => ({ adId: a.adId, lifeSpend: i ? 0 : 5 })) } as unknown as Parameters<typeof pastCreatives>[0];
    const stored = Object.fromEntries(l.map((t) => [t.c.key, { creativeKey: t.c.key, code: null, hookLine: null, record: normalizeRecord({ who: { awareness_level: 9 } }), recordAt: null, basis: null, mapped: null, manual: {}, checkedAt: null, mediaNote: null }]));
    expect(pastCreatives(res, stored, TAX).map((p) => [p.products, p.tags.values.level])).toEqual([[["GGK"], ["9"]]]);
  });
  it("puts empty warm levels first, one entry per product line", () => {
    const out = closeTheGaps(build(base.filter((a) => a.level !== 10)), TAX);
    expect(out[0]).toMatchObject({ field: "level", to: "10", anchor: null, alsoEmpty: [] });
    expect(closeTheGaps(build([{ spend: 5000, roas: 4, level: 8 }]), TAX)[0]).toMatchObject({ to: "9", alsoEmpty: ["10", "7"] });
  });
  it("does not build on losers, young ads or pure offer ads, nor suggest another product's sub-angle", () => {
    expect(closeTheGaps(build([...statics.map((a) => ({ ...a, roas: 1 })), { spend: 5000, roas: 4, structure: "offer_ad" }, { spend: 900, roas: 4 }]), TAX)).toEqual([]);
    const boosters = many(3, { spend: 2000, roas: 3, sub: "BOOSTERS", format: "podcast", product: "LDR" });
    expect(closeTheGaps(build([...base, ...boosters]), TAX).filter((e) => e.product === "GGK").map((e) => e.to)).not.toContain("BOOSTERS");
  });
  it("uses a proven ad twice at most", () => {
    const out = closeTheGaps(build(base), TAX).filter((e) => e.anchor);
    const uses = out.reduce((m, e) => m.set(e.proven.code!, (m.get(e.proven.code!) ?? 0) + 1), new Map<string, number>());
    expect(Math.max(...Array.from(uses.values()))).toBeLessThanOrEqual(2);
  });
});
