// server/lib/performance/margins.test.ts
import { describe, expect, it } from "vitest";
import { parseMargin } from "./margins.js";

describe("parseMargin", () => {
  it("returns null for empty values", () => {
    expect(parseMargin(null, "GGK")).toBeNull();
    expect(parseMargin(undefined, "GGK")).toBeNull();
    expect(parseMargin("", "GGK")).toBeNull();
    expect(parseMargin("  ", "GGK")).toBeNull();
  });
  it("accepts fractions between 0 and 0.99 and rounds to 4 decimals", () => {
    expect(parseMargin(0.75, "GGK")).toBe(0.75);
    expect(parseMargin("0.7", "GGK")).toBe(0.7);
    expect(parseMargin(0.123456, "GGK")).toBe(0.1235);
    expect(parseMargin(0, "GGK")).toBe(0);
  });
  it("rejects values outside 0–0.99 and non-numbers, naming the line", () => {
    expect(() => parseMargin(1, "GGK")).toThrow(/GGK/);
    expect(() => parseMargin(-0.1, "GGK")).toThrow(/between 0% and 99%/);
    expect(() => parseMargin("abc", "Laundry")).toThrow(/Laundry/);
  });
});
