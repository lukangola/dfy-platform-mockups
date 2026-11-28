/**
 * Google Ads "Connect Google" flow (authorization code grant) — replaces generating the refresh
 * token by hand in the OAuth Playground.
 *
 *   1. GET /api/performance/google/connect?brandId=&origin=  → 302 to
 *      https://accounts.google.com/o/oauth2/v2/auth?client_id&redirect_uri&scope=adwords&access_type=offline&prompt=consent&state
 *   2. The manager picks the Google login that can see the Ads account and allows access.
 *   3. Google redirects to /api/performance/google/callback?code&state
 *      → state checked (one-time, 10 min), code exchanged with the brand's OAuth client for a
 *      refresh token.
 *   4. The refresh token is stored encrypted on the brand's config row; googleAds.ts swaps it for
 *      short-lived access tokens on every sync.
 *
 * The OAuth client must list `{origin}/api/performance/google/callback` under "Authorised redirect
 * URIs". Google Ads has a single API scope; the dashboard only ever runs read reports with it.
 * `prompt=consent` makes Google return a refresh token on every connect (also on a re-connect,
 * which is how an expired token of a consent screen in "Testing" is renewed).
 */
import { randomBytes } from "node:crypto";

interface PendingConnect { brandId: string; origin: string; expiresAt: number }
/** Must match a redirect URI of the OAuth client: `{origin}/api/performance/google/callback` */
export const GOOGLE_CALLBACK_PATH = "/api/performance/google/callback";
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
const pending = new Map<string, PendingConnect>();
const STATE_TTL_MS = 10 * 60_000;

function cleanOrigin(origin: string): string {
  const o = origin.replace(/\/+$/, "");
  if (!/^https?:\/\/[^/?#\s]+$/.test(o)) throw new Error("origin must be an http(s) origin like http://localhost:3000");
  return o;
}

/** Build Google's consent URL and remember the one-time state for the callback. */
export function createGoogleConnectUrl(opts: { brandId: string; clientId: string; origin: string }): string {
  const origin = cleanOrigin(opts.origin);
  pending.forEach((v, k) => { if (v.expiresAt < Date.now()) pending.delete(k); });
  const state = randomBytes(24).toString("hex");
  pending.set(state, { brandId: opts.brandId, origin, expiresAt: Date.now() + STATE_TTL_MS });
  const q = new URLSearchParams({
    client_id: opts.clientId.trim(),
    redirect_uri: `${origin}${GOOGLE_CALLBACK_PATH}`,
    response_type: "code",
    scope: GOOGLE_ADS_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

/** Consume the state; returns the brand it was issued for, or null if unknown/expired. */
export function takeGoogleConnectState(state: string): PendingConnect | null {
  const p = pending.get(state);
  pending.delete(state);
  return p && p.expiresAt >= Date.now() ? p : null;
}

/** Step 3: swap the one-time code for a refresh token. Never logs or returns anything else. */
export async function exchangeGoogleCode(opts: { clientId: string; clientSecret: string; code: string; origin: string }): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: opts.clientId.trim(), client_secret: opts.clientSecret, code: opts.code,
      grant_type: "authorization_code", redirect_uri: `${cleanOrigin(opts.origin)}${GOOGLE_CALLBACK_PATH}`,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { refresh_token?: string; scope?: string; error?: string; error_description?: string };
  if (!res.ok) throw new Error(`Google OAuth: ${body.error_description ?? body.error ?? res.statusText}`);
  if (!body.refresh_token) throw new Error("Google returned no refresh token — remove Inana Reporting under myaccount.google.com/permissions and connect again");
  if (body.scope && !body.scope.split(" ").includes(GOOGLE_ADS_SCOPE)) throw new Error("Google Ads access was not ticked on Google's consent screen — connect again and allow it");
  return body.refresh_token;
}
