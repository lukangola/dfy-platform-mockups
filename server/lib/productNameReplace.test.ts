import { describe, it, expect } from "vitest";
import { replaceInJsonStrings } from "./productNameReplace.js";

describe("replaceInJsonStrings", () => {
  it("replaces the name inside nested strings and counts every occurrence", () => {
    const research = {
      markdown: "The Timeless Glow Set was made for you. Grab the Timeless Glow Set today.",
      angles: [
        { name: "Dry skin", artifacts: { adCopy: { content: "Timeless Glow Set fixes it" } } },
      ],
      costUsd: 1.5,
      referenceSheetUrl: "https://fal.media/Timeless-Glow-Set.jpg",
    };
    const { value, count } = replaceInJsonStrings(research, [{ from: "Timeless Glow Set", to: "DNA DoNotAge Set" }]);
    expect(count).toBe(3);
    expect(value.markdown).toBe("The DNA DoNotAge Set was made for you. Grab the DNA DoNotAge Set today.");
    expect(value.angles[0].artifacts.adCopy.content).toBe("DNA DoNotAge Set fixes it");
    expect(value.costUsd).toBe(1.5);
    // Hyphenated URL does not contain the exact name, so it is left alone.
    expect(value.referenceSheetUrl).toBe("https://fal.media/Timeless-Glow-Set.jpg");
  });

  it("applies the longest variant first so the specific name is not clobbered by the short one", () => {
    const { value, count } = replaceInJsonStrings(
      { text: "Grab the Timeless Glow Discovery Set. The Timeless Glow Set rocks." },
      [
        { from: "Timeless Glow Set", to: "DNA DoNotAge Set" },
        { from: "Timeless Glow Discovery Set", to: "DNA DoNotAge Set" },
      ],
    );
    expect(count).toBe(2);
    expect(value.text).toBe("Grab the DNA DoNotAge Set. The DNA DoNotAge Set rocks.");
  });

  it("ignores no-op and too-short pairs", () => {
    const input = { text: "A Set is a Set" };
    expect(replaceInJsonStrings(input, [{ from: "Set", to: "Set" }])).toEqual({ value: input, count: 0 });
    expect(replaceInJsonStrings(input, [{ from: "A", to: "B" }])).toEqual({ value: input, count: 0 });
  });

  it("does not mutate the input and preserves non-string values", () => {
    const input = { n: 3, ok: true, nothing: null, list: ["Old Name", 2], nested: { name: "Old Name" } };
    const snapshot = JSON.stringify(input);
    const { value, count } = replaceInJsonStrings(input, [{ from: "Old Name", to: "New Name" }]);
    expect(count).toBe(2);
    expect(value).toEqual({ n: 3, ok: true, nothing: null, list: ["New Name", 2], nested: { name: "New Name" } });
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});
