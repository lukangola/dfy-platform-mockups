/**
 * Replace a product's name inside every string of a JSON value.
 *
 * A product's stored research (angle names, resonance statements, message
 * rewrites, ad copy) is generated with the product name baked into the prose.
 * When the product is renamed — or duplicated under a new name — those texts
 * must follow, otherwise every creative regenerated from them still carries
 * the old name. This walks the whole JSON tree and swaps exact occurrences in
 * strings only; keys, numbers and URLs stay untouched.
 *
 * Pairs are applied longest-`from` first, so a specific variant such as
 * "Timeless Glow Discovery Set" is handled before the plain "Timeless Glow Set"
 * that it contains. Pairs with a `from` shorter than 3 characters, or where
 * `from` equals `to`, are ignored — a one-letter product name would otherwise
 * rewrite half the document.
 */
export type NameReplacement = { from: string; to: string };

export function replaceInJsonStrings<T>(value: T, pairs: NameReplacement[]): { value: T; count: number } {
  const active = pairs
    .map((p) => ({ from: p.from.trim(), to: p.to.trim() }))
    .filter((p) => p.from.length >= 3 && p.from !== p.to)
    .sort((a, b) => b.from.length - a.from.length);
  if (active.length === 0) return { value, count: 0 };

  let count = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      let out = v;
      for (const p of active) {
        const parts = out.split(p.from);
        if (parts.length > 1) {
          count += parts.length - 1;
          out = parts.join(p.to);
        }
      }
      return out;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      const next: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) next[k] = walk(x);
      return next;
    }
    return v;
  };
  return { value: walk(value) as T, count };
}
