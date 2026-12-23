// shared/performance/creatives.test.ts
import { describe, expect, it } from "vitest";
import {
  NO_FILTER, budgetRises, buildCreatives, outcomeOf, pickReach, dayDiff, isPromo, ladderBy, ladderCounts, landingPage, landingPages, overview, pageType,
  recentTests, testStatus, type CreativeAd, type CreativeRow, type CreativesResponse,
} from "./creatives.js";

describe("isPromo", () => {
  it("is true when campaign, ad set or ad name carries a promo word", () => {
    expect(isPromo({ campaignName: "LVRG_CBO_PROMO_CA", adsetName: "x", adName: "y" })).toBe(true);
    expect(isPromo({ campaignName: "LVRG_CBO_GGK_CA", adsetName: "2026 05/11_HOLIDAY STATIC GGK", adName: "GGK_STATIC_7" })).toBe(true);
    expect(isPromo({ campaignName: "c", adsetName: "a", adName: "Black Friday teaser" })).toBe(true);
  });
  it("is false for evergreen names, and 'Sales Page Test' is not a sale", () => {
    expect(isPromo({ campaignName: "LVRG_CBO_GGK_CA", adsetName: "22/11 - Sales Page Test", adName: "UGC_CB_1" })).toBe(false);
  });
});

describe("landingPage", () => {
  it("keeps host and path, drops protocol, www, query and trailing slash", () => {
    expect(landingPage("https://www.guestsonearth.com/pages/11-reasons-why/?utm_source=fb")).toBe("guestsonearth.com/pages/11-reasons-why");
    expect(landingPage("guestsonearth.com/collections/all-products")).toBe("guestsonearth.com/collections/all-products");
    expect(landingPage("https://www.guestsonearth.com/")).toBe("guestsonearth.com");
  });
  it("is null without a link", () => {
    expect(landingPage(null)).toBeNull();
    expect(landingPage("  ")).toBeNull();
  });
});

describe("pageType", () => {
  it("names the kind of page from its path", () => {
    expect(pageType("guestsonearth.com/collections/all-products")).toBe("Collection");
    expect(pageType("guestsonearth.com/products/great-guest-kit")).toBe("Product page");
    expect(pageType("guestsonearth.com/pages/11-reasons-why-laundry")).toBe("Listicle");
    expect(pageType("guestsonearth.com/pages/great-guest-kit-holiday-offer")).toBe("Page");
    expect(pageType("guestsonearth.com")).toBe("Home");
  });
});

describe("dayDiff", () => {
  it("counts whole days between two dates", () => {
    expect(dayDiff("2026-11-10", "2026-12-10")).toBe(30);
    expect(dayDiff("2026-12-10", "2026-12-10")).toBe(0);
  });
});

const ad = (over: Partial<CreativeAd> & { adId: string; creativeKey: string }): CreativeAd => ({
  accountId: "act_1", adName: over.adId, adsetName: "27/04_UGC_CB - Listicle", campaignId: "c1", campaignName: "LVRG_CBO_GGK_CA",
  status: "ACTIVE", createdAt: null, mediaType: "video", thumbnailUrl: null, link: "https://www.shop.com/pages/11-reasons-why", title: null,
  hasUrlTags: false, productLine: "GGK", ...over,
});
const row = (over: Partial<CreativeRow> & { adId: string }): CreativeRow => ({
  region: "CA", spend: 0, impressions: 0, outboundClicks: 0, lpv: 0, atc: 0, purchases: 0, value: 0, v3s: 0, thruplays: 0,
  s7: 0, v7: 0, sp7: 0, vp7: 0, lifeSpend: 0, firstDay: "2026-10-01", ...over,
});

