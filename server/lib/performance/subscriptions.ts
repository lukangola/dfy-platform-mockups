// server/lib/performance/subscriptions.ts
/**
 * How a Shopify order is recognised as a subscription order, from fields the read-only orders
 * permission already returns (checked against Skio at Guests on Earth; Recharge writes the same tags):
 *   renewal — created by the subscription app: source_name "subscription_contract…", or the tag
 *             "Subscription Recurring Order"
 *   first   — placed by the customer at checkout with a subscription plan: the tag
 *             "Subscription First Order", or a line item that carries a selling plan
 * The selling plan itself is not in the REST order; for orders that look like subscriptions it is
 * read through one GraphQL lookup per batch (shopify.ts) and its name gives the interval.
 */

/** The part of a Shopify REST order the subscription markers are read from. */
export interface SubscriptionPart {
  tags?: string | null;
  source_name?: string | null;
}
export type SubscriptionKind = "first" | "renewal";

function tagsOf(order: SubscriptionPart): string[] {
  return String(order.tags ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
}

/** From the REST fields alone; null = no marker (the selling-plan lookup may still say "first"). */
export function subscriptionKind(order: SubscriptionPart): SubscriptionKind | null {
  const tags = tagsOf(order);
  const source = String(order.source_name ?? "").toLowerCase();
  if (source.startsWith("subscription_contract") || tags.some((t) => /subscription recurring order|recurring subscription/.test(t))) return "renewal";
  if (tags.some((t) => /subscription first order|first subscription/.test(t))) return "first";
  return null;
}

/** Worth a selling-plan lookup: a marker above, or any tag that mentions subscriptions. */
export function looksLikeSubscription(order: SubscriptionPart): boolean {
  return subscriptionKind(order) != null || tagsOf(order).some((t) => t.includes("subscri"));
}

const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12 };

/**
 * Days between deliveries from a selling plan name: "Every 2 Months" → 60, "Delivery every 6 weeks" → 42,
 * "Monthly" → 30, "Quarterly" → 90. A month counts as 30 days. null when the name states no interval.
 */
export function planIntervalDays(name: string | null | undefined): number | null {
  const s = String(name ?? "").toLowerCase();
  if (!s.trim()) return null;
  const m = s.match(/(\d+|one|two|three|four|five|six|twelve)[\s-]*(day|week|month|year)/);
  if (m) {
    const n = WORDS[m[1]] ?? Number(m[1]);
    return n > 0 ? n * UNIT_DAYS[m[2]] : null;
  }
  if (/\b(bi-?monthly|every other month)\b/.test(s)) return 60;
  if (/\bquarter/.test(s)) return 90;
  if (/\b(annual|yearly)/.test(s)) return 365;
  const unit = s.match(/\b(?:every|each|per)\s+(day|week|month|year)\b/) ?? s.match(/\b(dai|week|month)ly\b/);
  if (unit) return UNIT_DAYS[unit[1] === "dai" ? "day" : unit[1]];
  return null;
}

/** The order's interval: the shortest among its subscription lines; null when none is known. */
export function orderIntervalDays(lineIntervals: Array<number | null>): number | null {
  const known = lineIntervals.filter((v): v is number => v != null && v > 0);
  return known.length ? Math.min(...known) : null;
}
