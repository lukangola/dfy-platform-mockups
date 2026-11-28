// server/lib/performance/refunds.test.ts
import { describe, expect, it } from "vitest";
import { refundedNet } from "./refunds.js";

describe("refundedNet", () => {
  it("is 0 without refunds", () => {
    expect(refundedNet({})).toBe(0);
    expect(refundedNet({ refunds: [] })).toBe(0);
  });
  it("sums the subtotal of every refunded line across refunds (strings or numbers)", () => {
    expect(refundedNet({
      refunds: [
        { refund_line_items: [{ subtotal: "19.99" }, { subtotal: 5 }] },
        { refund_line_items: [{ subtotal: "10.015" }] },
      ],
    })).toBe(35.01);
  });
  it("ignores refunds without line items (shipping-only refunds) and bad numbers", () => {
    expect(refundedNet({ refunds: [{ refund_line_items: [] }, { refund_line_items: [{ subtotal: "x" }] }, {}] })).toBe(0);
  });
});
