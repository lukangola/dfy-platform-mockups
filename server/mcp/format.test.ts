import { describe, expect, it } from "vitest";
import {
  CHARACTER_LIMIT,
  findSection,
  fitPage,
  makeSnippet,
  matchScore,
  paginate,
  searchTerms,
  sectionRef,
  splitSections,
  textPage,
} from "./format.js";

describe("paginate", () => {
  const all = Array.from({ length: 7 }, (_, i) => i);
  it("returns a page with next_offset while more remain", () => {
    expect(paginate(all, 0, 3)).toEqual({ total: 7, count: 3, offset: 0, items: [0, 1, 2], has_more: true, next_offset: 3 });
  });
  it("omits next_offset on the last page and clamps the offset", () => {
    expect(paginate(all, 6, 3)).toEqual({ total: 7, count: 1, offset: 6, items: [6], has_more: false });
    expect(paginate(all, 99, 3)).toEqual({ total: 7, count: 0, offset: 7, items: [], has_more: false });
  });
});

describe("fitPage", () => {
  it("halves the page until the rendered text fits and repoints next_offset", () => {
    const page = paginate(Array.from({ length: 8 }, (_, i) => "x".repeat(10)), 0, 8);
    const out = fitPage(page, (p) => ({ text: p.items.join(""), page: p }), 35);
    expect(out.text.length).toBeLessThanOrEqual(35);
    expect(out.page.items).toHaveLength(2);
    expect(out.page.has_more).toBe(true);
    expect(out.page.next_offset).toBe(2);
  });
  it("never drops below one item", () => {
    const page = paginate(["y".repeat(100)], 0, 1);
    const out = fitPage(page, (p) => ({ text: p.items.join("") }), 10);
    expect(out.text.length).toBe(100);
  });
  it("uses the character limit by default", () => {
    expect(CHARACTER_LIMIT).toBe(25_000);
  });
});

describe("textPage", () => {
  it("pages a long document by characters", () => {
    const first = textPage("abcdefghij", 0, 4);
    expect(first).toEqual({ total: 10, offset: 0, count: 4, text: "abcd", has_more: true, next_offset: 4 });
    const last = textPage("abcdefghij", 8, 4);
    expect(last).toEqual({ total: 10, offset: 8, count: 2, text: "ij", has_more: false });
  });
});

const GUIDE = `# Acme Brand Guidelines
Intro line.

## 1. Overview
Acme sells things.

## 2. Logo Usage
Use the logo.
\`\`\`
## not a heading
\`\`\`

## 3. Color Palette
| Name | Hex |
`;

describe("splitSections / findSection", () => {
  const sections = splitSections(GUIDE);
  it("keeps the intro as its own section and ignores headings inside fences", () => {
    expect(sections.map((s) => s.heading)).toEqual(["Acme Brand Guidelines", "1. Overview", "2. Logo Usage", "3. Color Palette"]);
    expect(sections[2].content).toContain("## not a heading");
    expect(sections.map((s) => s.index)).toEqual([1, 2, 3, 4]);
  });
  it("round-trips every section through sectionRef", () => {
    for (const s of sections) expect(findSection(sections, sectionRef(s))).toBe(s);
    expect(sectionRef(sections[0])).toBe("Acme Brand Guidelines");
    expect(sectionRef(sections[3])).toBe("3");
  });
  it("finds a section by its number, by index and by substring", () => {
    expect(findSection(sections, "3")?.heading).toBe("3. Color Palette");
    expect(findSection(sections, "color")?.heading).toBe("3. Color Palette");
    expect(findSection(sections, "Logo Usage")?.heading).toBe("2. Logo Usage");
    expect(findSection(sections, "o")).toBeNull(); // ambiguous
    expect(findSection(sections, "pricing")).toBeNull();
  });
});

describe("search helpers", () => {
  it("extracts lowercase terms and drops one-letter noise", () => {
    expect(searchTerms("Vitamin D3, gut-health a")).toEqual(["vitamin", "d3", "gut-health"]);
  });
  it("ranks a document matching every term above one matching a single term many times", () => {
    const terms = searchTerms("collagen skin");
    expect(matchScore("collagen collagen collagen collagen", terms)).toBeLessThan(matchScore("collagen for skin", terms));
    expect(matchScore("nothing here", terms)).toBe(0);
  });
  it("builds a snippet around the first match", () => {
    const text = `${"a ".repeat(200)}the collagen peptide ${"b ".repeat(200)}`;
    const snippet = makeSnippet(text, ["collagen"], 20);
    expect(snippet).toContain("collagen");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet.length).toBeLessThan(60);
  });
});
