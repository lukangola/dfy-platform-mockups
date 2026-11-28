/**
 * Personal access tokens — the credential behind the Inana MCP server.
 *
 * Format: `inana_` + 40 hex chars (160 bits). Only the SHA-256 hash is stored;
 * the plaintext is returned exactly once from `createApiToken`. Verification
 * hashes the presented token, loads the row, checks revoked/expired, and then
 * builds the same AuthContext a browser session gets, so brand access rules
 * (server/lib/brandAccess.ts) apply unchanged.
 */
import crypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db.js";
import { loadAuthContextForUser, type AuthContext } from "./auth.js";

export const TOKEN_PREFIX = "inana_";
const TOKEN_BYTES = 20; // 40 hex chars
const PREFIX_DISPLAY_CHARS = 12; // "inana_" + 6 hex: enough to tell tokens apart, useless to an attacker
const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export function generateApiToken(): string {
  return TOKEN_PREFIX + crypto.randomBytes(TOKEN_BYTES).toString("hex");
}

export function hashApiToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function displayPrefix(token: string): string {
  return token.slice(0, PREFIX_DISPLAY_CHARS);
}

/** True when the string has the shape of one of our tokens (cheap pre-check before hashing + a DB round trip). */
export function looksLikeApiToken(raw: string): boolean {
  return new RegExp(`^${TOKEN_PREFIX}[0-9a-f]{${TOKEN_BYTES * 2}}$`).test(raw);
}

/** Pull the bearer token out of an Authorization header, or null. */
export function readBearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(value);
  return m ? m[1] : null;
}

export type ApiTokenSummary = {
  id: string;
  name: string;
  tokenPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
};

function summarize(row: schema.ApiToken): ApiTokenSummary {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
  };
}

/** Mint a token for a user. The returned `token` is the only time the plaintext exists. */
export async function createApiToken(args: {
  userId: string;
  name: string;
  expiresAt?: Date | null;
}): Promise<{ token: string; summary: ApiTokenSummary }> {
  const token = generateApiToken();
  const [row] = await db
    .insert(schema.apiTokens)
    .values({
      userId: args.userId,
      name: args.name,
      tokenHash: hashApiToken(token),
      tokenPrefix: displayPrefix(token),
      expiresAt: args.expiresAt ?? null,
    })
    .returning();
  return { token, summary: summarize(row) };
}

/** Active (not revoked) tokens of a user, newest first. */
export async function listApiTokens(userId: string): Promise<ApiTokenSummary[]> {
  const rows = await db
    .select()
    .from(schema.apiTokens)
    .where(and(eq(schema.apiTokens.userId, userId), isNull(schema.apiTokens.revokedAt)))
    .orderBy(desc(schema.apiTokens.createdAt));
  return rows.map(summarize);
}

/** Revoke one of the user's tokens. Returns false when no active token with that id belongs to the user. */
export async function revokeApiToken(userId: string, tokenId: string): Promise<boolean> {
  const updated = await db
    .update(schema.apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.apiTokens.id, tokenId), eq(schema.apiTokens.userId, userId), isNull(schema.apiTokens.revokedAt)))
    .returning({ id: schema.apiTokens.id });
  return updated.length > 0;
}

export type VerifiedApiToken = { auth: AuthContext; tokenId: string; expiresAt: Date | null };

/**
 * Resolve a presented token to an AuthContext. Null for anything that should
 * be a 401: malformed, unknown, revoked, expired, or an orphaned user.
 * Touches `last_used_at` at most every five minutes so the hot path stays one SELECT.
 */
export async function verifyApiToken(token: string): Promise<VerifiedApiToken | null> {
  if (!looksLikeApiToken(token)) return null;
  const [row] = await db
    .select()
    .from(schema.apiTokens)
    .where(eq(schema.apiTokens.tokenHash, hashApiToken(token)))
    .limit(1);
  if (!row || row.revokedAt) return null;
  const now = new Date();
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;

  const auth = await loadAuthContextForUser(row.userId, row.id);
  if (!auth) return null;

  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > LAST_USED_WRITE_INTERVAL_MS) {
    // Fire-and-forget: a lost timestamp is harmless, a slow write must not delay the tool call.
    void db
      .update(schema.apiTokens)
      .set({ lastUsedAt: now })
      .where(eq(schema.apiTokens.id, row.id))
      .catch((err: unknown) => console.error("[api-tokens] last_used_at update failed:", err));
  }
  return { auth, tokenId: row.id, expiresAt: row.expiresAt };
}
