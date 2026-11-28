// server/lib/performance/margins.ts
/**
 * Fallback gross margin of a product line, as a fraction (0.75 = 75 %). Used for line items
 * without a Shopify unit cost: cost of goods = line net × (1 − margin). The client converts
 * the percent the user types; the server only accepts fractions.
 */
export function parseMargin(v: unknown, what: string): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "string" && !v.trim()) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 0.99) throw new Error(`${what}: fallback margin must be between 0% and 99%`);
  return Math.round(n * 10000) / 10000;
}
