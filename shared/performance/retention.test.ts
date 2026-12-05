// shared/performance/retention.test.ts
import { describe, expect, it } from "vitest";
import {
  ALL_SEGMENT, buildRetention, cohortTable, gapHistogram, histogramMedian, monthlyActivity, renewalCurve, repeatCurve,
  retentionSummary, valueLines, baseMonths, type BuildOptions, type Pick, type RetOrder,
} from "./retention";

const TZ = "UTC";
const NOW = Date.UTC(2026, 6, 1); // 1 Jul 2026
const DAY = 86_400_000;
const at = (y: number, m: number, d: number, plusDays = 0, h = 12) => Date.UTC(y, m - 1, d, h) + plusDays * DAY;
const ord = (c: string, t: number, x: Partial<RetOrder> = {}): RetOrder => ({ c, t, r: "CA", net: 20, gp: 10, k: 0, iv: null, pl: [], nc: false, ...x });

/**
 * Hand-built shop. First-order month January 2025 unless noted.
 *   A  one-time, GGK        2nd purchase after 40 days, 3rd 60 days after that
 *   B  one-time, GGK        an add-on 2 h after the first order (same purchase), 2nd purchase after 60 days
 *   C  one-time, Laundry    never again
 *   D  one-time, GGK+Laundry  subscribes after 30 days (plan 60 days), one renewal 60 days later
 *   E  subscriber from day one, Laundry, plan 60: six renewals (days 60 … 360)
 *   F  subscriber from day one, Laundry, plan 60: no renewal
 *   G  ordered before the history starts (hidden): not a member; one renewal on 20 Jun 2026
 *   H  one-time, GGK, first order June 2026, 2nd purchase after 15 days
 *   I  one-time, GGK, US, 2nd purchase after 30 days
 */
const A = at(2025, 1, 10), B = at(2025, 1, 15), C = at(2025, 1, 20), D = at(2025, 1, 5), E = at(2025, 1, 8), F = at(2025, 1, 12), I = at(2025, 1, 25), H = at(2026, 6, 10);
const ORDERS: RetOrder[] = [
  ord("A", A, { pl: ["GGK"], nc: true }), ord("A", A + 40 * DAY), ord("A", A + 100 * DAY),
  ord("B", B, { pl: ["GGK"], nc: true }), ord("B", B + 2 * 3_600_000), ord("B", B + 60 * DAY),
  ord("C", C, { pl: ["LAUNDRY"], nc: true }),
  ord("D", D, { pl: ["GGK", "LAUNDRY"], nc: true }), ord("D", D + 30 * DAY, { k: 1, iv: 60 }), ord("D", D + 90 * DAY, { k: 2, iv: 60 }),
  ord("E", E, { pl: ["LAUNDRY"], nc: true, k: 1, iv: 60 }), ...[60, 120, 180, 240, 300, 360].map((d) => ord("E", E + d * DAY, { k: 2, iv: 60 })),
  ord("F", F, { pl: ["LAUNDRY"], nc: true, k: 1, iv: 60 }),
  ord("G", at(2025, 1, 3), { pl: ["LAUNDRY"] }), ord("G", at(2026, 6, 20), { k: 2, iv: 60, ln: { LAUNDRY: [20, 0] } }),
  ord("H", H, { pl: ["GGK"], nc: true, ln: { GGK: [20, 0] } }), ord("H", H + 15 * DAY, { ln: { GGK: [20, 0] } }),
  ord("I", I, { pl: ["GGK"], nc: true, r: "US" }), ord("I", I + 30 * DAY, { r: "US" }),
];
const OPTS: BuildOptions = {
  region: null, tz: TZ, nowMs: NOW, hidden: new Set(["G"]),
  lines: [{ key: "GGK", label: "GGK" }, { key: "LAUNDRY", label: "Laundry" }],
  spendByMonth: { "2025-01": 140 },
};
const data = buildRetention(ORDERS, OPTS);
const all: Pick = { segment: ALL_SEGMENT, months: null, tz: TZ };

describe("histogramMedian", () => {
  it("is the middle day, or the mean of the two middle days", () => {
    const h = (days: number[]) => { const a = Array.from({ length: 366 }, () => 0); for (const d of days) a[d]++; return a; };
    expect(histogramMedian(h([15, 30, 30, 40, 60]))).toBe(30);
    expect(histogramMedian(h([20, 40]))).toBe(30);
    expect(histogramMedian(h([7]))).toBe(7);
    expect(histogramMedian(h([]))).toBeNull();
  });
});

