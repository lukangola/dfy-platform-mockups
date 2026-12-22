// server/lib/performance/metaAds.test.ts
import { describe, expect, it } from "vitest";
import { actionValue, adDayRows, adFact, adsResumeFrom, fallbackAd, isThrottle, lastFullDay, reachRows, reachWindows, type AdInsightRow, type MetaAd } from "./metaAds.js";
import { MetaApiError, usageFromHeaders } from "./meta.js";

const B = "brand-1", ACT = "act_1";

describe("actionValue", () => {
  it("takes the first action type that is present", () => {
    const list = [{ action_type: "omni_purchase", value: "4" }, { action_type: "purchase", value: "3" }];
    expect(actionValue(list, ["purchase", "omni_purchase"])).toBe(3);
    expect(actionValue(list, ["offsite_conversion.fb_pixel_purchase", "omni_purchase"])).toBe(4);
    expect(actionValue(undefined, ["purchase"])).toBe(0);
  });
});

describe("adDayRows", () => {
  const base: AdInsightRow = {
    ad_id: "a1", date_start: "2026-12-01", country: "ca", spend: "12.5", impressions: "1000",
    outbound_clicks: [{ action_type: "outbound_click", value: "20" }],
    actions: [
      { action_type: "purchase", value: "2" }, { action_type: "landing_page_view", value: "15" },
      { action_type: "add_to_cart", value: "5" }, { action_type: "video_view", value: "300" },
    ],
    action_values: [{ action_type: "purchase", value: "180.4" }],
    video_thruplay_watched_actions: [{ action_type: "video_view", value: "40" }],
  };
  it("maps one Meta row to one table row", () => {
    expect(adDayRows(B, ACT, [base])).toEqual([{
      brandId: B, platform: "META", accountId: ACT, adId: "a1", day: "2026-12-01", country: "CA",
      spend: "12.5000", impressions: 1000, outboundClicks: 20, landingPageViews: 15, addToCarts: 5,
      purchases: 2, purchaseValue: "180.4000", video3s: 300, thruplays: 40,
    }]);
  });
  it("sums rows that land on the same ad, day and country, and treats odd countries as unknown", () => {
    const rows = adDayRows(B, ACT, [{ ...base, country: "unknown" }, { ...base, country: "" }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].country).toBe("");
    expect(rows[0].spend).toBe("25.0000");
    expect(rows[0].purchases).toBe(4);
  });
  it("skips rows without an ad id, a day, or any delivery", () => {
    expect(adDayRows(B, ACT, [{ ...base, ad_id: undefined }, { date_start: "", ad_id: "a1" }, { ad_id: "a2", date_start: "2026-12-01", spend: "0", impressions: "0" }])).toEqual([]);
  });
});

describe("adFact", () => {
  const fb = { adName: "old name", adsetId: "s0", adsetName: "old set", campaignId: "c0", campaignName: "old campaign" };
  it("reads a video ad", () => {
    const ad: MetaAd = {
      id: "a1", name: "UGC_CB_1", created_time: "2026-04-27T10:00:00+0000", effective_status: "ACTIVE",
      adset: { id: "s1", name: "27/04_UGC_CB - Listicle" }, campaign: { id: "c1", name: "LVRG_CBO_GGK_CA" },
      creative: {
        video_id: "777", thumbnail_url: "https://cdn/t.jpg", url_tags: "tw_adid={{ad.id}}", effective_object_story_id: "1_2",
        object_story_spec: { video_data: { title: "POV you have HIGH standards", call_to_action: { value: { link: "https://www.shop.com/pages/11-reasons-why" } } } },
      },
    };
    expect(adFact(B, ACT, ad, fb)).toMatchObject({
      brandId: B, platform: "META", accountId: ACT, adId: "a1", adName: "UGC_CB_1", adsetId: "s1", adsetName: "27/04_UGC_CB - Listicle",
      campaignId: "c1", campaignName: "LVRG_CBO_GGK_CA", status: "ACTIVE", creativeKey: "v:777", mediaType: "video",
      thumbnailUrl: "https://cdn/t.jpg", link: "https://www.shop.com/pages/11-reasons-why", urlTags: "tw_adid={{ad.id}}", title: "POV you have HIGH standards",
    });
    expect(adFact(B, ACT, ad, fb).adCreatedAt?.toISOString()).toBe("2026-04-27T10:00:00.000Z");
  });
  it("reads an image ad built from an asset feed", () => {
    const ad: MetaAd = { id: "a2", name: "GGK_STATIC_7", creative: { image_url: "https://cdn/i.jpg", asset_feed_spec: { images: [{ hash: "abc" }], link_urls: [{ website_url: "https://shop.com/collections/all" }], titles: [{ text: "Up to 40% Off" }] } } };
    expect(adFact(B, ACT, ad, fb)).toMatchObject({ creativeKey: "i:abc", mediaType: "image", thumbnailUrl: "https://cdn/i.jpg", link: "https://shop.com/collections/all", title: "Up to 40% Off", adsetName: "old set", campaignName: "old campaign", status: null, urlTags: null });
  });
  it("falls back to the post id, then the ad id", () => {
    expect(adFact(B, ACT, { id: "a3", creative: { effective_object_story_id: "9_9" } }, fb)).toMatchObject({ creativeKey: "s:9_9", mediaType: "other", adName: "old name" });
    expect(adFact(B, ACT, { id: "a4" }, fb)).toMatchObject({ creativeKey: "a:a4", mediaType: "other" });
  });
});

