// shared/performance/creativeTags.test.ts
import { describe, expect, it } from "vitest";
import { UNCLEAR, normalizeRecord } from "./adRecord.js";
import { NO_FILTER, buildCreatives, type CreativeAd, type CreativeRow, type CreativesResponse } from "./creatives.js";
import {
  EMPTY_TAXONOMY, LIST_VERSION, OTHER_NEW, UNTAGGED, anglesFor, buildAdName, concentration, hookFromName, keepAccepted, labelOf, launchMix, matrix, mergeTaxonomy, mixTable, newValues,
  normalizeTaxonomy, parseAdName, productCodeOf, readTaxonomyState, renameSheet, resolveTags, reviewQueue, reviewStatus, tagCreatives, weekOf, withProducts, type StoredCreativeTags,
} from "./creativeTags.js";

const TAX = normalizeTaxonomy({
  angles: [
    { code: "NONTOX", label: "Nontoxic home", definition: "x", subAngles: [{ code: "SKIN", label: "Sensitive skin" }, { code: "KIDS", label: "Safe for kids" }] },
    { code: "SCENT", label: "Scent", subAngles: [{ code: "CANDLE", label: "Like a candle" }] },
  ],
  profiles: [{ code: "MOM", label: "Mom with young kids" }, { code: "HOST", label: "Design-minded host" }],
  desires: [{ code: "SPA", label: "Home like a spa" }], mechanisms: [{ code: "ENZYMES", label: "Six enzymes" }],
  creators: [{ code: "JP", label: "Jackie Prince", aliases: ["jackie"] }, { code: "BRYN", label: "Bryn" }],
});

const ad = (over: Partial<CreativeAd> & { adId: string; creativeKey: string }): CreativeAd => ({
  accountId: "act_1", adName: over.adId, adsetName: "set", campaignId: "c1", campaignName: "LVRG_CBO_GGK_CA", status: "ACTIVE", createdAt: null,
  mediaType: "video", thumbnailUrl: null, link: null, title: null, hasUrlTags: false, productLine: "GGK", ...over,
});
const stored = (key: string, over: Partial<StoredCreativeTags> = {}): StoredCreativeTags => ({
  creativeKey: key, code: null, hookLine: null, record: null, recordAt: null, basis: null, mapped: null, manual: {}, checkedAt: null, mediaNote: null, ...over,
});
const rec = (o: { level?: number; structure?: string; format?: string; valence?: string; intensity?: string; proof?: string[] } = {}) => normalizeRecord({
  who: { awareness_level: o.level ?? 8 }, how: { script_structure: o.structure ?? "comparison", visual_format: o.format ?? "creator_to_camera" },
  message: { valence: o.valence ?? "positive", intensity: o.intensity ?? "medium", belief: { proof_types: o.proof ?? ["demonstration"] } },
});

const NAME = "C0512_LDR_SCENT-CANDLE_HOST_L8_COMPARISON_CREATOR_BRYN_MZ-AK_H1_NEW";

describe("lists", () => {
  it("force codes into shape, drop duplicates, and keep sub-angle codes unique across angles", () => {
    const t = normalizeTaxonomy({ angles: [{ code: "non-tox!", label: " Nontoxic ", subAngles: [{ code: "skin" }] }, { code: "NONTOX" }, { code: "SCENT", subAngles: [{ code: "SKIN" }, { code: "CANDLE" }] }], profiles: "nope" });
    expect(t.angles.map((a) => a.code)).toEqual(["NONTOX", "SCENT"]);
    expect(t.angles[0].label).toBe("Nontoxic");
    expect(t.angles[1].subAngles.map((s) => s.code)).toEqual(["CANDLE"]);
    expect(t.profiles).toEqual([]);
  });
  it("ignore a list of the old shape but keep its product codes", () => {
    const old = readTaxonomyState({ status: "proposed", taxonomy: { angles: [{ code: "PROMO", label: "Promo" }], icps: [], productCodes: { LAUNDRY: "ldr" } } });
    expect(old).toMatchObject({ status: "none", taxonomy: { ...EMPTY_TAXONOMY, productCodes: { LAUNDRY: "LDR" } } });
    expect(readTaxonomyState({ version: LIST_VERSION, status: "confirmed", taxonomy: TAX }).taxonomy.angles).toHaveLength(2);
    expect(readTaxonomyState(null).status).toBe("none");
  });
  it("merge adds entries and never removes any", () => {
    const m = mergeTaxonomy(TAX, normalizeTaxonomy({ angles: [{ code: "SCENT", subAngles: [{ code: "SPAVIBE" }] }, { code: "REFILL" }], profiles: [{ code: "MOM" }, { code: "PETS" }] }));
    expect(m.angles.map((a) => a.code)).toEqual(["NONTOX", "SCENT", "REFILL"]);
    expect(m.angles[1].subAngles.map((s) => s.code)).toEqual(["CANDLE", "SPAVIBE"]);
    expect(m.profiles.map((p) => p.code)).toEqual(["MOM", "HOST", "PETS"]);
  });
  it("map product lines to codes", () => {
    const t = normalizeTaxonomy({ productCodes: { LAUNDRY: "ldr", BAD: "!" } });
    expect([productCodeOf(t, "LAUNDRY"), productCodeOf(t, "GGKSINGLEBUN"), productCodeOf(t, "")]).toEqual(["LDR", "GGKS", "BOTH"]);
  });
});

