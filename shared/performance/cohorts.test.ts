// shared/performance/cohorts.test.ts
import { describe, expect, it } from "vitest";
import {
  MULTI_GROUP, PROGRESSION_MIN_CUSTOMERS, averageProgression, cohortEndMs, cohortProgression, curve, eligible, groupSummary, selectCohorts, tableRow,
  type CohortGroupCell, type CohortRow,
} from "./cohorts";

const TZ = "UTC";
const NOW = Date.UTC(2026, 3, 1); // 1 Apr 2026

const cell = (customers: number, gp: number[], steps: number[], netSales = 0, estimatedNetSales = 0): CohortGroupCell => ({
  customers,
  gp: { "0": gp[0], "30": gp[1], "60": gp[2], "90": gp[3], "180": gp[4], "365": gp[5] },
  steps, netSales, estimatedNetSales,
});

const JAN: CohortRow = {
  month: "2025-01", spend: 1000, customers: 10,
  byGroup: {
    GGK: cell(6, [120, 120, 180, 240, 360, 600], [120, 180, 240, 300, 360, 420, 480, 540, 600, 600, 600, 600], 2000, 500),
    [MULTI_GROUP]: cell(4, [160, 240, 320, 400, 440, 520], [240, 320, 400, 400, 440, 460, 480, 500, 510, 515, 520, 520], 1500, 0),
  },
};
const FEB: CohortRow = {
  month: "2025-02", spend: 600, customers: 4,
  byGroup: { GGK: cell(4, [80, 80, 120, 160, 240, 400], [80, 120, 160, 200, 240, 280, 320, 360, 400, 400, 400, 400], 1000, 0) },
};

describe("eligibility", () => {
  it("a cohort month ends at the start of the next month", () => {
    expect(cohortEndMs("2025-12", TZ)).toBe(Date.UTC(2026, 0, 1));
    expect(cohortEndMs("2025-01", TZ)).toBe(Date.UTC(2025, 1, 1));
  });
  it("follows DST in the shop's zone", () => {
    expect(cohortEndMs("2026-02", "America/Toronto")).toBe(Date.UTC(2026, 2, 1, 5));  // EST, UTC-5
    expect(cohortEndMs("2026-10", "America/Toronto")).toBe(Date.UTC(2026, 10, 1, 4)); // EDT until 1 Nov, UTC-4
  });
  it("is eligible for day N once month end + N days has passed", () => {
    expect(eligible("2025-12", 90, NOW, TZ)).toBe(true);   // 1 Jan + 90 d = 1 Apr
    expect(eligible("2025-12", 180, NOW, TZ)).toBe(false);
    expect(eligible("2025-02", 365, NOW, TZ)).toBe(true);  // 1 Mar 2025 + 365 d = 1 Mar 2026
  });
});

describe("selectCohorts", () => {
  it("uses the shop's local month at the boundary", () => {
    const tor = "America/Toronto";
    const now = Date.UTC(2026, 3, 1, 2); // 1 Apr 02:00 UTC = 31 Mar 22:00 Toronto
    const rows = [{ ...JAN, month: "2026-03" }, { ...JAN, month: "2026-04" }];
    expect(selectCohorts(rows, 1, now, tor).map((r) => r.month)).toEqual(["2026-03"]);
  });
  it("crosses a year boundary", () => {
    const now = Date.UTC(2026, 1, 10); // Feb 2026, 4 months = Nov, Dec, Jan, Feb
    const rows = ["2025-10", "2025-11", "2026-02"].map((m) => ({ ...JAN, month: m }));
    expect(selectCohorts(rows, 4, now, TZ).map((r) => r.month)).toEqual(["2025-11", "2026-02"]);
  });
  it("treats months < 1 like all", () => {
    expect(selectCohorts([JAN, FEB], 0, NOW, TZ)).toHaveLength(2);
  });
  it("keeps the last N calendar months up to now, or all when null", () => {
    const rows = [{ ...JAN, month: "2025-10" }, { ...JAN, month: "2026-01" }, { ...JAN, month: "2026-03" }];
    expect(selectCohorts(rows, 4, NOW, TZ).map((r) => r.month)).toEqual(["2026-01", "2026-03"]); // Jan–Apr 2026
    expect(selectCohorts(rows, 3, NOW, TZ).map((r) => r.month)).toEqual(["2026-03"]);            // Feb–Apr 2026
    expect(selectCohorts(rows, null, NOW, TZ)).toHaveLength(3);
  });
});