describe("buildRetention: members and segments", () => {
  it("counts one-time buyers and subscribers from day one, leaving hidden customers out", () => {
    const s = retentionSummary(data, all);
    expect(s).toMatchObject({ customers: 8, otp: 6, sub: 2, takeRate: 0.25, otpLaterSub: 1 });
  });
  it("puts a customer in every product line of their first order", () => {
    expect(retentionSummary(data, { ...all, segment: "GGK" })).toMatchObject({ otp: 5, sub: 0, takeRate: 0 });      // A B D H I
    expect(retentionSummary(data, { ...all, segment: "LAUNDRY" })).toMatchObject({ otp: 2, sub: 2, takeRate: 0.5 }); // C D + E F
  });
  it("filters members by the country of their first order", () => {
    const ca = buildRetention(ORDERS, { ...OPTS, region: "CA" });
    expect(retentionSummary(ca, all)).toMatchObject({ customers: 7, otp: 5 });
    expect(retentionSummary(ca, all).repeatBy["90"]).toBeCloseTo(3 / 4);
  });
  it("lists first-order months oldest first and returns empty lists without orders", () => {
    expect(data.cohorts[ALL_SEGMENT].map((c) => c.month)).toEqual(["2025-01", "2026-06"]);
    const empty = buildRetention([], OPTS);
    expect(empty.cohorts[ALL_SEGMENT]).toEqual([]);
    expect(retentionSummary(empty, all)).toMatchObject({ customers: 0, takeRate: null, median12: null, firstRenewal: null });
  });
});

describe("one-time buyers: repeats", () => {
  it("takes the median days to the 2nd purchase and from the 2nd to the 3rd", () => {
    const s = retentionSummary(data, all);
    expect(s.n12).toBe(5);        // A 40, B 60, D 30, H 15, I 30
    expect(s.median12).toBe(30);
    expect(s.n23).toBe(1);        // A 60
    expect(s.median23).toBe(60);
  });
  it("merges an order within 24 hours into the same purchase", () => {
    const jan = data.cohorts.GGK.find((c) => c.month === "2025-01")!;
    expect(jan.gap12[0]).toBe(0);
    expect(jan.gap12[60]).toBe(1); // B: the add-on is not the 2nd purchase
  });
  it("counts a subscription the customer starts as a repeat, a renewal never", () => {
    const jan = data.cohorts.LAUNDRY.find((c) => c.month === "2025-01")!;
    expect(jan.gap12[30]).toBe(1);                 // D subscribed on day 30
    expect(jan.gap23.reduce((s, v) => s + v, 0)).toBe(0); // D's renewal on day 90 is not a 3rd purchase
  });
  it("measures the repeat rate only on months old enough", () => {
    const s = retentionSummary(data, all);
    // January: A B D I of 5 came back within 90 days; June 2026 is not 90 days old
    expect(s.repeatBy).toEqual({ "90": 0.8, "180": 0.8, "365": 0.8 });
    expect(retentionSummary(data, { ...all, months: 2 }).repeatBy["90"]).toBeNull();
    expect(retentionSummary(data, { ...all, months: 2 })).toMatchObject({ otp: 1, median12: 15, n12: 1 });
  });
  it("bins the gaps in 15-day bars", () => {
    const h = gapHistogram(data, all, "gap12");
    expect(h.bins).toHaveLength(25);
    expect(h.bins[0]).toEqual({ from: 1, to: 15, count: 1 });   // H 15
    expect(h.bins[1]).toEqual({ from: 16, to: 30, count: 2 });  // D 30, I 30
    expect(h.bins[2].count).toBe(1);                            // A 40
    expect(h.bins[3].count).toBe(1);                            // B 60
    expect(h.bins[24]).toEqual({ from: 361, to: 365, count: 0 });
    expect(h.total).toBe(5);
    expect(h.median).toBe(30);
    expect(gapHistogram(data, all, "gap23")).toMatchObject({ total: 1, median: 60 });
  });
  it("builds the cumulative repeat curve", () => {
    const c = repeatCurve(data, all);
    expect(c.map((p) => p.day)).toEqual([30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360, 365]);
    expect(c[0].share).toBeCloseTo(2 / 5); // D, I by day 30
    expect(c[1].share).toBeCloseTo(4 / 5); // + A, B by day 60
    expect(c[12].share).toBeCloseTo(4 / 5);
  });
  it("reads the monthly repeat rate: who ordered in month k", () => {
    const m = monthlyActivity(data, all);
    expect(m[0].otp).toBeCloseTo(2 / 5); // D (day 30), I (day 30)
    expect(m[1].otp).toBeCloseTo(2 / 5); // A (day 40), B (day 60)
    expect(m[2].otp).toBe(0);
    expect(m[3].otp).toBeCloseTo(1 / 5); // A's 3rd purchase, day 100
    expect(retentionSummary(data, all).monthlyRepeat).toBeCloseTo(1 / 12);
  });
});

