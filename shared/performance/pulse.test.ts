// shared/performance/pulse.test.ts
import { describe, expect, it } from "vitest";
import { normalizeRecord } from "./adRecord.js";
import { NO_FILTER, buildCreatives, rates, zeroTotals, type CreativesResponse, type Rates } from "./creatives.js";
import { normalizeTaxonomy, tagCreatives, type PastCreative, type StoredCreativeTags, type TaggedCreative } from "./creativeTags.js";
import { angleTree, byLabel, compare, hitsByWeek, suggestedIterations, testBatches, testSummary, testsIn, toCut } from "./pulse.js";

const TAX = normalizeTaxonomy({
  angles: [{ code: "SCENT", subAngles: [{ code: "LUX" }, { code: "NOTICED" }] }, { code: "NONTOX", subAngles: [{ code: "WORKS" }] }],
  profiles: [{ code: "MOM" }, { code: "HOST" }],
});
const LEVELS = [500, 1000, 5000, 10000];
const TO = "2026-12-30";

interface Ad {
  id: string; spend: number; roas: number; angle?: string; sub?: string; level?: number; structure?: string; product?: string; campaign?: string; freq?: number;
  adset?: string; firstDay?: string; paused?: boolean; purchases?: number; s7?: number; life?: number;
}
/** A filler without a record sets each campaign's average to 2.00x and is left out of the result. Ads are 29 days old unless they say otherwise. */
function build(ads: Ad[]): TaggedCreative[] {
  const campaigns = Array.from(new Set(ads.map((a) => a.campaign ?? "c")));
  const fillers = campaigns.map((campaign): Ad => {
    const own = ads.filter((a) => (a.campaign ?? "c") === campaign);
    const spend = 1_000_000, value = 2 * (spend + own.reduce((s, a) => s + a.spend, 0)) - own.reduce((s, a) => s + a.spend * a.roas, 0);
    return { id: `fill-${campaign}`, spend, roas: value / spend, campaign };
  });
  const all = [...ads, ...fillers];
  const tags: Record<string, StoredCreativeTags> = {};
  for (const a of ads) {
    tags[a.id] = {
      creativeKey: a.id, code: a.id.toUpperCase(), hookLine: null, recordAt: null, basis: "video", manual: {}, checkedAt: null, mediaNote: null,
      record: normalizeRecord({ who: { awareness_level: a.level ?? 8 }, how: { script_structure: a.structure ?? "comparison", visual_format: "creator_to_camera" } }),
      mapped: { angle: a.angle ?? "SCENT", subAngle: a.sub ?? "LUX", profile: "none" },
    };
  }
  const res = {
    currency: "CAD", timezone: null, from: "2026-12-01", to: TO, regions: [], products: [], ladder: LEVELS, coverage: null, tags, budgetRose: [],
    reach: Object.fromEntries(all.flatMap((a) => (a.freq ? [[`${a.campaign ?? "c"}|${a.id}`, { day: "2026-12-27", impressions: a.freq * 100, reach: 100 }]] : []))),
    taxonomy: { status: "confirmed", taxonomy: TAX, proposedAt: null, confirmedAt: null },
    ads: all.map((a) => ({ adId: a.id, accountId: "a", adName: a.id, adsetName: a.adset ?? "s", campaignId: a.campaign ?? "c", campaignName: a.campaign ?? "c", status: a.paused ? "PAUSED" : "ACTIVE", createdAt: null, creativeKey: a.id, mediaType: "video", thumbnailUrl: null, link: null, title: null, hasUrlTags: false, productLine: a.product ?? "GGK" })),
    rows: all.map((a) => ({ adId: a.id, region: "CA", spend: a.spend, impressions: 1, outboundClicks: 0, lpv: 0, atc: 0, purchases: a.purchases ?? 5, value: a.spend * a.roas, v3s: 0, thruplays: 0, s7: a.s7 ?? 0, v7: 0, sp7: 0, vp7: 0, lifeSpend: a.life ?? a.spend, firstDay: a.firstDay ?? "2026-12-01" })),
  } as unknown as CreativesResponse;
  return tagCreatives(buildCreatives(res, NO_FILTER, { winnerShare: 0.02 }).all, tags, TAX).filter((t) => !t.c.key.startsWith("fill-"));
}
const keys = (l: TaggedCreative[]) => l.map((t) => t.c.key);
const asPast = (l: TaggedCreative[]): PastCreative[] => l.filter((t) => t.tags.recorded).map((t) => ({ tags: t.tags, products: t.c.ads.map((a) => a.productLine) }));

