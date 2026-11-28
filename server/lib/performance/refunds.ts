// server/lib/performance/refunds.ts
/** The part of a Shopify REST order the refund total is read from. */
export interface RefundsPart {
  refunds?: Array<{ refund_line_items?: Array<{ subtotal?: string | number | null }> | null }> | null;
}

/**
 * Net sales refunded on an order: Σ refund_line_items[].subtotal over all refunds (after discounts,
 * without tax and shipping — the same basis as the order's subtotal_price). Shipping-only refunds
 * carry no line items and do not reduce net sales. Rounded to cents.
 */
export function refundedNet(order: RefundsPart): number {
  let sum = 0;
  for (const r of order.refunds ?? []) {
    for (const li of r.refund_line_items ?? []) {
      const v = Number(li.subtotal ?? 0);
      if (Number.isFinite(v)) sum += v;
    }
  }
  // epsilon: 19.99 + 5 + 10.015 sums to 35.00499999… in floats; round half up like the cents shown in Shopify
  return Math.round((sum + 1e-9) * 100) / 100;
}