describe("angles per product line", () => {
  const t = normalizeTaxonomy({
    angles: [
      { code: "SCENT", subAngles: [{ code: "LUX" }, { code: "BOOSTERS", products: ["LDR"] }] }, { code: "CLEANS", products: ["LDR", "LDR"], subAngles: [{ code: "STAINS" }] }, { code: "SIMPLE", products: ["GGK"] },
    ],
  });
  const codes = (p: string | null) => anglesFor(t, p).map((a) => `${a.code}:${a.subAngles.map((s) => s.code).join("+")}`);
  it("gives each product its own list, shared angles on both", () => {
    expect(codes("GGK")).toEqual(["SCENT:LUX", "SIMPLE:"]);
    expect(codes("LDR")).toEqual(["SCENT:LUX+BOOSTERS", "CLEANS:STAINS"]);
    expect(codes(null)).toEqual(codes("both"));
    expect(t.angles[1].products).toEqual(["LDR"]);
    expect(t.angles[0].products).toBeUndefined();
  });
  it("completes the product of ads whose campaign names none", () => {
    const ads = [ad({ adId: "1", creativeKey: "v:1", productLine: "" }), ad({ adId: "2", creativeKey: "v:1", productLine: "GGK" }), ad({ adId: "3", creativeKey: "v:3", productLine: "" }), ad({ adId: "4", creativeKey: "v:4", productLine: "GGK" })];
    const st = { "v:1": stored("v:1", { mapped: { product: "LDR" } }), "v:3": stored("v:3", { mapped: { product: "both" } }), "v:4": stored("v:4", { manual: { product: "LDR" }, mapped: { product: "GGK" } }) };
    expect(withProducts(ads, st, [{ key: "GGK" }, { key: "LDR" }]).map((a) => a.productLine)).toEqual(["LDR", "GGK", "", "LDR"]);
  });
});

describe("what a person decided", () => {
  it("keeps an accepted creative's values through a re-sort while the lists still have them", () => {
    const fresh = { product: "LDR", angle: "NONTOX", subAngle: "SKIN", profile: "HOST", desire: "SPA" };
    expect(keepAccepted({ product: "GGK", angle: "SCENT", subAngle: "CANDLE", profile: "none", desire: "unclear" }, fresh, TAX)).toEqual({ product: "GGK", angle: "SCENT", subAngle: "CANDLE", profile: "none", desire: "SPA" });
    expect(keepAccepted({ angle: "GONE", subAngle: "OLD" }, fresh, TAX)).toEqual(fresh);
    expect(keepAccepted({ angle: "SCENT", subAngle: "OLD" }, fresh, TAX)).toMatchObject({ angle: "SCENT", subAngle: UNCLEAR });
    expect(keepAccepted(null, fresh, TAX)).toEqual(fresh);
  });
  it("takes 'unclear' from a person as an answer", () => {
    const r = resolveTags([ad({ adId: "1", creativeKey: "v:1" })], stored("v:1", { record: rec(), mapped: { angle: "SCENT", subAngle: "CANDLE" }, manual: { angle: [UNCLEAR], level: [UNCLEAR] } }), TAX);
    expect([r.values.angle, r.values.subAngle, r.values.level, r.values.stage, r.source.angle]).toEqual([[UNCLEAR], [UNCLEAR], [UNCLEAR], [UNCLEAR], "manual"]);
  });
});