describe("byLabel", () => {
  const list = build([
    { id: "bt", spend: 30_000, roas: 1.2, freq: 1.1 }, { id: "warm", spend: 40_000, roas: 3, freq: 2 }, { id: "nofreq", spend: 25_000, roas: 2 },
    { id: "kpi", spend: 5000, roas: 3 }, { id: "kpi2", spend: 6000, roas: 2.5 }, { id: "lose", spend: 5000, roas: 1 }, { id: "new", spend: 500, roas: 4 },
  ]);
  it("puts every ad in one of five groups, both kinds of spend winner together, biggest spend first", () => {
    const g = byLabel(list);
    expect(g.map((x) => [x.id, keys(x.ads)])).toEqual([["breakthrough", ["bt"]], ["spend", ["warm", "nofreq"]], ["kpi", ["kpi2", "kpi"]], ["loser", ["lose"]], ["early", ["new"]]]);
    expect(g.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
    expect(g[1].spend).toBe(65_000);
  });
  it("keeps all five groups when the selection is empty", () => {
    expect(byLabel([]).map((x) => [x.ads.length, x.share])).toEqual([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
  });
});

describe("toCut", () => {
  it("keeps losers that still run, the biggest spend of the last 7 days first", () => {
    const losers = byLabel(build([{ id: "a", spend: 5000, roas: 1, s7: 300 }, { id: "b", spend: 2000, roas: 1, s7: 900 }, { id: "off", spend: 9000, roas: 1, s7: 0, paused: true }]))[3].ads;
    expect(keys(losers)).toEqual(["off", "a", "b"]);
    const cut = toCut(losers);
    expect(keys(cut.active)).toEqual(["b", "a"]);
    expect(cut.spend7).toBe(1200);
  });
});

describe("compare", () => {
  it("compares what both have; a lower cost is better", () => {
    const none = rates(zeroTotals());
    const ad: Rates = { ...none, hookRate: 0.5, ctr: 0.01, cpa: 50, cpm: 30 }, base: Rates = { ...none, hookRate: 0.25, ctr: 0.02, cpa: 100, cvr: 0.05 };
    expect(compare(ad, base).map((x) => [x.metric, x.ratio])).toEqual([["hookRate", 2], ["ctr", 0.5], ["cpa", 2]]);
  });
});

describe("recent tests", () => {
  const list = build([
    { id: "old", spend: 9000, roas: 3 },
    { id: "a1", spend: 800, roas: 3, adset: "A", firstDay: "2026-12-20", paused: true }, { id: "a2", spend: 40, roas: 0, adset: "A", firstDay: "2026-12-21", purchases: 0 },
    { id: "b1", spend: 300, roas: 1, adset: "B", firstDay: "2026-12-28" }, { id: "b2", spend: 200, roas: 3, adset: "B", firstDay: "2026-12-28" }, { id: "b3", spend: 1200, roas: 2.4, adset: "B", firstDay: "2026-12-29", purchases: 2 },
  ]);
  const tests = testsIn(list, TO, 14);
  it("takes creatives whose first spend is inside the window", () => {
    expect(keys(tests).sort()).toEqual(["a1", "a2", "b1", "b2", "b3"]);
    expect(keys(testsIn(list, TO, 7)).sort()).toEqual(["b1", "b2", "b3"]);
  });
  it("groups them by launch batch, newest first, the best status first inside", () => {
    const b = testBatches(tests, LEVELS);
    expect(b.map((x) => [x.adset, x.firstDay, x.beat])).toEqual([["B", "2026-12-28", 1], ["A", "2026-12-20", 1]]);
    expect(b[0].ads.map((x) => [x.t.c.key, x.status])).toEqual([["b2", "Promising"], ["b3", "Testing"], ["b1", "Testing"]]);
    expect(b[1].ads.map((x) => [x.t.c.key, x.status])).toEqual([["a2", "Not picked up"], ["a1", "Stopped"]]);
    expect(b[0].totals.spend).toBe(1700);
    expect(b[0].roas).toBeCloseTo((300 + 600 + 2880) / 1700);
  });
  it("sums the period", () => {
    const s = testSummary(tests, LEVELS);
    expect([s.launched, s.spend, s.beat]).toEqual([5, 2540, 2]);
    expect(s.byStatus).toEqual({ Scaling: 0, Promising: 1, Testing: 2, "Not picked up": 1, Stopped: 1 });
    expect(testSummary([], LEVELS).roas).toBeNull();
  });
  it("counts hits per launch week, newest first, only for launches in the range", () => {
    expect(hitsByWeek(list, "2026-12-14", 1000)).toEqual([{ week: "2026-12-28", launched: 3, passed: 1, beat: 1 }, { week: "2026-12-21", launched: 1, passed: 0, beat: 0 }, { week: "2026-12-14", launched: 1, passed: 0, beat: 1 }]);
    expect(hitsByWeek(list, "2026-12-22", 1000).map((w) => w.week)).toEqual(["2026-12-28"]);
  });
});

describe("suggestedIterations", () => {
  const list = build([
    { id: "bt", spend: 30_000, roas: 1.2, freq: 1.1, level: 6 },
    { id: "warm", spend: 40_000, roas: 3, freq: 2, level: 6 }, { id: "offer", spend: 50_000, roas: 3, freq: 3, structure: "offer_ad" }, { id: "paused", spend: 45_000, roas: 3, freq: 3, paused: true },
    { id: "kpi", spend: 5000, roas: 3, level: 5, angle: "NONTOX", sub: "WORKS", product: "LDR", campaign: "l" }, { id: "lose", spend: 5000, roas: 1 },
  ]);
  const out = suggestedIterations(list, TAX, asPast(list));
  it("asks for new hooks only for running spend winners above the frequency limit that are no offer ads", () => {
    expect(out.filter((s) => s.kind === "hooks").map((s) => [s.ad.c.key, s.kind === "hooks" && s.frequency])).toEqual([["warm", 2]]);
  });
  it("starts with gaps next to breakthroughs and never starts from a loser", () => {
    expect(out[0].kind).toBe("gap");
    expect(out[0].ad.c.key).toBe("bt");
    const at = out.findIndex((s) => s.kind === "hooks");
    expect(out.slice(0, at).every((s) => s.ad.c.outcome === "breakthrough")).toBe(true);
    expect(out.slice(at + 1).every((s) => s.kind === "gap" && s.ad.c.outcome !== "breakthrough")).toBe(true);
    expect(out.some((s) => s.ad.c.key === "lose" || s.ad.c.key === "offer")).toBe(false);
    expect(out.length).toBeLessThanOrEqual(8);
  });
  it("is empty without proven ads", () => {
    expect(suggestedIterations(build([{ id: "lose", spend: 5000, roas: 1 }]), TAX, [])).toEqual([]);
  });
});

describe("angleTree", () => {
  it("nests sub-angles and ads under each angle, per product line, with shares of the product line", () => {
    const tree = angleTree(build([
      { id: "a", spend: 3000, roas: 3 }, { id: "b", spend: 1000, roas: 1, sub: "NOTICED" }, { id: "c", spend: 2000, roas: 2, angle: "NONTOX", sub: "WORKS" },
      { id: "d", spend: 500, roas: 2, angle: "NONTOX", sub: "WORKS", product: "LDR", campaign: "l" },
    ]), [{ key: "LDR" }, { key: "GGK" }]);
    expect(tree.map((p) => [p.product, p.spend])).toEqual([["LDR", 500], ["GGK", 6000]]);
    const ggk = tree[1];
    expect(ggk.angles.map((a) => [a.value, a.row.totals.spend])).toEqual([["SCENT", 4000], ["NONTOX", 2000]]);
    expect(ggk.angles[0].row.share).toBeCloseTo(4000 / 6000);
    expect(ggk.angles[0].subs.map((s) => [s.value, keys(s.ads), s.row.share])).toEqual([["LUX", ["a"], 0.5], ["NOTICED", ["b"], 1000 / 6000]]);
    expect(ggk.angles[0].row.rates.vsCampaign).toBeCloseTo((9000 + 1000) / 8000);
  });
});
