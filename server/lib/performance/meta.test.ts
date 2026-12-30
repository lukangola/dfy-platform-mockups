// server/lib/performance/meta.test.ts
import { describe, expect, it } from "vitest";
import { campaignFilter, hoursReplaceFrom, keptHourFactors, type CampaignDayRow } from "./meta";

const meta = (excludeTraffic: boolean) => ({ meta: { token: "t", accounts: [], excludeTraffic, syncedExcludeTraffic: false } });

describe("campaignFilter", () => {
  it("is absent when the brand excludes nothing", () => {
    expect(campaignFilter(meta(false))).toBeNull();
    expect(campaignFilter(meta(false), true)).toBeNull();
  });
  it("leaves both names of the Traffic objective out", () => {
    expect(JSON.parse(campaignFilter(meta(true))!)).toEqual([{ field: "campaign.objective", operator: "NOT_IN", value: ["LINK_CLICKS", "OUTCOME_TRAFFIC"] }]);
  });
  it("can ask for only the excluded campaigns", () => {
    expect(JSON.parse(campaignFilter(meta(true), true)!)[0].operator).toBe("IN");
  });
});

describe("hoursReplaceFrom", () => {
  const safe = "2025-12-30";
  it("replaces the whole window when it is younger than a year", () => {
    expect(hoursReplaceFrom("2026-12-27", null, false, safe)).toBe("2026-12-27");
    expect(hoursReplaceFrom("2026-12-27", "2026-12-28", false, safe)).toBe("2026-12-27");
  });
  it("keeps old hours Meta no longer answers for", () => {
    // nothing came back for an old window: nothing in it is replaced before the safe day
    expect(hoursReplaceFrom("2025-01-01", null, false, safe)).toBe(safe);
    // Meta's first hourly day lies inside the window: older stored hours stay
    expect(hoursReplaceFrom("2025-11-01", "2025-11-30", false, safe)).toBe("2025-11-30");
  });
  it("replaces whole windows once an earlier chunk had rows", () => {
    expect(hoursReplaceFrom("2025-12-01", null, true, safe)).toBe("2025-12-01");
  });
});

describe("keptHourFactors", () => {
  const day = (d: string, spend: number): CampaignDayRow => ({
    brandId: "b", platform: "META", accountId: "act_1", campaignId: `c${spend}`, campaignName: "x", day: d,
    dayStart: new Date(`${d}T08:00:00Z`), dayEnd: new Date(new Date(`${d}T08:00:00Z`).getTime() + 86_400_000), country: "US", spend: spend.toFixed(4), productLine: "",
  });
  it("scales a day's stored spend to the campaign days read for it", () => {
    const out = keptHourFactors([{ dayStart: new Date("2025-11-10T08:00:00Z"), spend: 1000 }], [day("2025-11-10", 600), day("2025-11-10", 300)]);
    expect(out).toHaveLength(1);
    expect(out[0].factor).toBeCloseTo(0.9);
    expect(out[0].dayEnd.toISOString()).toBe("2025-11-11T08:00:00.000Z");
  });
  it("leaves days alone that already match, or have no spend on one side", () => {
    expect(keptHourFactors([{ dayStart: new Date("2025-11-10T08:00:00Z"), spend: 1000 }], [day("2025-11-10", 999)])).toEqual([]);
    expect(keptHourFactors([{ dayStart: new Date("2025-11-10T08:00:00Z"), spend: 0 }], [day("2025-11-10", 500)])).toEqual([]);
    expect(keptHourFactors([{ dayStart: new Date("2025-11-11T08:00:00Z"), spend: 700 }], [day("2025-11-10", 500)])).toEqual([]);
  });
});