describe("subscribers", () => {
  it("counts who reached each renewal among subscribers old enough", () => {
    const { points, subscribers, biggestDrop } = renewalCurve(data, all, null);
    expect(subscribers).toBe(3); // D (later), E, F
    expect(points[0]).toMatchObject({ k: 0, share: 1, of: 3 });
    expect(points[1].share).toBeCloseTo(2 / 3); // D, E
    expect(points[1].lost).toBeCloseTo(1 / 3);
    expect(points[2].share).toBeCloseTo(1 / 3); // E
    expect(points[6].share).toBeCloseTo(1 / 3);
    expect(points[7]).toMatchObject({ share: 0, of: 3 });
    expect(points[9]).toMatchObject({ share: null, of: 0, lost: null }); // nobody is 9 intervals + 15 days in
    expect(biggestDrop).toBe(1);
  });
  it("leaves out steps that rest on fewer subscribers than asked for", () => {
    const c = renewalCurve(data, all, null, 4); // only 3 subscribers are old enough for any step
    expect(c.points[0].share).toBe(1);
    expect(c.points[1]).toMatchObject({ share: null, of: 3, lost: null });
    expect(c.biggestDrop).toBeNull();
    expect(renewalCurve(data, all, null, 3).points[1].share).toBeCloseTo(2 / 3);
  });
  it("gives first renewal and 12-month retention", () => {
    const s = retentionSummary(data, all);
    expect(s.subscribers).toBe(3);
    expect(s.firstRenewal).toBeCloseTo(2 / 3);
    expect(s.firstRenewalOf).toBe(3);
    expect(s.retention12).toBeCloseTo(1 / 3); // only E still gets orders after 12 months
    expect(s.retention12Of).toBe(3);
  });
  it("files a subscriber under the month the subscription started, and under their plan", () => {
    expect(data.subs[ALL_SEGMENT].map((s) => [s.month, s.plan, s.n, s.fromDayOne])).toEqual([["2025-01", 60, 2, 2], ["2025-02", 60, 1, 0]]);
    expect(data.plans).toEqual([60]);
    expect(renewalCurve(data, all, 120).subscribers).toBe(0);
  });
  it("does not judge renewals too early", () => {
    const young = buildRetention([ord("Y", NOW - 70 * DAY, { k: 1, iv: 60, nc: true })], OPTS);
    expect(renewalCurve(young, all, null).points[1]).toMatchObject({ share: null, of: 0 }); // 60 + 15 days not over yet
    const due = buildRetention([ord("Y", NOW - 76 * DAY, { k: 1, iv: 60, nc: true })], OPTS);
    expect(renewalCurve(due, all, null).points[1]).toMatchObject({ share: 0, of: 1 });
  });
  it("counts a subscriber without a known interval but leaves them out of the renewal shares", () => {
    const d = buildRetention([ord("Z", at(2025, 3, 1), { k: 1, nc: true })], OPTS);
    expect(d.plans).toEqual([0]);
    expect(renewalCurve(d, all, null)).toMatchObject({ subscribers: 1 });
    expect(renewalCurve(d, all, null).points[1].of).toBe(0);
  });
  it("falls back to the median gap between renewals when no order states the plan", () => {
    const t = at(2025, 3, 1);
    const d = buildRetention([ord("Z", t, { k: 1, nc: true }), ord("Z", t + 45 * DAY, { k: 2 }), ord("Z", t + 90 * DAY, { k: 2 })], OPTS);
    expect(d.plans).toEqual([45]);
  });
});