/** Two ads share video v:1 (CA and US), one static runs a holiday promo, one video launched 5 days ago. */
const RES: CreativesResponse = {
  currency: "CAD", timezone: "America/Toronto", from: "2026-11-11", to: "2026-12-10",
  regions: [{ key: "CA", label: "Canada", flag: "🇨🇦" }, { key: "US", label: "USA", flag: "🇺🇸" }],
  products: [{ key: "GGK", label: "GGK" }, { key: "LDR", label: "Laundry" }],
  ladder: [500, 1000, 5000, 10000], coverage: { from: "2026-06-14", to: "2026-12-10" },
  tags: {}, budgetRose: ["c1|v:1"], reach: { "c1|v:1": { day: "2026-12-09", impressions: 20000, reach: 16000 }, "c2|v:1": { day: "2026-12-09", impressions: 9000, reach: 1000 } }, taxonomy: { status: "none", taxonomy: { angles: [], icps: [], formats: [], styles: [], creators: [] }, proposedAt: null, confirmedAt: null },
  ads: [
    ad({ adId: "a1", creativeKey: "v:1", adName: "UGC_CB_1" }),
    ad({ adId: "a2", creativeKey: "v:1", adName: "UGC_CB_1 – Copy", campaignId: "c2", campaignName: "LVRG_CBO_GGK_US", status: "PAUSED", hasUrlTags: true }),
    ad({ adId: "a3", creativeKey: "i:9", adName: "GGK_STATIC_7", mediaType: "image", adsetName: "2026 05/11_HOLIDAY STATIC GGK", link: "https://www.shop.com/collections/the-holiday-sale", productLine: "GGK" }),
    ad({ adId: "a4", creativeKey: "v:2", adName: "Hook 1", adsetName: "05/12_MINIVSL_SCRIPT20", campaignId: "c3", campaignName: "LVRG_CBO_LAUNDRY_CA", productLine: "LDR", link: null }),
  ],
  rows: [
    row({ adId: "a1", region: "CA", spend: 6000, impressions: 100000, outboundClicks: 1500, lpv: 1200, purchases: 60, value: 12000, v3s: 30000, thruplays: 6000, s7: 1000, v7: 1500, sp7: 2000, vp7: 5000, lifeSpend: 12000 }),
    row({ adId: "a2", region: "US", spend: 2000, impressions: 50000, outboundClicks: 500, lpv: 400, purchases: 10, value: 2000, v3s: 10000, thruplays: 1000, lifeSpend: 2000, firstDay: "2026-11-20" }),
    row({ adId: "a3", region: "CA", spend: 1500, impressions: 30000, outboundClicks: 600, lpv: 500, purchases: 40, value: 6000, lifeSpend: 1500, firstDay: "2026-11-05" }),
    row({ adId: "a4", region: "CA", spend: 500, impressions: 20000, outboundClicks: 200, lpv: 150, purchases: 5, value: 1500, v3s: 4000, thruplays: 400, s7: 500, v7: 1500, lifeSpend: 500, firstDay: "2026-12-05" }),
  ],
};

describe("buildCreatives", () => {
  it("groups ads that share a media file and sorts by spend", () => {
    const b = buildCreatives(RES, NO_FILTER);
    expect(b.creatives.map((c) => c.key)).toEqual(["v:1", "i:9", "v:2"]);
    const top = b.creatives[0];
    expect(top.name).toBe("UGC_CB_1");
    expect(top.nameCount).toBe(2);
    expect(top.ads).toHaveLength(2);
    expect(top.totals.spend).toBe(8000);
    expect(top.share).toBeCloseTo(0.8);
    expect(top.rates.roas).toBeCloseTo(1.75);
    expect(top.rates.cpa).toBeCloseTo(8000 / 70);
    expect(top.rates.hookRate).toBeCloseTo(40000 / 150000);
    expect(top.rates.holdRate).toBeCloseTo(7000 / 40000);
    expect(top.active).toBe(true);
    expect(top.firstDay).toBe("2026-10-01");
    expect(top.ageDays).toBe(70);
    expect(top.lifeSpend).toBe(14000);
    expect(top.roas7).toBeCloseTo(1.5);
    expect(top.roasPrev7).toBeCloseTo(2.5);
    expect(b.totals.spend).toBe(10000);
  });
  it("leaves hook rate empty for statics", () => {
    const stat = buildCreatives(RES, NO_FILTER).creatives.find((c) => c.key === "i:9")!;
    expect(stat.rates.hookRate).toBeNull();
    expect(stat.promo).toBe(true);
  });
  it("filters by region, product line, campaign, offer, status and minimum spend", () => {
    expect(buildCreatives(RES, { ...NO_FILTER, region: "US" }).creatives.map((c) => c.key)).toEqual(["v:1"]);
    expect(buildCreatives(RES, { ...NO_FILTER, region: "US" }).totals.spend).toBe(2000);
    expect(buildCreatives(RES, { ...NO_FILTER, productLine: "LDR" }).creatives.map((c) => c.key)).toEqual(["v:2"]);
    expect(buildCreatives(RES, { ...NO_FILTER, campaignId: "c2" }).creatives[0].totals.spend).toBe(2000);
    expect(buildCreatives(RES, { ...NO_FILTER, offer: "evergreen" }).creatives.map((c) => c.key)).toEqual(["v:1", "v:2"]);
    expect(buildCreatives(RES, { ...NO_FILTER, offer: "promo" }).creatives.map((c) => c.key)).toEqual(["i:9"]);
    expect(buildCreatives(RES, { ...NO_FILTER, activeOnly: true }).creatives[0].totals.spend).toBe(6000);
    const min = buildCreatives(RES, { ...NO_FILTER, minSpend: 1000 });
    expect(min.creatives.map((c) => c.key)).toEqual(["v:1", "i:9"]);
    expect(min.totals.spend).toBe(10000); // shares stay relative to everything that matched the other filters
  });
});

