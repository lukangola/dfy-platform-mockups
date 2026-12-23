// shared/performance/iterationBrief.test.ts
import { describe, expect, it } from "vitest";
import { bracketed, briefKey, normalizeBrief, plannedValues, readRequest, scriptText } from "./iterationBrief.js";

const hook = (line: string, over: Record<string, unknown> = {}) => ({ line, type: "juxtaposition", hot: "tiny scoop", cold: "full load", needs: "filmed on camera", ...over });
const script = [
  { part: "hook", line: "One scoop. A full load of towels.", visual: "ONE scoop on screen" },
  { part: "bridge", line: "It cleans because of [3x concentrated enzymes].", visual: "" },
  { part: "body", line: "I washed my worst towels with it.", visual: "towels go in" },
  { part: "pitch", line: "Try it for [30 days, money back].", visual: "none" },
];

describe("requests", () => {
  it("gives one key per suggestion", () => {
    expect(briefKey({ key: "v:1", kind: "gap", field: "level", value: "8" })).toBe("gap|v:1|level|8");
    expect(briefKey({ key: "v:1", kind: "hooks" })).toBe("hooks|v:1");
  });
  it("reads a request from the browser and refuses anything else", () => {
    expect(readRequest({ key: "v:1", kind: "gap", field: "level", value: "8", extra: 1 })).toEqual({ key: "v:1", kind: "gap", field: "level", value: "8" });
    expect(readRequest({ key: "i:9", kind: "hooks", field: "level" })).toEqual({ key: "i:9", kind: "hooks" });
    for (const bad of [null, {}, { key: "x", kind: "hooks" }, { key: "v:1", kind: "gap" }, { key: "v:1", kind: "gap", field: "nope", value: "8" }, { key: "v:1", kind: "gap", field: "level", value: "" }, { key: "v:1", kind: "other" }])
      expect(readRequest(bad)).toBeNull();
  });
});

describe("normalizeBrief", () => {
  it("cleans Claude's answer and lists every bracketed claim", () => {
    const b = normalizeBrief({ title: " Level 8 version ", hypothesis: "Colder viewers stop for the test.", keeps: "creator, proof", changes: "opening", hooks: [hook("A"), hook("B", { type: "weird", hot: "none" }), hook("C [sold out 43 times]"), { line: "" }], script, to_confirm: ["3x concentrated enzymes is on the label"], legal: "n/a" }, "gap");
    expect(b.title).toBe("Level 8 version");
    expect(b.hooks.map((h) => [h.line, h.type, h.hot])).toEqual([["A", "juxtaposition", "tiny scoop"], ["B", "other", ""], ["C [sold out 43 times]", "juxtaposition", "tiny scoop"]]);
    expect(b.script.map((l) => l.part)).toEqual(["hook", "bridge", "body", "pitch"]);
    expect(b.script[3].visual).toBe("");
    // the listed claim covers its bracket; the two unlisted ones are added
    expect(b.toConfirm).toEqual(["3x concentrated enzymes is on the label", "sold out 43 times", "30 days, money back"]);
    expect(b.legal).toBe("");
  });
  it("keeps bridges and drops the script for a hook set", () => {
    const b = normalizeBrief({ hooks: [hook("A", { bridge: "Here is why." }), hook("B"), hook("C")], script }, "hooks");
    expect(b.script).toEqual([]);
    expect(b.hooks[0].bridge).toBe("Here is why.");
    expect(b.title).toBe("New hooks");
    expect(normalizeBrief({ hooks: [hook("A", { bridge: "x" }), hook("B"), hook("C")], script }, "gap").hooks[0].bridge).toBe("");
  });
  it("refuses a brief that is not usable", () => {
    expect(() => normalizeBrief({ hooks: [hook("A")], script }, "gap")).toThrow(/at least 3/);
    expect(() => normalizeBrief({ hooks: [hook("A"), hook("B"), hook("C")], script: script.slice(0, 2) }, "gap")).toThrow(/no full script/);
    expect(() => normalizeBrief("nonsense", "hooks")).toThrow();
  });
});

describe("texts", () => {
  it("finds bracketed claims once each", () => {
    expect(bracketed(["a [one two] b [one two]", "[x]", "c [three four]"])).toEqual(["one two", "three four"]);
  });
  it("writes the script as plain text", () => {
    const b = normalizeBrief({ hooks: [hook("A"), hook("B"), hook("C")], script }, "gap");
    expect(scriptText(b).split("\n\n")[0]).toBe("HOOK: One scoop. A full load of towels.\n[Visual: ONE scoop on screen]");
  });
});

describe("plannedValues", () => {
  const parent = { angle: ["SCENT"], subAngle: ["LUX"], level: ["6"], stage: ["solution"], format: ["ugc_creator"] };
  it("changes the one field and what follows from it", () => {
    expect(plannedValues(parent, "level", "3")).toEqual({ ...parent, level: ["3"], stage: ["problem"] });
    expect(plannedValues(parent, "angle", "NONTOX")).toEqual({ ...parent, angle: ["NONTOX"], subAngle: ["unclear"] });
    expect(plannedValues(parent, "format", "podcast")).toEqual({ ...parent, format: ["podcast"] });
    expect(plannedValues(parent, undefined, undefined)).toEqual(parent);
  });
});