describe("ad names", () => {
  it("parses the name from the spec", () => {
    expect(parseAdName(NAME)).toEqual({
      id: "C0512", product: "LDR", angle: "SCENT", subAngle: "CANDLE", profile: "HOST", level: "8", structure: "COMPARISON", format: "CREATOR", creator: "BRYN",
      strategist: "MZ", editor: "AK", hook: "H1", isNew: true, parent: null,
    });
    expect(parseAdName("c0513_ggk_x_x_lx_x_x_x_x-x_h2-badge_itr-c0101")).toMatchObject({ level: "X", hook: "H2-BADGE", parent: "C0101", isNew: false });
    for (const n of ["UGC_CB_1", "C0142_LDR_NONTOX-SKIN_MOM_UGC_TALK_BRYN_H2_NEW", ""]) expect(parseAdName(n)).toBeNull();
  });
  it("builds a name that parses back to the same values", () => {
    const tags = resolveTags([ad({ adId: "1", creativeKey: "v:1", adName: NAME })], undefined, TAX);
    expect(buildAdName({ id: "C0512", product: "LDR", tags, strategist: "mz", editor: "ak" })).toBe(NAME);
    const it2 = buildAdName({ id: "C0600", product: "", tags: { values: { angle: [UNCLEAR], structure: ["new:unboxing"] }, parent: "C0512" }, hook: "H3" });
    expect(it2).toBe("C0600_X_X_X_LX_X_X_X_X-X_H3_ITR-C0512");
    expect(parseAdName(it2)).not.toBeNull();
  });
  it("reads the hook number from old names", () => {
    expect(["Hook 2 - x", "Chloe_Hook_3_total mood", "UGC_CB_1", "HOOK 2 - GGK"].map(hookFromName)).toEqual(["H2", "H3", "H1", "H2"]);
  });
});

describe("resolveTags", () => {
  const ads = [ad({ adId: "1", creativeKey: "v:1", adName: NAME })];
  it("takes manual before name before Claude", () => {
    const r = resolveTags(ads, stored("v:1", { record: rec({ level: 3, valence: "negative" }), mapped: { angle: "NONTOX", desire: "SPA" }, manual: { profile: ["MOM"], valence: ["mixed"] } }), TAX);
    expect(r.values).toMatchObject({ angle: ["SCENT"], profile: ["MOM"], level: ["8"], stage: ["solution"], valence: ["mixed"], desire: ["SPA"] });
    expect(r.source).toMatchObject({ angle: "name", profile: "manual", level: "name", valence: "manual", desire: "ai", intensity: "ai" });
  });
  it("finds creator and iterations in old names", () => {
    const r = resolveTags([ad({ adId: "2", creativeKey: "v:2", adName: "LDR founder 2 - Copy", adsetName: "07/16 - JACKIE NEW" })], undefined, TAX);
    expect(r.values).toEqual({ creator: ["JP"], origin: ["iteration"] });
    expect(r.recorded).toBe(false);
  });
  it("ignores codes that left the list, and calls a recorded field without a value unclear", () => {
    const r = resolveTags([ad({ adId: "3", creativeKey: "v:3" })], stored("v:3", { record: rec(), mapped: { angle: "GONE", mechanism: "none", desire: "new:calm" } }), TAX);
    expect(r.values.angle).toEqual([UNCLEAR]);
    expect(r.values.desire).toEqual([UNCLEAR]);
    expect(r.values.mechanism).toEqual(["none"]);
  });
  it("leaves brand fields empty until the record is mapped", () => {
    const r = resolveTags([ad({ adId: "3", creativeKey: "v:3" })], stored("v:3", { record: rec() }), TAX);
    expect(r.values.angle).toBeUndefined();
    expect(r.values.structure).toEqual(["comparison"]);
  });
  it("drops a sub-angle of another angle", () => {
    const r = resolveTags([ad({ adId: "3", creativeKey: "v:3" })], stored("v:3", { mapped: { angle: "NONTOX", subAngle: "CANDLE" } }), TAX);
    expect(r.values.subAngle).toBeUndefined();
  });
});

// four creatives: 600 checked, 300 and 100 from Claude, 1000 without a record
const row = (adId: string, spend: number, value: number): CreativeRow => ({
  adId, region: "CA", spend, impressions: spend * 10, outboundClicks: 0, lpv: 0, atc: 0, purchases: 1, value, v3s: 0, thruplays: 0, s7: 0, v7: 0, sp7: 0, vp7: 0, lifeSpend: spend, firstDay: "2026-12-08",
});
const res = {
  currency: "CAD", timezone: null, from: "2026-12-01", to: "2026-12-10", regions: [], products: [], ladder: [], coverage: null, tags: {}, budgetRose: [], reach: {}, taxonomy: { status: "confirmed", taxonomy: TAX, proposedAt: null, confirmedAt: null },
  ads: ["a", "b", "c", "d"].map((x) => ad({ adId: x, creativeKey: `v:${x}`, productLine: x === "d" ? "LDR" : "GGK" })),
  rows: [row("a", 600, 1800), row("b", 300, 300), row("c", 100, 100), row("d", 1000, 2000)],
} as CreativesResponse;
const STORED = {
  "v:a": stored("v:a", { code: "C0001", record: rec({ valence: "positive", intensity: "high", proof: ["demonstration", "testimonial"] }), mapped: { angle: "SCENT", subAngle: "CANDLE" }, checkedAt: "2026-12-09T00:00:00Z" }),
  "v:b": stored("v:b", { code: "C0002", record: rec({ valence: "negative", structure: "new:unboxing" }), mapped: { angle: "NONTOX", profile: "new:renter" } }),
  "v:c": stored("v:c", { code: "C0003", record: rec({ valence: "positive", intensity: "high" }), mapped: { angle: "SCENT", profile: "new:renter" } }),
};
const list = tagCreatives(buildCreatives(res, NO_FILTER).all, STORED, TAX);

