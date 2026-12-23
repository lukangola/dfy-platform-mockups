// server/lib/performance/iterationBrief.test.ts
import { describe, expect, it } from "vitest";
import { normalizeRecord } from "../../../shared/performance/adRecord.js";
import { NO_FILTER, buildCreatives, type CreativesResponse } from "../../../shared/performance/creatives.js";
import { normalizeTaxonomy, tagCreatives, type CreativeDetail, type StoredCreativeTags } from "../../../shared/performance/creativeTags.js";
import { briefMessage, changeLabel, type BriefMaterial } from "./iterationBrief.js";

const TAX = normalizeTaxonomy({
  angles: [{ code: "NONTOX", label: "Nontoxic", definition: "Safe ingredients are the reason to buy", subAngles: [{ code: "CLEANS", label: "and it still cleans" }] }],
  profiles: [{ code: "HOMEPROUD", label: "Home-proud woman" }, { code: "PARENT", label: "Parent of babies or toddlers", definition: "Washes for small children" }],
});
const record = normalizeRecord({
  summary: "A creator washes towels with one scoop.", who: { awareness_level: 6 }, how: { script_structure: "head_to_head_test", visual_format: "creator_to_camera" },
  craft: { hook: { spoken: "Can you believe this is all the detergent you need?", on_screen: "ONE scoop", visual: "A hand holds a scoop" } },
  evidence: { "who.awareness_level": "\"I tried every clean detergent\", 0:05" },
});
const tags: Record<string, StoredCreativeTags> = {
  "v:1": { creativeKey: "v:1", code: "C0397", hookLine: "Can you believe this is all the detergent you need?", record, recordAt: null, basis: "video", mapped: { angle: "NONTOX", subAngle: "CLEANS", profile: "HOMEPROUD" }, manual: {}, checkedAt: null, mediaNote: null },
};
const res = {
  currency: "CAD", timezone: null, from: "2026-12-01", to: "2026-12-30", regions: [], products: [{ key: "LAUNDRY", label: "Laundry" }], ladder: [], coverage: null, tags, budgetRose: [],
  reach: { "c|v:1": { day: "2026-12-27", impressions: 191, reach: 100 } }, taxonomy: { status: "confirmed", taxonomy: TAX, proposedAt: null, confirmedAt: null },
  ads: ["v:1", "v:2"].map((k) => ({ adId: k, accountId: "a", adName: k === "v:1" ? "Hook 1" : "Other", adsetName: "s", campaignId: "c", campaignName: "c", status: "ACTIVE", createdAt: null, creativeKey: k, mediaType: "video", thumbnailUrl: null, link: null, title: null, hasUrlTags: false, productLine: "LAUNDRY" })),
  rows: [{ adId: "v:1", spend: 4000, value: 6000 }, { adId: "v:2", spend: 6000, value: 14000 }].map((r) => ({ ...r, region: "CA", impressions: 100000, outboundClicks: 1000, lpv: 800, atc: 0, purchases: 40, v3s: 30000, thruplays: 6000, s7: 0, v7: 0, sp7: 0, vp7: 0, lifeSpend: r.spend, firstDay: "2026-12-01" })),
} as unknown as CreativesResponse;
const built = buildCreatives(res, NO_FILTER, TAX);
const t = tagCreatives(built.all, tags, TAX).find((x) => x.c.key === "v:1")!;
const detail: CreativeDetail = { creativeKey: "v:1", code: "C0397", basis: "video", recordAt: null, mediaNote: null, record, transcript: "[0:00] Can you believe this is all the detergent you need?", adCopy: null, page: "shop.com/pages/laundry", mapped: tags["v:1"].mapped };
const material = (request: BriefMaterial["request"]): BriefMaterial => ({ request, brand: "Guests on Earth", product: "Laundry", currency: "CAD", t, detail, base: built.rates, from: "2026-12-01", to: "2026-12-30", tax: TAX, products: res.products });

describe("changeLabel", () => {
  it("names the field with both values, or the hook set", () => {
    expect(changeLabel(material({ key: "v:1", kind: "gap", field: "profile", value: "PARENT" }))).toBe("Customer profile: Home-proud woman → Parent of babies or toddlers");
    expect(changeLabel(material({ key: "v:1", kind: "gap", field: "level", value: "8" }))).toBe("Awareness level: 6 · Knows the generic fixes → 8 · Wants our mechanism");
    expect(changeLabel(material({ key: "v:1", kind: "hooks" }))).toBe("New hooks, same body");
  });
});

describe("briefMessage", () => {
  it("gives Claude the change, the record with evidence, the numbers and the speech", () => {
    const text = briefMessage(material({ key: "v:1", kind: "gap", field: "profile", value: "PARENT" }));
    expect(text).toContain("Brand: Guests on Earth. Product line: Laundry.");
    expect(text).toContain("TASK: gap.");
    expect(text).toContain("CHANGE: Customer profile: Home-proud woman → Parent of babies or toddlers.");
    expect(text).toContain("The new value: Parent of babies or toddlers (Washes for small children).");
    expect(text).toContain('THE AD: C0397 "Hook 1" (video). Label:');
    expect(text).toContain("- Angle: Nontoxic (Safe ingredients are the reason to buy)");
    expect(text).toContain('- Awareness level: level 6 · Knows the generic fixes [evidence: "I tried every clean detergent", 0:05]');
    expect(text).toContain("40% of its campaign's spend; 7-day frequency 1.91; Meta ROAS 1.50 against the campaign's 2.00");
    expect(text).toContain("<speech>\n[0:00] Can you believe this is all the detergent you need?\n</speech>");
    expect(text).toContain("LANDING PAGE shop.com/pages/laundry");
    expect(text).not.toMatch(/https?:\/\//); // no media or tracking links
  });
  it("asks for a hook set with the frequency as the reason", () => {
    const text = briefMessage(material({ key: "v:1", kind: "hooks" }));
    expect(text).toContain("TASK: hooks. This ad carries 40% of its campaign's spend at a 7-day frequency of 1.91 (the brand's limit is 1.3)");
    expect(text).not.toContain("CHANGE:");
  });
});