describe("ROAS vs. campaign", () => {
  // campaign c1 holds a1 (6000 → 12000) and a3 (1500 → 6000): 2.40x on average
  it("compares with what the campaigns bring on average", () => {
    const b = buildCreatives(RES, NO_FILTER);
    const by = Object.fromEntries(b.creatives.map((c) => [c.key, c.rates.vsCampaign]));
    expect(by["v:1"]).toBeCloseTo(14000 / (6000 * 2.4 + 2000 * 1)); // a1 against c1, a2 is alone in c2
    expect(by["i:9"]).toBeCloseTo(4 / 2.4);
    expect(b.rates.vsCampaign).toBeCloseTo(1); // everything together is the average
  });
  it("takes the campaign whole, whatever else is filtered, but only in the chosen country", () => {
    expect(buildCreatives(RES, { ...NO_FILTER, offer: "promo" }).rates.vsCampaign).toBeCloseTo(4 / 2.4);
    expect(buildCreatives(RES, { ...NO_FILTER, region: "US" }).rates.vsCampaign).toBeCloseTo(1);
  });
});

describe("outcome labels", () => {
  const base = { share: 0.25, frequency: 1.3, roas: 2, campaignRoas: 2, spend: 5000, ageDays: 30 };
  it("with a winner's share, frequency decides and ROAS does not", () => {
    expect(outcomeOf(base)).toBe("breakthrough");
    expect(outcomeOf({ ...base, roas: 0.5 })).toBe("breakthrough");
    expect(outcomeOf({ ...base, frequency: 1.31, roas: 9 })).toBe("warm_spender");
    expect(outcomeOf({ ...base, frequency: null })).toBe("spend_winner");
    expect(outcomeOf({ ...base, share: 0.17, frequency: 1.18 })).toBe("breakthrough"); // the default limit is 15%
    expect(outcomeOf({ ...base, share: 0.12 }, { winnerShare: 0.1 })).toBe("breakthrough");
    expect(outcomeOf({ ...base, share: 0.17 }, { winnerShare: 0.2 })).toBe("kpi_winner");
    expect(outcomeOf({ ...base, frequency: 1.5 }, { maxFrequency: 1.5 })).toBe("breakthrough");
  });
  it("below that share, ROAS against the campaign decides: low frequency alone proves nothing", () => {
    expect(outcomeOf({ ...base, share: 0.14, frequency: 1 })).toBe("kpi_winner");
    expect(outcomeOf({ ...base, share: 0.14, frequency: 1, roas: 1.9 })).toBe("loser");
    expect(outcomeOf({ ...base, share: 0.14, roas: null })).toBe("loser");
  });
  it("take the frequency of the last week the ad ran normally", () => {
    const w = (creativeKey: string, day: string, spend: number, impressions: number, reach: number) => ({ campaignId: "c", creativeKey, day, spend, impressions, reach });
    const spent = new Map([["c|a", 4000], ["c|b", 4000]]);
    const rows = [w("a", "2026-12-06", 1000, 300, 200), w("a", "2026-12-13", 1000, 250, 200), w("b", "2026-12-06", 1000, 300, 100), w("b", "2026-12-13", 100, 10, 10), w("gone", "2026-12-13", 100, 10, 10)];
    expect(pickReach(rows, spent, 28)).toEqual({
      "c|a": { day: "2026-12-13", impressions: 250, reach: 200 },
      "c|b": { day: "2026-12-06", impressions: 300, reach: 100 }, // paused after the first day of the last week
    });
  });
  it("wait for 7 days and 1,000 of spend", () => {
    expect(outcomeOf({ ...base, ageDays: 6 })).toBe("too_early");
    expect(outcomeOf({ ...base, spend: 999 })).toBe("too_early");
    expect(outcomeOf({ ...base, roas: 0, campaignRoas: 0 })).toBe("too_early"); // a campaign without purchases proves nothing
  });
  it("come from the campaign where the creative spent the most", () => {
    const [v1, i9, v2] = buildCreatives(RES, NO_FILTER).creatives;
    expect(v1.campaign).toMatchObject({ id: "c1", share: 0.8, roas: 2, campaignRoas: 2.4, budgetRose: true, frequency: 1.25 }); // of c1 only
    expect([v1.outcome, i9.outcome, v2.outcome]).toEqual(["breakthrough", "spend_winner", "too_early"]);
    expect([v1.rates.frequency, i9.rates.frequency, buildCreatives(RES, NO_FILTER).rates.frequency]).toEqual([1.25, null, 1.25]);
    expect(i9.campaign.budgetRose).toBe(false);
  });
  it("see a budget rise only in weeks the creative carried the campaign", () => {
    const w = (campaignId: string, creativeKey: string, week: number, spend: number) => ({ campaignId, creativeKey, week, spend });
    const rows = [w("c", "big", 0, 60), w("c", "small", 0, 10), w("c", "big", 1, 50), w("c", "old", 2, 49), w("flat", "x", 0, 100), w("flat", "x", 1, 95), w("new", "y", 0, 100)];
    expect(budgetRises(rows, 0.2, 1)).toEqual(["c|big"]);
    expect(budgetRises([w("c", "a", 1, 60), w("c", "a", 2, 10)], 0.2, 1)).toEqual([]); // that week is outside the range
  });
});

