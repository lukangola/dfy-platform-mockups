import { describe, expect, it } from "vitest";
import { HOUR, agg, customRange, hourOfDay, metrics, range, type Dataset, type HourBucket } from "./engine";

// 48 hours from 2026-11-01 00:00 UTC; hour i: 1 NC order of 10·(i%24+1), spend 5 (US) on Meta, a returning order in DE every 6th hour
const START = Date.UTC(2026, 10, 1);
function dataset(): Dataset {
  const hours: HourBucket[] = Array.from({ length: 48 }, (_, i) => ({
    t: START + i * HOUR,
    c: { US: [1, 10 * ((i % 24) + 1), 0, 0, 2], ...(i % 6 === 0 ? { DE: [0, 0, 1, 30, 6] } : {}) },
    s: { META: [5, 0], GOOG: [0, 1], TT: [0, 0] },
  }));
  return {
    regions: [{ key: "US", label: "US", flag: "" }, { key: "DE", label: "DE", flag: "" }],
    hours, startMs: START, now: START + 48 * HOUR, nowHourMs: START + 47 * HOUR,
  };
}

describe("hourOfDay", () => {
  it("adds each hour bucket to the row of its local hour", () => {
    const rows = hourOfDay(dataset(), START, START + 48 * HOUR, null, "UTC");
    expect(rows).toHaveLength(24);
    expect(rows[0]).toMatchObject({ ncO: 2, ncR: 20, rcO: 2, rcR: 60, spend: 12 }); // 2 days × (5 Meta + 1 Google)
    expect(rows[23]).toMatchObject({ ncO: 2, ncR: 480, rcO: 0, spend: 12 });
    expect(metrics(rows[23]).ncRoas).toBeCloseTo(40);
    expect(metrics(rows[23]).ncpa).toBe(6);
  });

  it("uses the shop's time zone", () => {
    // Berlin is UTC+1 in November: the 00:00 UTC bucket is 01:00 local
    const rows = hourOfDay(dataset(), START, START + 24 * HOUR, null, "Europe/Berlin");
    expect(rows[1].ncR).toBe(10);
    expect(rows[0].ncR).toBe(240); // 23:00 UTC
  });

  it("filters to one region and adds up to agg over the same window", () => {
    const D = dataset();
    const t0 = START + 5 * HOUR, t1 = START + 41 * HOUR;
    for (const region of [null, "US", "DE"]) {
      const rows = hourOfDay(D, t0, t1, region, "UTC");
      const total = agg(D, t0, t1, region);
      const sum = (k: "ncO" | "ncR" | "rcR" | "spend" | "cogs") => rows.reduce((s, r) => s + r[k], 0);
      expect(sum("ncO")).toBe(total.ncO);
      expect(sum("ncR")).toBe(total.ncR);
      expect(sum("rcR")).toBe(total.rcR);
      expect(sum("spend")).toBe(total.spend);
      expect(sum("cogs")).toBe(total.cogs);
    }
    expect(hourOfDay(D, t0, t1, "DE", "UTC")[12].spend).toBe(2); // Google only, 2 days
  });

  it("returns 24 empty rows for an empty window", () => {
    const rows = hourOfDay(dataset(), START, START, null, "UTC");
    expect(rows.every((r) => r.ncO === 0 && r.spend === 0)).toBe(true);
  });
});

describe("range grain", () => {
  const now = Date.UTC(2026, 11, 22, 15);
  it("a single day is hourly, Last 3 days and longer are daily", () => {
    expect(range(now, "today", "UTC").grain).toBe("hour");
    expect(range(now, "yesterday", "UTC").grain).toBe("hour");
    expect(range(now, "last3", "UTC").grain).toBe("day");
    expect(range(now, "last7", "UTC").grain).toBe("day");
    expect(customRange(now, "2026-12-20", "2026-12-20", "UTC")!.grain).toBe("hour");
    expect(customRange(now, "2026-12-19", "2026-12-21", "UTC")!.grain).toBe("day");
  });
});