describe("fallbackAd", () => {
  it("builds a minimal row for an ad Meta no longer lists", () => {
    expect(fallbackAd(B, ACT, { ad_id: "a9", ad_name: "Gone", adset_id: "s9", adset_name: "Set", campaign_id: "c9", campaign_name: "Camp", date_start: "2026-12-01" }))
      .toMatchObject({ adId: "a9", adName: "Gone", adsetName: "Set", campaignName: "Camp", status: null, creativeKey: "a:a9", mediaType: "other", link: null });
  });
});

describe("isThrottle", () => {
  it("knows Meta's too-many-calls answers", () => {
    expect(isThrottle(new MetaApiError("Meta API: There have been too many calls to this ad-account.", 80004))).toBe(true);
    expect(isThrottle(new MetaApiError("x", 17))).toBe(true);
    expect(isThrottle(new Error("Meta API: There have been too many calls to this ad-account. Wait a bit"))).toBe(true);
  });
  it("leaves other errors alone", () => {
    expect(isThrottle(new MetaApiError("Meta API: Invalid parameter", 100))).toBe(false);
    expect(isThrottle(new Error("connection reset"))).toBe(false);
  });
});

describe("usageFromHeaders", () => {
  it("takes the highest share across use cases and the account header", () => {
    const buc = JSON.stringify({ "123": [{ type: "ads_insights", call_count: 12, total_cputime: 55, total_time: 30, estimated_time_to_regain_access: 0 }, { type: "ads_management", call_count: 3, total_cputime: 1, total_time: 2, estimated_time_to_regain_access: 7 }] });
    expect(usageFromHeaders(buc, JSON.stringify({ acc_id_util_pct: 9.5, reset_time_duration: 0 }), "123")).toEqual({ pct: 55, regainMinutes: 7 });
  });
  it("ignores other accounts and broken headers", () => {
    expect(usageFromHeaders(JSON.stringify({ "999": [{ call_count: 90 }] }), null, "123")).toBeNull();
    expect(usageFromHeaders("{not json", "also not", "123")).toBeNull();
    expect(usageFromHeaders(null, JSON.stringify({ acc_id_util_pct: 20, reset_time_duration: 120 }), "123")).toEqual({ pct: 20, regainMinutes: 2 });
  });
});

describe("adsResumeFrom", () => {
  const to = new Date("2026-12-10T12:00:00Z");
  const day = (d: Date) => d.toISOString().slice(0, 10);
  it("starts 180 days back on the first run", () => {
    expect(day(adsResumeFrom(null, to))).toBe("2026-06-13");
  });
  it("continues the day after the last day while backfilling", () => {
    expect(day(adsResumeFrom("2026-10-28", to))).toBe("2026-10-29");
  });
  it("re-reads the last 3 days once caught up", () => {
    expect(day(adsResumeFrom("2026-12-10", to))).toBe("2026-12-07");
    expect(day(adsResumeFrom("2026-12-08", to))).toBe("2026-12-07");
  });
  it("never goes past the 180-day floor", () => {
    expect(day(adsResumeFrom("2025-01-01", to))).toBe("2026-06-13");
  });
});

describe("reach windows", () => {
  const days = (from: string, n: number) => new Set(Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10)));
  it("reads yesterday's window first, then missing Sundays, newest first", () => {
    const spend = days("2026-11-01", 49);
    expect(reachWindows(new Set(), spend, "2026-12-19", 2)).toEqual(["2026-12-19", "2026-12-13", "2026-12-06"]);
    expect(reachWindows(new Set(["2026-12-19", "2026-12-13"]), spend, "2026-12-19", 1)).toEqual(["2026-12-06"]);
    expect(reachWindows(new Set(), spend, "2026-12-13", 1)).toEqual(["2026-12-13", "2026-12-06"]); // yesterday was a Sunday
  });
  it("does not ask for weeks without spend", () => {
    expect(reachWindows(new Set(), days("2026-12-01", 2), "2026-12-19", 5)).toEqual(["2026-12-06"]);
  });
  it("ends on the last full day in the shop's zone", () => {
    const now = new Date("2026-12-20T03:00:00Z"); // still the 19th in Toronto
    expect([lastFullDay(now, "America/Toronto"), lastFullDay(now, null)]).toEqual(["2026-12-18", "2026-12-19"]);
  });
  it("keeps ads that spent and reached someone", () => {
    const rows = reachRows("b", "act_1", "2026-12-19", [{ ad_id: "1", spend: "10.5", impressions: "130", reach: "100" }, { ad_id: "2", spend: "0", impressions: "1", reach: "1" }, { ad_id: "3", spend: "5" }]);
    expect(rows).toEqual([{ brandId: "b", platform: "META", accountId: "act_1", adId: "1", day: "2026-12-19", spend: "10.5000", impressions: 130, reach: 100 }]);
  });
});
