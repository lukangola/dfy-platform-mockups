import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { codeExchangeForm, shopifyShopHost, verifyShopifyCallbackHmac } from "./shopifyOAuth.js";

describe("codeExchangeForm", () => {
  it("asks Shopify for an expiring token (apps created from 1 Dec 2026 get a 403 otherwise)", () => {
    expect(codeExchangeForm("id", "secret", "code-1")).toEqual({
      client_id: "id", client_secret: "secret", code: "code-1", expiring: "1",
    });
  });
});

describe("shopifyShopHost", () => {
  it("normalises handles and URLs to the myshopify host", () => {
    expect(shopifyShopHost("my-shop")).toBe("my-shop.myshopify.com");
    expect(shopifyShopHost("https://My-Shop.myshopify.com/admin")).toBe("my-shop.myshopify.com");
  });
});

describe("verifyShopifyCallbackHmac", () => {
  const secret = "test-secret";
  const sign = (q: Record<string, string>) =>
    createHmac("sha256", secret).update(Object.keys(q).sort().map((k) => `${k}=${q[k]}`).join("&")).digest("hex");

  it("accepts a query signed with the client secret and rejects a tampered one", () => {
    const q = { code: "abc", shop: "my-shop.myshopify.com", state: "s1", timestamp: "1796832000" };
    const hmac = sign(q);
    expect(verifyShopifyCallbackHmac({ ...q, hmac }, secret)).toBe(true);
    expect(verifyShopifyCallbackHmac({ ...q, shop: "other.myshopify.com", hmac }, secret)).toBe(false);
    expect(verifyShopifyCallbackHmac({ ...q, hmac: "nope" }, secret)).toBe(false);
  });
});