describe("groupSummary", () => {
  it("weights LTV:CAC by cohort size against each cohort's country CAC", () => {
    const s = groupSummary([JAN, FEB], "GGK", 365, NOW, TZ);
    expect(s.customers).toBe(10);
    expect(s.gpPerCustomer["365"]).toBe(100);           // (600 + 400) / 10
    expect(s.ltvCac).toBeCloseTo(1000 / 1200, 6);        // CAC Jan 100, Feb 150 → 6×100 + 4×150
    expect(s.months).toEqual(["2025-01", "2025-02"]);
  });
  it("finds the payback step where GP per customer reaches CAC", () => {
    const s = groupSummary([JAN, FEB], MULTI_GROUP, 365, NOW, TZ);
    expect(s.payback).toBe(3);                           // Jan only: steps ÷ 4 customers = 60, 80, 100 → reaches CAC 100 at step 3
    expect(groupSummary([JAN, FEB], "GGK", 365, NOW, TZ).payback).toBeNull(); // never reaches 120
    // Jan and Feb are both >= 360 days past month end at NOW (1 Mar 2025 + 360 d < 1 Apr 2026), so all 12 steps count
    expect(groupSummary([JAN, FEB], "GGK", 365, NOW, TZ).paybackHorizon).toBe(12);
    expect(s.paybackHorizon).toBe(12);
  });
  it("merges all groups when key is null and reports the estimated share", () => {
    const s = groupSummary([JAN, FEB], null, 365, NOW, TZ);
    expect(s.customers).toBe(14);
    expect(s.estimatedShare).toBeCloseTo(500 / 4500, 6);
    expect(s.ltvCac).toBeCloseTo((600 + 520 + 400) / 1600, 6); // all groups: Σ GP / Σ spend
  });
  it("leaves zero-spend cohorts out of LTV:CAC but not out of GP per customer", () => {
    const MAR: CohortRow = { month: "2025-03", spend: 0, customers: 2, byGroup: { GGK: cell(2, [0, 0, 0, 0, 0, 200], new Array(12).fill(0)) } };
    const s = groupSummary([JAN, FEB, MAR], "GGK", 365, NOW, TZ);
    expect(s.gpPerCustomer["365"]).toBeCloseTo(1200 / 12, 6);
    expect(s.ltvCac).toBeCloseTo(1000 / 1200, 6);
  });
  it("payback ignores zero-spend cohorts", () => {
    const FREE: CohortRow = { month: "2025-03", spend: 0, customers: 5, byGroup: { [MULTI_GROUP]: cell(5, [0, 0, 0, 0, 0, 0], new Array(12).fill(99999)) } };
    const s = groupSummary([JAN, FEB, FREE], MULTI_GROUP, 365, NOW, TZ);
    expect(s.payback).toBe(3);
  });
  it("returns zeros and nulls for empty input", () => {
    const s = groupSummary([], null, 365, NOW, TZ);
    expect(s.customers).toBe(0);
    expect(s.ltvCac).toBeNull();
    expect(s.payback).toBeNull();
    expect(s.paybackHorizon).toBeNull();
    expect(s.months).toEqual([]);
    expect(curve([], null, NOW, TZ).cac).toBeNull();
  });
  it("pins the payback mix: a younger cohort drops out of later steps and the older one carries them", () => {
    // NOW2 = 15 Apr 2026. OLD 2025-01 ends 1 Feb 2025: eligible for all 12 steps (+360 d = 27 Jan 2026).
    // YOUNG 2026-01 ends 1 Feb 2026: +60 d = 2 Apr <= NOW2 (steps 1-2), +90 d = 2 May > NOW2 (not step 3).
    // Both: 10 customers, spend 1000 (CAC 100). OLD GP/customer 60, 105, 120; YOUNG 40, 70.
    // step 1: (600+400) / 2000 < 1; step 2: (1050+700) = 1750 < 2000; step 3: OLD only, 1200 >= 1000 -> payback 3.
    const NOW2 = Date.UTC(2026, 3, 15);
    const steps = (a: number[]) => [...a, ...new Array(12 - a.length).fill(a[a.length - 1])];
    const OLD: CohortRow = { month: "2025-01", spend: 1000, customers: 10, byGroup: { GGK: cell(10, [0, 0, 0, 0, 0, 0], steps([600, 1050, 1200])) } };
    const YOUNG: CohortRow = { month: "2026-01", spend: 1000, customers: 10, byGroup: { GGK: cell(10, [0, 0, 0, 0, 0, 0], steps([400, 700])) } };
    const s = groupSummary([OLD, YOUNG], "GGK", 0, NOW2, TZ);
    expect(s.payback).toBe(3);
    expect(s.paybackHorizon).toBeGreaterThanOrEqual(3);
    expect(s.paybackHorizon).toBe(12);
  });
  it("returns nulls for a milestone no cohort has reached", () => {
    const young: CohortRow = { ...FEB, month: "2026-03" };
    const s = groupSummary([young], "GGK", 90, NOW, TZ);
    expect(s.ltvCac).toBeNull();
    expect(s.gpPerCustomer["90"]).toBeNull();
    expect(s.months).toEqual([]);
  });
});

