// server/lib/performance/creativeEnrich.test.ts
import { describe, expect, it } from "vitest";
import { FIELDS } from "../../../shared/performance/adRecord.js";
import { normalizeTaxonomy } from "../../../shared/performance/creativeTags.js";
import { RECORD_PROMPT, cleanMapping, extractJson, materialText } from "./adRecorder.js";
import { hookLineOf, pool } from "./creativeEnrich.js";

describe("extractJson", () => {
  it("finds the JSON in prose and code fences, and fails on cut-off answers", () => {
    expect(extractJson('Here it is:\n```json\n{"a":[1,{"b":"}"}]}\n```')).toEqual({ a: [1, { b: "}" }] });
    expect(extractJson('x [{"a":"\\"]"}] y')).toEqual([{ a: '"]' }]);
    expect(() => extractJson('{"a": 1')).toThrow(/unfinished/);
    expect(() => extractJson("no")).toThrow(/no JSON/);
  });
});

describe("the record prompt", () => {
  it("names every field and every allowed value", () => {
    for (const f of FIELDS) {
      if (!f.path) continue;
      expect(RECORD_PROMPT, f.id).toContain(`"${f.path[f.path.length - 1]}"`);
      if (f.values.length > 3 && f.id !== "level") for (const v of f.values) expect(RECORD_PROMPT, `${f.id}: ${v}`).toContain(v);
    }
  });
  it("tells Claude what it is looking at", () => {
    const base = { brand: "B", products: "P", adNames: ["n"], adsetNames: ["s"], copy: "Buy", headline: null, page: "x.com/p", pageText: null };
    const t = materialText({ ...base, basis: "video", transcript: "[0:00] Hi", seconds: 12, images: [{ at: 0, url: "" }, { at: 1, url: "" }] });
    expect(t).toContain("2 frames of the video, in order, at seconds 0, 1. Length: 12 seconds.");
    expect(t).toContain("(could not be read)");
    expect(materialText({ ...base, basis: "copy", transcript: null, seconds: null, images: [] })).toContain("There is no video file and no image.");
  });
});

describe("cleanMapping", () => {
  const tax = normalizeTaxonomy({ angles: [{ code: "SCENT", subAngles: [{ code: "CANDLE" }] }, { code: "NONTOX", subAngles: [{ code: "KIDS" }] }], profiles: [{ code: "MOM" }], creators: [{ code: "BRYN" }] });
  it("keeps codes of the lists, none, and new proposals; everything else is unclear", () => {
    expect(cleanMapping({ angle: "scent", subAngle: "CANDLE", profile: "GRANDMA", desire: "new: Calm Home", mechanism: "none", creator: "Bryn" }, tax))
      .toEqual({ angle: "SCENT", subAngle: "CANDLE", profile: "unclear", desire: "new:calm home", mechanism: "none", creator: "BRYN" });
    expect(cleanMapping({ angle: "SCENT", subAngle: "KIDS", desire: "none", profile: "none" }, tax)).toMatchObject({ subAngle: "unclear", desire: "unclear", profile: "none" });
    expect(cleanMapping(null, tax).angle).toBe("unclear");
  });
  it("keeps an ad off the angles of another product line", () => {
    const lists = normalizeTaxonomy({ angles: [{ code: "SCENT", subAngles: [{ code: "CANDLE" }, { code: "BOOSTERS", products: ["LDR"] }] }, { code: "STAINS", products: ["LDR"] }] });
    const products = [{ key: "GGK", label: "Kit" }, { key: "LDR", label: "Laundry" }];
    expect(cleanMapping({ product: "ggk", angle: "STAINS" }, lists, products)).toMatchObject({ product: "GGK", angle: "unclear" });
    expect(cleanMapping({ product: "GGK", angle: "SCENT", subAngle: "BOOSTERS" }, lists, products)).toMatchObject({ angle: "SCENT", subAngle: "unclear" });
    expect(cleanMapping({ product: "both", angle: "STAINS" }, lists, products)).toMatchObject({ product: "both", angle: "STAINS" });
    expect(cleanMapping({ product: "unclear", angle: "STAINS" }, lists, products, "LDR")).toMatchObject({ product: "LDR", angle: "STAINS" });
    expect(cleanMapping({ product: "unclear" }, lists, products).product).toBeUndefined();
  });
});

describe("hookLineOf", () => {
  it("takes the first sentence without time marks", () => {
    expect(hookLineOf("[0:00] You need this. [0:02] Really.")).toBe("You need this.");
    expect(hookLineOf("  ")).toBeNull();
  });
});

describe("pool", () => {
  it("works on every item, at most n at a time", async () => {
    let now = 0, max = 0; const seen: number[] = [];
    await pool([1, 2, 3, 4, 5], 2, async (x) => { now++; max = Math.max(max, now); await new Promise((r) => setTimeout(r, 2)); seen.push(x); now--; });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(max).toBe(2);
  });
  it("stops starting new items after an error", async () => {
    const seen: number[] = [];
    await expect(pool([1, 2, 3, 4, 5, 6], 2, async (x) => { seen.push(x); if (x === 2) throw new Error("stop"); await new Promise((r) => setTimeout(r, 5)); })).rejects.toThrow("stop");
    expect(seen.length).toBeLessThan(5);
  });
});