describe("tables", () => {
  it("one row per value by spend, with the unchecked share; unclear and not analysed last", () => {
    const rows = mixTable(list, "angle", { includeUnchecked: true });
    expect(rows.map((r) => [r.value, r.totals.spend])).toEqual([["SCENT", 700], ["NONTOX", 300], [UNTAGGED, 1000]]);
    expect(rows[0].uncheckedShare).toBeCloseTo(100 / 700);
    expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1);
    expect(mixTable(list, "angle", { includeUnchecked: false }).map((r) => [r.value, r.totals.spend])).toEqual([["SCENT", 600], [UNTAGGED, 1400]]);
    expect(mixTable(list, "subAngle", { includeUnchecked: true }).map((r) => r.value)).toEqual(["CANDLE", UNCLEAR, UNTAGGED]);
  });
  it("counts an ad in every row of a list field", () => {
    const rows = mixTable(list, "proof", { includeUnchecked: true });
    expect(rows.find((r) => r.value === "demonstration")!.totals.spend).toBe(1000);
    expect(rows.find((r) => r.value === "testimonial")!.totals.spend).toBe(600);
  });
  it("splits by product line without tags", () => {
    expect(mixTable(list, "product", { includeUnchecked: false }).map((r) => [r.value, r.totals.spend]).sort()).toEqual([["GGK", 1000], ["LDR", 1000]]);
  });
  it("names a concentration only for real values", () => {
    expect(concentration(mixTable(list, "valence", { includeUnchecked: true }))).toBeNull();
    expect(concentration(mixTable(list.filter((t) => t.tags.recorded), "angle", { includeUnchecked: true }))?.value).toBe("SCENT");
  });
  it("shows the whole valence × intensity grid and counts what is left out", () => {
    const m = matrix(list, "valence", "intensity", TAX);
    expect([m.rows, m.cols]).toEqual([["positive", "negative", "mixed", "neutral"], ["low", "medium", "high"]]);
    expect(m.cells["positive|high"]).toEqual({ creatives: 2, spend: 700, roas: 1900 / 700, vsCampaign: expect.closeTo(1900 / (700 * 2.1)) }); // all four ads: 4200 from 2000
    expect(m.leftOut).toBe(1000);
    expect(matrix(list, "structure", "format", TAX).rows).toEqual(["comparison", OTHER_NEW]);
    expect(mixTable(list, "structure", { includeUnchecked: true }).map((r) => r.value)).toEqual(["comparison", OTHER_NEW, UNTAGGED]);
  });
  it("labels values", () => {
    expect([labelOf(TAX, "angle", "SCENT"), labelOf(TAX, "creator", "none"), labelOf(TAX, "profile", "none"), labelOf(TAX, "structure", UNTAGGED), labelOf(TAX, "level", "8")]).toEqual(["Scent", "Nobody on screen", "Nobody specific", "Not analysed", "8 · Wants our mechanism"]);
  });
  it("counts launches per week", () => {
    expect(weekOf("2026-12-13")).toBe("2026-12-07");
    const m = launchMix(list, "2026-12-07");
    expect(m.launched).toBe(4);
    expect(m.slices.angle).toEqual([{ value: "SCENT", count: 2 }, { value: "NONTOX", count: 1 }, { value: UNTAGGED, count: 1 }]);
  });
});

describe("review and names", () => {
  it("queues recorded, unchecked creatives and counts what 80% still needs", () => {
    expect(reviewQueue(list).map((t) => t.c.key)).toEqual(["v:b", "v:c"]);
    expect(reviewStatus(list)).toMatchObject({ spend: 2000, recordedShare: 0.5, checkedShare: 0.3, leftToTarget: 2 });
    expect(reviewStatus(list, 0.4).leftToTarget).toBe(1);
  });
  it("proposes names for recorded active ads only", () => {
    const sheet = renameSheet(list, (p) => p);
    expect(sheet.map((r) => r.newName)).toEqual([
      "C0001_GGK_SCENT-CANDLE_X_L8_COMPARISON_CREATOR_X_X-X_H1_NEW", "C0002_GGK_NONTOX_X_L8_X_CREATOR_X_X-X_H1_NEW", "C0003_GGK_SCENT_X_L8_COMPARISON_CREATOR_X_X-X_H1_NEW",
    ]);
  });
  it("collects proposed new values", () => {
    expect(newValues(STORED)).toEqual([{ field: "profile", value: "new:renter", count: 2 }, { field: "structure", value: "new:unboxing", count: 1 }]);
  });
});