describe("curve and table", () => {
  it("curve gives GP per customer at day 0 and every 30 days, with the blended CAC", () => {
    const c = curve([JAN, FEB], "GGK", NOW, TZ);
    expect(c.points[0]).toEqual({ day: 0, value: 20 });          // (120 + 80) / 10
    expect(c.points[1]).toEqual({ day: 30, value: 20 });         // steps[0]: (120 + 80) / 10
    expect(c.points).toHaveLength(13);
    expect(c.cac).toBeCloseTo(1600 / 14, 6);
  });
  it("table row gives CAC and LTV:CAC per milestone for one cohort", () => {
    const r = tableRow(JAN, "GGK", NOW, TZ);
    expect(r.customers).toBe(6);
    expect(r.cac).toBe(100);
    expect(r.ratios["365"]).toBeCloseTo(600 / 600, 6);
    expect(r.ratios["0"]).toBeCloseTo(120 / 600, 6);
  });
});

describe("cohortProgression", () => {
  // NOW = 1 Apr 2026 (UTC). steps: GP up to day 30·k, k = 1…12 (only the first few matter here).
  const twelve = (first: number[]) => [...first, ...Array(12 - first.length).fill(first[first.length - 1])];
  // Dec 2025: CAC 3000 / 40 = 75; month end 1 Jan + 90 d = 1 Apr → M0…M3 eligible
  const DEC: CohortRow = {
    month: "2025-12", spend: 3000, customers: 40,
    byGroup: {
      GGK: cell(30, [1500, 0, 0, 0, 0, 0], twelve([2000, 2250, 2400, 9999])),
      [MULTI_GROUP]: cell(10, [700, 0, 0, 0, 0, 0], twelve([800, 900, 1000, 9999])),
    },
  };
  // Nov 2025: CAC 1000 / 30; GP at day 0 already 1.2 × cost → break-even at M0
  const NOV: CohortRow = { month: "2025-11", spend: 1000, customers: 30, byGroup: { GGK: cell(30, [1200, 0, 0, 0, 0, 0], twelve([1300])) } };
  // Jan 2026: no ad spend → listed, not drawn
  const JAN26: CohortRow = { month: "2026-01", spend: 0, customers: 35, byGroup: { GGK: cell(35, [500, 0, 0, 0, 0, 0], twelve([600])) } };
  // Feb 2026: CAC 2000 / 40 = 50; month end 1 Mar + 30 d = 31 Mar → M0, M1 eligible; never ≥ 1
  const FEB26: CohortRow = { month: "2026-02", spend: 2000, customers: 40, byGroup: { GGK: cell(40, [800, 0, 0, 0, 0, 0], twelve([1200, 9999])) } };
  // Apr 2026: month not over → no point at all, neither drawn nor listed
  const APR26: CohortRow = { month: "2026-04", spend: 500, customers: 40, byGroup: { GGK: cell(40, [100, 0, 0, 0, 0, 0], twelve([100])) } };
  const ROWS = [FEB26, DEC, APR26, NOV, JAN26]; // unsorted on purpose

  it("gives LTV:CAC per month since first order against the cohort's CAC, oldest cohort first", () => {
    const p = cohortProgression(ROWS, "GGK", NOW, TZ);
    expect(p.lines.map((l) => l.month)).toEqual(["2025-11", "2025-12", "2026-02"]);
    const dec = p.lines[1];
    expect(dec.customers).toBe(30);
    expect(dec.cac).toBe(75);
    expect(dec.points).toHaveLength(13);
    expect(dec.points.slice(0, 4).map((v) => Number(v!.toFixed(4)))).toEqual([0.6667, 0.8889, 1, 1.0667]);
    expect(dec.points.slice(4).every((v) => v === null)).toBe(true);
    expect(dec.horizon).toBe(3);
  });

  it("finds the break-even month: at M0, later, or not yet", () => {
    const p = cohortProgression(ROWS, "GGK", NOW, TZ);
    expect(p.lines.find((l) => l.month === "2025-11")!.breakEven).toBe(0);
    expect(p.lines.find((l) => l.month === "2025-12")!.breakEven).toBe(2); // exactly 1.0 counts
    const feb = p.lines.find((l) => l.month === "2026-02")!;
    expect(feb.breakEven).toBeNull();
    expect(feb.horizon).toBe(1);
    expect(feb.points.slice(0, 3)).toEqual([0.4, 0.6, null]);
  });

  it("lists cohorts without ad spend or with too few customers instead of drawing them", () => {
    expect(cohortProgression(ROWS, "GGK", NOW, TZ).noSpend).toEqual(["2026-01"]);
    expect(PROGRESSION_MIN_CUSTOMERS).toBe(30);
    const multi = cohortProgression(ROWS, MULTI_GROUP, NOW, TZ);
    expect(multi.lines).toEqual([]);
    expect(multi.tooSmall).toEqual(["2025-12"]); // 10 customers; other months have no MULTI cell at all
    expect(multi.noSpend).toEqual([]);
  });

  it("merges all groups when key is null", () => {
    const dec = cohortProgression(ROWS, null, NOW, TZ).lines.find((l) => l.month === "2025-12")!;
    expect(dec.customers).toBe(40);
    expect(Number(dec.points[0]!.toFixed(4))).toBe(Number((2200 / (40 * 75)).toFixed(4)));
    expect(Number(dec.points[1]!.toFixed(4))).toBe(Number((2800 / (40 * 75)).toFixed(4)));
  });

  it("M3 equals the table's 90-day LTV:CAC for the same cohort", () => {
    const dec = cohortProgression([DEC], "GGK", NOW, TZ).lines[0];
    const t = tableRow({ ...DEC, byGroup: { GGK: { ...DEC.byGroup.GGK, gp: { ...DEC.byGroup.GGK.gp, "90": 2400 } } } }, "GGK", NOW, TZ);
    expect(dec.points[3]).toBeCloseTo(t.ratios["90"]!, 10);
  });

  it("returns empty lists for no rows", () => {
    expect(cohortProgression([], null, NOW, TZ)).toEqual({ lines: [], noSpend: [], tooSmall: [] });
  });

  it("averageProgression weights cohorts by customers × their own CAC, per month, over cohorts old enough", () => {
    const a = averageProgression(ROWS, "GGK", NOW, TZ);
    // M0: NOV (1200 / 1000), DEC (1500 / 2250), FEB26 (800 / 2000); JAN26 has no spend, APR26 is not over
    expect(a.points[0]).toBeCloseTo((1200 + 1500 + 800) / (1000 + 2250 + 2000), 10);
    expect(a.cohorts[0]).toBe(3);
    // M1: same three (FEB26 is 30 days old on 31 Mar)
    expect(a.points[1]).toBeCloseTo((1300 + 2000 + 1200) / (1000 + 2250 + 2000), 10);
    // M2, M3: NOV + DEC
    expect(a.points[2]).toBeCloseTo((1300 + 2250) / (1000 + 2250), 10);
    expect(a.cohorts[3]).toBe(2);
    // M4: NOV only (1 Dec + 120 d = 31 Mar)
    expect(a.points[4]).toBeCloseTo(1300 / 1000, 10);
    expect(a.points[5]).toBeNull();
    expect(a.cohorts[5]).toBe(0);
    expect(a.horizon).toBe(4);
    expect(a.breakEven).toBe(2); // 0.67, 0.86, 1.09
    expect(a.customers).toBe(100); // NOV 30 + DEC 30 + FEB26 40 (cohorts with spend and a finished month)
  });

  it("averageProgression keeps small groups (weighted, not drawn per cohort) and matches the cards' payback", () => {
    const multi = averageProgression(ROWS, MULTI_GROUP, NOW, TZ);
    expect(multi.points[0]).toBeCloseTo(700 / (10 * 75), 10);
    expect(averageProgression([], null, NOW, TZ)).toEqual({ points: Array(13).fill(null), cohorts: Array(13).fill(0), breakEven: null, horizon: null, customers: 0 });
    const s = groupSummary(ROWS, "GGK", 90, NOW, TZ);
    expect(s.payback).toBe(averageProgression(ROWS, "GGK", NOW, TZ).breakEven);
  });

  it("counts GP exactly equal to spend as break-even despite float rounding", () => {
    // 30 × (1000 / 30) = 1000.0000000000001 → GP 1000 would give 0.9999999999999999 without the tolerance
    const row: CohortRow = { month: "2025-11", spend: 1000, customers: 30, byGroup: { GGK: cell(30, [1000, 0, 0, 0, 0, 0], twelve([1000])) } };
    expect(cohortProgression([row], "GGK", NOW, TZ).lines[0].breakEven).toBe(0);
  });
});