describe("activity by month", () => {
  it("shares for subscribers and for all members include renewals", () => {
    const m = monthlyActivity(data, all);
    expect(m[1].sub).toBeCloseTo(1 / 2); // E's renewal on day 60; F has none
    expect(m[1].any).toBeCloseTo(3 / 7); // A, B, E of the 7 January members
    expect(m[2].any).toBeCloseTo(1 / 7); // D's renewal on day 90
  });
  it("builds the cohort table newest month first, blank where a month is too young", () => {
    const t = cohortTable(data, all, "otp");
    expect(t.map((r) => r.month)).toEqual(["2026-06", "2025-01"]);
    expect(t[0]).toMatchObject({ customers: 1 });
    expect(t[0].cells.every((c) => c === null)).toBe(true);
    expect(t[1].cells[0]).toBeCloseTo(2 / 5);
    expect(cohortTable(data, all, "sub")[1]).toMatchObject({ customers: 2 });
    expect(cohortTable(data, all, "any")[1].customers).toBe(7);
  });
});

describe("value per customer", () => {
  const v = valueLines(data, all);
  it("uses the country CAC of the first-order month", () => {
    expect(data.cac["2025-01"]).toEqual({ spend: 140, customers: 7 });
    expect(v.cac).toBe(20);
  });
  it("gives gross profit per customer by day for one-time buyers", () => {
    expect(v.otp.customers).toBe(6);
    expect(v.otp.points[0]).toEqual({ day: 0, value: 10 });  // first orders only; B's add-on came 2 h later
    expect(v.otp.points[1]).toEqual({ day: 30, value: 16 }); // January: A 10, B 20, C 10, D 20, I 20 over 5
    expect(v.otp.points[12]).toEqual({ day: 360, value: 24 });
    expect(v.otp.payback).toBe(2);
    expect(v.otp.first90Share).toBeCloseTo(110 / 120);
  });
  it("gives the same for subscribers from day one", () => {
    expect(v.sub.customers).toBe(2);
    expect(v.sub.points[0].value).toBe(10);
    expect(v.sub.points[12].value).toBe(40); // E 70 + F 10 over 2
    expect(v.sub.payback).toBe(4);           // day 120: E 30 + F 10 = 2 × CAC 20
    expect(v.sub.paybackHorizon).toBe(12);
  });
});

describe("recurring base", () => {
  it("splits each calendar month into new customers, renewals and other returning orders", () => {
    const jan = data.months.find((m) => m.month === "2025-01")!;
    expect(jan).toMatchObject({ orders: 9, newRev: 140, otherRev: 40, renewRev: 0, subOrders: 2, subRev: 40, newSubs: 2, activeSubs: 2 });
    const mar = data.months.find((m) => m.month === "2025-03")!;
    expect(mar).toMatchObject({ renewRev: 20, otherRev: 20, activeSubs: 3 }); // E's renewal; B's 2nd purchase; D, E, F running
  });
  it("counts hidden customers in the base and reads active subscribers at month end and now", () => {
    expect(data.months[data.months.length - 1].month).toBe("2026-07");
    expect(data.months.find((m) => m.month === "2026-06")).toMatchObject({ renewRev: 20, activeSubs: 1 }); // G
    expect(data.activeNow).toBe(1);
    expect(data.hasSubscriptions).toBe(true);
  });
  it("sums the last 30 days, per product line from the line items", () => {
    expect(data.last30.rev).toBe(60);    // H twice, G's renewal
    expect(data.last30.subRev).toBe(20);
    expect(data.last30.lines).toEqual({ GGK: { rev: 40, subRev: 0 }, LAUNDRY: { rev: 20, subRev: 20 } });
  });
  it("keeps only the selected country's orders", () => {
    const us = buildRetention(ORDERS, { ...OPTS, region: "US" });
    expect(us.months.find((m) => m.month === "2025-01")).toMatchObject({ orders: 1, newRev: 20 });
    expect(us.activeNow).toBe(0);
  });
  it("selects the calendar months of the range", () => {
    expect(baseMonths(data, 2, TZ).map((m) => m.month)).toEqual(["2026-06", "2026-07"]);
    expect(baseMonths(data, null, TZ)[0].month).toBe("2025-01");
  });
});