describe("overview", () => {
  it("sums the account and counts launches inside the range", () => {
    const b = buildCreatives(RES, NO_FILTER);
    const o = overview(b, RES);
    expect(o.spend).toBe(10000);
    expect(o.roas).toBeCloseTo(2.15);
    expect(o.cpa).toBeCloseTo(10000 / 115);
    expect(o.creatives).toBe(3);
    expect(o.activeCreatives).toBe(3);
    expect(o.launched).toBe(1); // only v:2 first spent inside 11 Nov – 10 Dec (v:1 started 1 Oct, i:9 on 5 Nov)
    expect(o.top5Share).toBe(1);
    expect(o.noUrlTagsShare).toBeCloseTo(0.8);
  });
});

describe("recent tests and ladder", () => {
  const b = buildCreatives(RES, NO_FILTER);
  it("picks creatives whose first spend is inside the last N days", () => {
    expect(recentTests(b.creatives, RES.to, 7).map((c) => c.key)).toEqual(["v:2"]);
    expect(recentTests(b.creatives, RES.to, 40).map((c) => c.key)).toEqual(["i:9", "v:2"]);
  });
  it("counts how many passed each spend level since launch", () => {
    const l = ladderCounts(recentTests(b.creatives, RES.to, 90), RES.ladder);
    expect(l.launched).toBe(3);
    expect(l.steps.map((s) => s.count)).toEqual([3, 2, 1, 1]);
    expect(l.steps[1].share).toBeCloseTo(2 / 3);
    expect(ladderCounts([], RES.ladder).steps[0].share).toBeNull();
    const split = ladderBy(recentTests(b.creatives, RES.to, 90), RES.ladder, (c) => c.mediaType);
    expect(split.reduce((s, x) => s + x.ladder.launched, 0)).toBe(l.launched);
  });
  it("gives each test a status", () => {
    const by = (k: string) => b.creatives.find((c) => c.key === k)!;
    expect(testStatus(by("v:1"), RES.ladder)).toBe("Testing"); // passed the top level but under its campaigns' average
    expect(testStatus({ ...by("v:1"), rates: { ...by("v:1").rates, vsCampaign: 1.2 } }, RES.ladder)).toBe("Scaling");
    expect(testStatus(by("i:9"), RES.ladder)).toBe("Promising");
    expect(testStatus({ ...by("i:9"), totals: { ...by("i:9").totals, purchases: 2 } }, RES.ladder)).toBe("Testing"); // two purchases say nothing yet
    expect(testStatus({ ...by("v:2"), active: false }, RES.ladder)).toBe("Stopped");
    expect(testStatus({ ...by("v:2"), lifeSpend: 40, ageDays: 6 }, RES.ladder)).toBe("Not picked up");
  });
});

