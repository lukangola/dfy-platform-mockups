// shared/performance/adRecord.test.ts
import { describe, expect, it } from "vitest";
import { FIELDS, FORMATS, FORMAT_CODE, STRUCTURES, STRUCTURE_CODE, UNCLEAR, fieldDef, lengthOf, normalizeRecord, sameVideo, stageOf, valueLabel } from "./adRecord.js";

/** the skill's template, filled */
const RAW = {
  schema_version: "1.0", summary: "Creator compares her old detergent with the scent of this one.",
  ad: { length_seconds: 54 },
  who: { angle: "Scent as the hero", sub_angle: "Smells better than a candle", customer_profile: "Scent lover", awareness_level: 8, desire: "Home smells like a spa", sophistication: "crowded" },
  how: { script_structure: "comparison", visual_format: "creator_to_camera", creator: { name: "Bryn", type: "ugc_creator", gender: "female", age_band: "30-44", count: 1 } },
  message: {
    mechanism: { presence: "stated", text: "Scent made by perfumers" }, belief: { proof_types: ["demonstration", "none", "demonstration"], authority_type: "creator", authority_timing: "before_pitch" },
    positioning_enemy: "approach", urgency: "none", stakes_levers: [], valence: "Positive", intensity: "medium", offer: "none", price_shown: "no",
  },
  craft: {
    hook: { spoken: "My laundry room smells like a spa", audience: "broad", mode: "open loop", devices: ["claim"], emotion: 1, curiosity: "2", stakes: 0, starts_in_action: "yes", works_without_sound: "maybe" },
    bridge: { type: "mechanism", seconds: 4 }, body: { objection_tools: ["facts"], story_plot: "none", show_vs_tell: "shown", customer_language: "some" }, pitch: { style: "recommendation", loops_closed: "yes" },
  },
  landing: { fit: "partly", note: "Page opens on ingredients, not scent" },
  evidence: { "who.awareness_level": "opens on the scent, 0:01", valence: "smiling, 0:03" },
};

describe("vocabulary", () => {
  it("has every value of the skill's schema", () => {
    expect(STRUCTURES).toHaveLength(19);
    expect(FORMATS).toHaveLength(11);
    expect(fieldDef("level").values).toHaveLength(12);
    expect(fieldDef("proof").values).toHaveLength(11);
    expect(fieldDef("hookDevice").values).toHaveLength(10);
    expect(fieldDef("plot").values).toHaveLength(9);
    expect(fieldDef("bridge").values).toHaveLength(8);
  });
  it("has unique field ids and unique name codes that fit an ad name", () => {
    expect(new Set(FIELDS.map((f) => f.id)).size).toBe(FIELDS.length);
    for (const codes of [Object.values(STRUCTURE_CODE), Object.values(FORMAT_CODE)]) {
      expect(new Set(codes).size).toBe(codes.length);
      for (const c of codes) expect(c).toMatch(/^[A-Z][A-Z0-9]{1,11}$/);
    }
  });
});

describe("stageOf and lengthOf", () => {
  it("follow the skill's mapping", () => {
    expect(["1", "2", "5", "6", "8", "9", "10", "11", "12"].map(stageOf)).toEqual(["unaware", "problem", "problem", "solution", "solution", "product", "product", "most", "most"]);
    expect(stageOf("13")).toBe(UNCLEAR);
    expect([14.9, 15, 30, 60, 90].map(lengthOf)).toEqual(["under_15", "15_30", "30_60", "60_90", "over_90"]);
    expect(lengthOf(null)).toBeNull();
  });
});

describe("normalizeRecord", () => {
  const r = normalizeRecord(RAW);
  it("keeps valid values, forgives case and spaces, derives stage and length", () => {
    expect(r.values).toMatchObject({ level: ["8"], stage: ["solution"], structure: ["comparison"], valence: ["positive"], hookMode: ["open_loop"], hookCuriosity: ["2"], hookStakes: ["0"], length: ["30_60"], landingFit: ["partly"] });
    expect(r.values.angle).toEqual(["Scent as the hero"]);
    expect(r.text.hookSpoken).toBe("My laundry room smells like a spa");
    expect(r.bridgeSeconds).toBe(4);
  });
  it("removes duplicates and a 'none' beside real values", () => {
    expect(r.values.proof).toEqual(["demonstration"]);
  });
  it("marks unknown and missing values as unclear instead of guessing", () => {
    expect(r.values.hookSilent).toEqual([UNCLEAR]);
    expect(r.values.stakes).toEqual([UNCLEAR]);
  });
  it("takes new: only where the vocabulary may grow", () => {
    const x = normalizeRecord({ how: { script_structure: "new: Unboxing" }, message: { valence: "new:bittersweet" } });
    expect(x.values.structure).toEqual(["new:unboxing"]);
    expect(x.values.valence).toEqual([UNCLEAR]);
  });
  it("reads evidence by path or by last key", () => {
    expect(r.evidence).toEqual({ level: "opens on the scent, 0:01", valence: "smiling, 0:03" });
  });
  it("never throws on junk", () => {
    for (const junk of [null, 5, "x", [], { who: 3, craft: { hook: "x" }, evidence: [] }]) expect(normalizeRecord(junk).values.level).toEqual([UNCLEAR]);
  });
});

describe("sameVideo", () => {
  const a = { seconds: 35.7, hashes: ["ffff0000ffff0000", "00ff00ff00ff00ff", "f0f0f0f0f0f0f0f0", "0000ffff0000ffff"] };
  it("accepts a new encoding of the same video", () => {
    expect(sameVideo(a, a)).toBe(true);
    expect(sameVideo(a, { seconds: 35.8, hashes: ["ffff0000ffff0001", "00ff00ff00ff00fe", "f0f0f0f0f0f0f0f3", "0000ffff0000ffff"] })).toBe(true);
  });
  it("rejects another hook on the same body, another length, or too few frames", () => {
    expect(sameVideo(a, { ...a, hashes: ["0000ffff0000ffff", ...a.hashes.slice(1)] })).toBe(false);
    expect(sameVideo(a, { ...a, seconds: 37 })).toBe(false);
    expect(sameVideo({ seconds: 1, hashes: ["00"] }, { seconds: 1, hashes: ["00"] })).toBe(false);
  });
});

describe("valueLabel", () => {
  it("reads like text", () => {
    expect(valueLabel("level", "8")).toBe("8 · Wants our mechanism");
    expect(valueLabel("format", "ai_voiceover_broll")).toBe("AI voiceover with b-roll");
    expect(valueLabel("hookEmotion", "0")).toBe("Absent");
    expect(valueLabel("stage", "product")).toBe("Product aware");
    expect(valueLabel("structure", "new:unboxing")).toBe("unboxing (new)");
    expect(valueLabel("proof", "social_proof_number")).toBe("Social proof number");
  });
});
