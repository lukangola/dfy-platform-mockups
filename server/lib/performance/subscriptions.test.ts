// server/lib/performance/subscriptions.test.ts
import { describe, expect, it } from "vitest";
import { looksLikeSubscription, orderIntervalDays, planIntervalDays, subscriptionKind } from "./subscriptions.js";

describe("subscriptionKind", () => {
  it("is null for a plain web order", () => {
    expect(subscriptionKind({ tags: "", source_name: "web" })).toBeNull();
    expect(subscriptionKind({})).toBeNull();
    expect(subscriptionKind({ tags: "VIP, Gift", source_name: "shopify_draft_order" })).toBeNull();
  });
  it("reads the first-order tag (any case, among other tags)", () => {
    expect(subscriptionKind({ tags: "Subscription First Order, Subscription Order: 1, Subscription", source_name: "web" })).toBe("first");
    expect(subscriptionKind({ tags: "vip,subscription first order" })).toBe("first");
  });
  it("reads a renewal from the order source or from the tag", () => {
    expect(subscriptionKind({ tags: "", source_name: "subscription_contract_checkout_one" })).toBe("renewal");
    expect(subscriptionKind({ tags: "", source_name: "subscription_contract" })).toBe("renewal");
    expect(subscriptionKind({ tags: "Subscription Recurring Order, Subscription Order: 4", source_name: "web" })).toBe("renewal");
  });
  it("lets the app's order source win over a first-order tag", () => {
    expect(subscriptionKind({ tags: "Subscription First Order", source_name: "subscription_contract_checkout_one" })).toBe("renewal");
  });
});

describe("looksLikeSubscription", () => {
  it("is true for marked orders and for any tag that mentions subscriptions", () => {
    expect(looksLikeSubscription({ tags: "Subscription First Order" })).toBe(true);
    expect(looksLikeSubscription({ source_name: "subscription_contract" })).toBe(true);
    expect(looksLikeSubscription({ tags: "Loop Subscription" })).toBe(true);
    expect(looksLikeSubscription({ tags: "VIP", source_name: "web" })).toBe(false);
  });
});

describe("planIntervalDays", () => {
  it("reads number and unit from the plan name, a month as 30 days", () => {
    expect(planIntervalDays("Every 2 Months")).toBe(60);
    expect(planIntervalDays("Every 4 Months")).toBe(120);
    expect(planIntervalDays("Every 6 Months")).toBe(180);
    expect(planIntervalDays("Delivery every 6 weeks")).toBe(42);
    expect(planIntervalDays("Deliver every 30 Days")).toBe(30);
    expect(planIntervalDays("Every three months, save 15%")).toBe(90);
    expect(planIntervalDays("1 month subscription")).toBe(30);
    expect(planIntervalDays("3-month plan")).toBe(90);
  });
  it("reads plain words", () => {
    expect(planIntervalDays("Monthly")).toBe(30);
    expect(planIntervalDays("Every month")).toBe(30);
    expect(planIntervalDays("Weekly delivery")).toBe(7);
    expect(planIntervalDays("Quarterly")).toBe(90);
    expect(planIntervalDays("Annual plan")).toBe(365);
    expect(planIntervalDays("Every other month")).toBe(60);
  });
  it("is null when the name states no interval", () => {
    expect(planIntervalDays("Subscribe & save")).toBeNull();
    expect(planIntervalDays("")).toBeNull();
    expect(planIntervalDays(null)).toBeNull();
  });
});

describe("orderIntervalDays", () => {
  it("takes the shortest known interval", () => {
    expect(orderIntervalDays([null, 120, 60])).toBe(60);
    expect(orderIntervalDays([null, null])).toBeNull();
    expect(orderIntervalDays([])).toBeNull();
  });
});