describe("landingPages", () => {
  it("sums ads per landing page and keeps ads without a link visible", () => {
    const p = landingPages(RES, NO_FILTER);
    expect(p.map((x) => x.page)).toEqual(["shop.com/pages/11-reasons-why", "shop.com/collections/the-holiday-sale", "(no link)"]);
    expect(p[0].ads).toBe(2);
    expect(p[0].creatives).toBe(1);
    expect(p[0].type).toBe("Listicle");
    expect(p[0].share).toBeCloseTo(0.8);
    expect(p[0].rates.cvr).toBeCloseTo(70 / 1600);
    expect(p[0].rates.lpvRate).toBeCloseTo(1600 / 2000);
    expect(p[1].type).toBe("Collection");
    expect(p[2].type).toBe("Other");
  });
});

describe("review fixes", () => {
  it("counts impressions of non-image ads in the hook base (a post with video views must not inflate it)", () => {
    const res: CreativesResponse = {
      ...RES,
      ads: [ad({ adId: "v", creativeKey: "v:9" }), ad({ adId: "p", creativeKey: "s:9", mediaType: "other" })],
      rows: [row({ adId: "v", spend: 10, impressions: 1000, v3s: 250 }), row({ adId: "p", spend: 10, impressions: 1000, v3s: 300 })],
    };
    expect(buildCreatives(res, NO_FILTER).rates.hookRate).toBeCloseTo(0.275);
  });
  it("keeps first day, lifetime spend and trend from ads that did not spend in the range", () => {
    const res: CreativesResponse = {
      ...RES,
      ads: [ad({ adId: "old", creativeKey: "v:7" }), ad({ adId: "new", creativeKey: "v:7" })],
      rows: [
        row({ adId: "old", spend: 0, lifeSpend: 9000, firstDay: "2026-08-01", sp7: 300, vp7: 600 }),
        row({ adId: "new", spend: 800, value: 1600, lifeSpend: 800, firstDay: "2026-12-06", s7: 800, v7: 1600 }),
      ],
    };
    const c = buildCreatives(res, NO_FILTER).creatives[0];
    expect(c.firstDay).toBe("2026-08-01");
    expect(c.lifeSpend).toBe(9800);
    expect(c.spendPrev7).toBe(300);
    expect(c.ads).toHaveLength(2);
    expect(recentTests(buildCreatives(res, NO_FILTER).all, res.to, 30)).toHaveLength(0);
  });
  it("drops creatives with no spend in the range", () => {
    const res: CreativesResponse = { ...RES, ads: [ad({ adId: "x", creativeKey: "v:8" })], rows: [row({ adId: "x", spend: 0, lifeSpend: 500 })] };
    expect(buildCreatives(res, NO_FILTER).all).toHaveLength(0);
  });
  it("hides small creatives from the table but not from counts", () => {
    const b = buildCreatives(RES, { ...NO_FILTER, minSpend: 1000 });
    expect(b.creatives).toHaveLength(2);
    expect(b.all).toHaveLength(3);
    expect(overview(b, RES).creatives).toBe(3);
  });
});
