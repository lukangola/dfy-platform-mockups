import { describe, expect, it } from "vitest";
import { displayPrefix, generateApiToken, hashApiToken, looksLikeApiToken, readBearerToken, TOKEN_PREFIX } from "./apiTokens.js";

describe("api tokens", () => {
  it("generates tokens with the inana_ prefix and 40 hex chars", () => {
    const t = generateApiToken();
    expect(t.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(t).toHaveLength(TOKEN_PREFIX.length + 40);
    expect(looksLikeApiToken(t)).toBe(true);
    expect(generateApiToken()).not.toBe(t);
  });

  it("rejects malformed tokens before hashing", () => {
    expect(looksLikeApiToken("")).toBe(false);
    expect(looksLikeApiToken("inana_short")).toBe(false);
    expect(looksLikeApiToken("other_" + "a".repeat(40))).toBe(false);
    expect(looksLikeApiToken("inana_" + "g".repeat(40))).toBe(false);
  });

  it("hashes deterministically and never stores the plaintext", () => {
    const t = generateApiToken();
    expect(hashApiToken(t)).toBe(hashApiToken(t));
    expect(hashApiToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashApiToken(t)).not.toContain(t.slice(6));
    expect(displayPrefix(t)).toBe(t.slice(0, 12));
  });

  it("reads a bearer token from the Authorization header", () => {
    expect(readBearerToken("Bearer abc")).toBe("abc");
    expect(readBearerToken("bearer   abc  ")).toBe("abc");
    expect(readBearerToken(["Bearer first", "Bearer second"])).toBe("first");
    expect(readBearerToken("Basic abc")).toBeNull();
    expect(readBearerToken(undefined)).toBeNull();
    expect(readBearerToken("Bearer")).toBeNull();
  });
});
