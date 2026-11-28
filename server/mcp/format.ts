/**
 * Pure formatting helpers for the Inana MCP server: pagination, the response
 * character budget, markdown section slicing, and search snippets. No I/O, so
 * everything here is unit-tested in format.test.ts.
 */

/** Hard ceiling for one tool result. Stay under it by returning fewer items, never by cutting an item. */
export const CHARACTER_LIMIT = 25_000;

export type ResponseFormat = "markdown" | "json";

export type Page<T> = {
  total: number;
  count: number;
  offset: number;
  items: T[];
  has_more: boolean;
  next_offset?: number;
};

/** Slice one page out of an in-memory list and describe where the next one starts. */
export function paginate<T>(all: T[], offset: number, limit: number): Page<T> {
  const safeOffset = Math.max(0, Math.min(offset, all.length));
  const items = all.slice(safeOffset, safeOffset + limit);
  const nextOffset = safeOffset + items.length;
  const hasMore = all.length > nextOffset;
  return {
    total: all.length,
    count: items.length,
    offset: safeOffset,
    items,
    has_more: hasMore,
    ...(hasMore ? { next_offset: nextOffset } : {}),
  };
}

/**
 * Shrink a page until its rendered text fits the budget. `render` must build
 * the whole text (page fields included) for the items it is given; the items
 * dropped are the ones `next_offset` then points at.
 */
export function fitPage<T, R extends { text: string }>(
  page: Page<T>,
  render: (page: Page<T>) => R,
  limit: number = CHARACTER_LIMIT,
): R {
  let current = page;
  let out = render(current);
  while (current.items.length > 1 && out.text.length > limit) {
    const keep = Math.ceil(current.items.length / 2);
    const items = current.items.slice(0, keep);
    const nextOffset = current.offset + items.length;
    current = { ...current, items, count: items.length, has_more: true, next_offset: nextOffset };
    out = render(current);
  }
  return out;
}

export type TextPage = {
  total: number;
  offset: number;
  count: number;
  text: string;
  has_more: boolean;
  next_offset?: number;
};

/** Page through one long document by character offset (research reports can exceed the budget on their own). */
export function textPage(full: string, offset: number, limit: number): TextPage {
  const safeOffset = Math.max(0, Math.min(offset, full.length));
  const text = full.slice(safeOffset, safeOffset + limit);
  const nextOffset = safeOffset + text.length;
  const hasMore = full.length > nextOffset;
  return {
    total: full.length,
    offset: safeOffset,
    count: text.length,
    text,
    has_more: hasMore,
    ...(hasMore ? { next_offset: nextOffset } : {}),
  };
}

export type MarkdownSection = {
  /** 1-based position among the sections. */
  index: number;
  /** Heading text without the leading hashes, e.g. "3. Color Palette". */
  heading: string;
  /** Heading plus body, trimmed. */
  content: string;
};

/**
 * Split a markdown document on its `## ` headings. Text before the first `##`
 * (usually the H1 and an intro) becomes a section titled by its H1, or
 * "Introduction" when there is none. Fenced code blocks are not treated as headings.
 */
export function splitSections(markdown: string): MarkdownSection[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const sections: Array<{ heading: string; lines: string[] }> = [];
  let current: { heading: string; lines: string[] } | null = null;
  let inFence = false;
  let intro: string[] = [];

  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = !inFence ? /^##\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (m) {
      if (current) sections.push(current);
      current = { heading: m[1].trim(), lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else {
      intro.push(line);
    }
  }
  if (current) sections.push(current);

  const out: MarkdownSection[] = [];
  const introText = intro.join("\n").trim();
  if (introText) {
    const h1 = /^#\s+(.+?)\s*$/m.exec(introText);
    out.push({ index: 0, heading: h1 ? h1[1].trim() : "Introduction", content: introText });
  }
  for (const s of sections) out.push({ index: 0, heading: s.heading, content: s.lines.join("\n").trim() });
  return out.map((s, i) => ({ ...s, index: i + 1 }));
}

/**
 * Find a section by a loose reference: its 1-based index ("3"), the number that
 * starts its heading ("3" matches "3. Color Palette"), or a case-insensitive
 * substring of the heading ("color"). Returns null when nothing or more than one
 * heading matches a substring.
 */
export function findSection(sections: MarkdownSection[], ref: string): MarkdownSection | null {
  const needle = ref.trim();
  if (!needle) return null;
  if (/^\d+$/.test(needle)) {
    const n = Number(needle);
    const byNumber = sections.find((s) => new RegExp(`^${n}[.)\\s]`).test(s.heading));
    if (byNumber) return byNumber;
    return sections.find((s) => s.index === n) ?? null;
  }
  const lower = needle.toLowerCase();
  const exact = sections.find((s) => s.heading.toLowerCase() === lower);
  if (exact) return exact;
  const partial = sections.filter((s) => s.heading.toLowerCase().includes(lower));
  return partial.length === 1 ? partial[0] : null;
}

/**
 * The reference a caller should pass to get this section back from
 * findSection: the heading's own number when it has one ("6" for
 * "6. Voice & Tone"), otherwise the exact heading text.
 */
export function sectionRef(section: MarkdownSection): string {
  const m = /^(\d+)[.)]/.exec(section.heading);
  return m ? m[1] : section.heading;
}

/** Lowercased search terms, at least two characters each, de-duplicated. */
export function searchTerms(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/[^A-Za-z0-9\u00C0-\u024F'’-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  return Array.from(new Set(terms));
}

/** Number of terms found in the text, weighted so a hit on every term outranks many hits on one. */
export function matchScore(text: string, terms: string[]): number {
  if (!terms.length) return 0;
  const lower = text.toLowerCase();
  let matched = 0;
  let hits = 0;
  for (const t of terms) {
    let idx = lower.indexOf(t);
    if (idx === -1) continue;
    matched += 1;
    while (idx !== -1 && hits < 50) {
      hits += 1;
      idx = lower.indexOf(t, idx + t.length);
    }
  }
  if (matched === 0) return 0;
  return matched * 100 + Math.min(hits, 20);
}

/** A short window of text around the first matching term, with the surrounding whitespace collapsed. */
export function makeSnippet(text: string, terms: string[], radius = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  let pos = -1;
  for (const t of terms) {
    const idx = lower.indexOf(t);
    if (idx !== -1 && (pos === -1 || idx < pos)) pos = idx;
  }
  if (pos === -1) return flat.slice(0, radius * 2) + (flat.length > radius * 2 ? "…" : "");
  const start = Math.max(0, pos - radius);
  const end = Math.min(flat.length, pos + radius);
  return (start > 0 ? "…" : "") + flat.slice(start, end) + (end < flat.length ? "…" : "");
}

export function fmtDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? "—" : d.toISOString().slice(0, 10);
}

/** Render a small key/value list as markdown bullets, skipping empty values. */
export function bullets(entries: Array<[string, unknown]>): string {
  return entries
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `- ${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
    .join("\n");
}
