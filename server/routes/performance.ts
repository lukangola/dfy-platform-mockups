/**
 * Performance dashboard routes — managers + admins, brand-scoped.
 *
 *   GET  /api/performance/config?brandId=        → { config, sync[] }   economics, source, connection state, freshness
 *   PUT  /api/performance/config?brandId=        → { config }           save config / credentials (secrets encrypted at rest)
 *   POST /api/performance/test?brandId=&source=  → { result }           credential check against Shopify / Amazon / Meta / Google
 *   POST /api/performance/sync?brandId=[&full=1|&history=1] → 202 { started }  run a sync now (full = wipe + backfill; history = re-pull Shopify orders from the backfill start without wiping)
 *   GET  /api/performance/status?brandId=        → { sync[], running }  poll while a sync runs
 *   GET  /api/performance/hours?brandId=&from=&to= → { dataset, source } hourly buckets in [from, to]
 *   GET  /api/performance/cohorts?brandId=&region=CA|US|OTH|all → CohortResponse  offer economics (cohort LTV vs CAC)
 *   GET  /api/performance/retention?brandId=&region=CA|US|OTH|all → RetentionResponse  repeat purchases and subscriptions
 *   GET  /api/performance/creatives?brandId=&from=YYYY-MM-DD&to=YYYY-MM-DD → CreativesResponse  ad-level Meta numbers for the Creatives page
 *   GET  /api/performance/creatives/enrich?brandId=          → { job, progress }   ad records: how far, what runs
 *   POST /api/performance/creatives/enrich?brandId=&action=record|propose|map[&limit=] → 202 { started }
 *   GET  /api/performance/creatives/record?brandId=&key=     → { detail }  one creative in full: record, evidence, transcript, copy
 *   GET  /api/performance/creatives/briefs?brandId=          → { briefs }  briefs written for suggested iterations (Ad Pipeline cards)
 *   POST /api/performance/creatives/brief?brandId=           { request: { key, kind: "gap" | "hooks", field?, value? }, from, to } → { entry }  Claude writes one brief (on click only)
 *   PUT  /api/performance/creatives/taxonomy?brandId=        { taxonomy, confirm } → { taxonomy }  edit / confirm the brand's lists
 *   PUT  /api/performance/creatives/tags?brandId=&key=       { values: { angle: ["SCENT"] | null }, parent, checked } → { tags }  a person sets or checks values
 *   GET  /api/performance/shopify/install?brandId=&origin= → 302 to Shopify's authorize page (Partner app install flow)
 *   GET  /api/performance/shopify/callback?code&hmac&shop&state → stores the token, 302 back to the dashboard
 *   GET  /api/performance/google/connect?brandId=&origin=  → 302 to Google's consent page ("Connect Google")
 *   GET  /api/performance/google/callback?code&state        → stores the refresh token, 302 back to the dashboard
 *
 * Per-brand lock: every brand-scoped route answers 403 { locked: true } until an admin unlocks the
 * brand (brands.performance_enabled, Settings → Clients). The OAuth callbacks only finish a flow
 * that a brand-scoped route started, so they need no separate check.
 */
import { eq } from "drizzle-orm";
import { type Request, type Response, Router } from "express";
import { db, schema } from "../lib/db.js";
import { requireManager } from "../lib/auth.js";
import { canSeeBrand } from "../lib/brandAccess.js";
import { getClientConfig, publicConfig, saveClientConfig, type ConfigPatch } from "../lib/performance/config.js";
import { getDataSource } from "../lib/performance/source.js";
import { clearBrandData, getSyncStates, isSyncRunning, requestMetaRepull, runBrandSync } from "../lib/performance/sync.js";
import { clearCohortCache, cohortReport } from "../lib/performance/cohorts.js";
import { clearRetentionCache, retentionReport } from "../lib/performance/retention.js";
import { creativesReport } from "../lib/performance/creatives.js";
import { acceptCreatives, creativeDetail, enrichJob, enrichProgress, getTaxonomyState, saveTaxonomyState, setManualTags, startEnrich, tagsForBrowser, type EnrichAction, type TagPatch } from "../lib/performance/creativeEnrich.js";
import { BriefError, listBriefs, writeBrief } from "../lib/performance/iterationBrief.js";
import { normalizeTaxonomy } from "../../shared/performance/creativeTags.js";
import { readRequest } from "../../shared/performance/iterationBrief.js";
import { REQUIRED_SCOPES, forgetShopifyToken, testShopify } from "../lib/performance/shopify.js";
import { createShopifyInstallUrl, exchangeShopifyCode, shopifyShopHost, storeShopifyTokens, takeShopifyInstallState, verifyShopifyCallbackHmac } from "../lib/performance/shopifyOAuth.js";
import { testMeta } from "../lib/performance/meta.js";
import { testGoogle } from "../lib/performance/googleAds.js";
import { createGoogleConnectUrl, exchangeGoogleCode, takeGoogleConnectState } from "../lib/performance/googleOAuth.js";
import { testAmazon } from "../lib/performance/amazon.js";
import { hasSecretsKey } from "../lib/performance/secrets.js";

export const performanceRouter: Router = Router();

performanceRouter.use(requireManager);

/** Resolves the brand for the request, enforcing team + brand visibility (404 on denial, no existence leak)
 *  and the per-brand unlock (403 { locked: true } until an admin turns Performance on for the brand). */
async function loadBrand(req: Request, res: Response) {
  const brandId = typeof req.query.brandId === "string" ? req.query.brandId : "";
  if (!brandId) { res.status(400).json({ error: "brandId is required" }); return null; }
  const auth = req.auth!;
  const [brand] = await db.select().from(schema.brands).where(eq(schema.brands.id, brandId)).limit(1);
  if (!brand || brand.teamId !== auth.team.id || !(await canSeeBrand(auth.user.id, auth.role, brandId))) {
    res.status(404).json({ error: "Brand not found" });
    return null;
  }
  if (!brand.performanceEnabled) {
    res.status(403).json({ error: "Performance is locked for this brand. An admin can unlock it in Settings → Clients.", locked: true });
    return null;
  }
  return brand;
}

function shapeSync(rows: Awaited<ReturnType<typeof getSyncStates>>) {
  return rows.map((r) => ({
    source: r.source, status: r.status, lastStartedAt: r.lastStartedAt, lastSyncedAt: r.lastSyncedAt,
    rowsTotal: r.rowsTotal, error: r.error,
  }));
}

function fail(res: Response, err: unknown) {
  res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
}

performanceRouter.get("/config", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const config = await getClientConfig(brand.id, brand.name);
    res.json({ config: publicConfig(config), sync: shapeSync(await getSyncStates(brand.id)), running: isSyncRunning(brand.id), secretsKeySet: hasSecretsKey() });
  } catch (err) { fail(res, err); }
});

performanceRouter.put("/config", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const patch = (req.body ?? {}) as ConfigPatch;
    const touchesSecret = ["shopifyToken", "shopifyClientSecret", "amazonClientSecret", "amazonRefreshToken", "metaToken", "googleDeveloperToken", "googleClientSecret", "googleRefreshToken"].some((k) => typeof (patch as Record<string, unknown>)[k] === "string" && (patch as Record<string, unknown>)[k] !== "");
    if (touchesSecret && !hasSecretsKey()) {
      res.status(400).json({ error: "CONNECTIONS_KEY is not set in .env.local — credentials can't be stored encrypted. Generate one: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"" });
      return;
    }
    const before = typeof patch.metaExcludeTraffic === "boolean" ? await getClientConfig(brand.id, brand.name) : null;
    await saveClientConfig(brand.id, patch);
    clearCohortCache(brand.id);
    clearRetentionCache(brand.id);
    const config = await getClientConfig(brand.id, brand.name);
    // Traffic campaigns in or out: past spend changes too, so Meta's history is read again
    if (before && before.meta.excludeTraffic !== config.meta.excludeTraffic && config.dataSource === "live") {
      await requestMetaRepull(brand.id);
      void runBrandSync(brand.id, brand.name);
    }
    res.json({ config: publicConfig(config) });
  } catch (err) { fail(res, err); }
});

/**
 * Shopify install flow for an app that lives in a Partner organization (see shopifyOAuth.ts).
 * `origin` is the browser's origin (the app is reached through the Vite proxy, so the API can't
 * derive it from the request); it must match the redirect URL entered in the app's settings.
 */
performanceRouter.get("/shopify/install", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const config = await getClientConfig(brand.id, brand.name);
    const { shopDomain, clientId, clientSecret } = config.shopify;
    if (!shopDomain || !clientId || !clientSecret) { res.status(400).json({ error: "Save the shop domain, Client ID and Client secret first" }); return; }
    const origin = process.env.PUBLIC_APP_URL ?? (typeof req.query.origin === "string" ? req.query.origin : "");
    res.redirect(302, createShopifyInstallUrl({ brandId: brand.id, shopDomain, clientId, scopes: REQUIRED_SCOPES, origin }));
  } catch (err) { fail(res, err); }
});

performanceRouter.get("/shopify/callback", async (req, res) => {
  const q = req.query as Record<string, unknown>;
  const pending = takeShopifyInstallState(typeof q.state === "string" ? q.state : "");
  if (!pending) {
    res.status(400).type("text/plain").send("This Shopify install link has expired or was already used. Go back to Inana and click \"Install on store\" again.");
    return;
  }
  const back = (params: Record<string, string>) => res.redirect(302, `${pending.origin}/workspace/performance?${new URLSearchParams(params).toString()}`);
  try {
    const auth = req.auth!;
    const [brand] = await db.select().from(schema.brands).where(eq(schema.brands.id, pending.brandId)).limit(1);
    if (!brand || brand.teamId !== auth.team.id || !(await canSeeBrand(auth.user.id, auth.role, brand.id))) throw new Error("Brand not found");
    const config = await getClientConfig(brand.id, brand.name);
    const { shopDomain, clientId, clientSecret } = config.shopify;
    if (!shopDomain || !clientId || !clientSecret) throw new Error("Shopify credentials were changed while installing — save them and try again");
    if (!verifyShopifyCallbackHmac(q, clientSecret)) throw new Error("Shopify's callback signature did not match the Client secret");
    const shop = typeof q.shop === "string" ? q.shop.toLowerCase() : "";
    if (shop !== pending.shop || shop !== shopifyShopHost(shopDomain)) throw new Error(`The install came back from ${shop || "an unknown shop"}, expected ${pending.shop}`);
    const code = typeof q.code === "string" ? q.code : "";
    if (!code) throw new Error("Shopify did not return an authorization code");
    const tokens = await exchangeShopifyCode(shop, clientId, clientSecret, code);
    await storeShopifyTokens(brand.id, tokens, true);
    forgetShopifyToken(brand.id);
    back({ shopify: "installed" });
  } catch (err) {
    back({ shopify: "error", message: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
  }
});

/**
 * "Connect Google": Google's own consent page instead of a hand-made refresh token (see
 * googleOAuth.ts). Needs the OAuth client id + secret saved first; `origin` as for Shopify.
 */
performanceRouter.get("/google/connect", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    if (!hasSecretsKey()) { res.status(400).json({ error: "CONNECTIONS_KEY is not set in .env.local — the refresh token can't be stored encrypted" }); return; }
    const config = await getClientConfig(brand.id, brand.name);
    const { clientId, clientSecret } = config.google;
    if (!clientId || !clientSecret) { res.status(400).json({ error: "Save the OAuth client id and client secret first" }); return; }
    const origin = process.env.PUBLIC_APP_URL ?? (typeof req.query.origin === "string" ? req.query.origin : "");
    res.redirect(302, createGoogleConnectUrl({ brandId: brand.id, clientId, origin }));
  } catch (err) { fail(res, err); }
});

performanceRouter.get("/google/callback", async (req, res) => {
  const q = req.query as Record<string, unknown>;
  const pending = takeGoogleConnectState(typeof q.state === "string" ? q.state : "");
  if (!pending) {
    res.status(400).type("text/plain").send("This Google connect link has expired or was already used. Go back to Inana and click \"Connect Google\" again.");
    return;
  }
  const back = (params: Record<string, string>) => res.redirect(302, `${pending.origin}/workspace/performance?${new URLSearchParams(params).toString()}`);
  try {
    const auth = req.auth!;
    const [brand] = await db.select().from(schema.brands).where(eq(schema.brands.id, pending.brandId)).limit(1);
    if (!brand || brand.teamId !== auth.team.id || !(await canSeeBrand(auth.user.id, auth.role, brand.id))) throw new Error("Brand not found");
    if (typeof q.error === "string") throw new Error(q.error === "access_denied" ? "Access was not allowed on Google's consent screen" : `Google: ${q.error}`);
    const config = await getClientConfig(brand.id, brand.name);
    const { clientId, clientSecret } = config.google;
    if (!clientId || !clientSecret) throw new Error("The OAuth client was changed while connecting — save it and try again");
    const code = typeof q.code === "string" ? q.code : "";
    if (!code) throw new Error("Google did not return an authorization code");
    const refreshToken = await exchangeGoogleCode({ clientId, clientSecret, code, origin: pending.origin });
    await saveClientConfig(brand.id, { googleRefreshToken: refreshToken });
    back({ google: "connected" });
  } catch (err) {
    back({ google: "error", message: (err instanceof Error ? err.message : String(err)).slice(0, 300) });
  }
});

performanceRouter.post("/test", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const source = String(req.query.source ?? "");
    const config = await getClientConfig(brand.id, brand.name);
    const result = source === "shopify" ? await testShopify(config)
      : source === "meta" ? await testMeta(config)
      : source === "google" ? await testGoogle(config)
      : source === "amazon" ? await testAmazon(config)
      : null;
    if (!result) { res.status(400).json({ error: "source must be shopify | amazon | meta | google" }); return; }
    res.json({ result });
  } catch (err) {
    // Credential problems are expected here — report as 200 with ok:false so the UI shows the message inline.
    res.json({ result: { ok: false, error: err instanceof Error ? err.message : String(err) } });
  }
});

performanceRouter.post("/sync", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    if (isSyncRunning(brand.id)) { res.status(202).json({ started: false, running: true }); return; }
    const full = req.query.full === "1";
    const history = !full && req.query.history === "1";
    if (full) await clearBrandData(brand.id);
    void runBrandSync(brand.id, brand.name, { full, history, adsForce: true });
    res.status(202).json({ started: true, running: true, full, history });
  } catch (err) { fail(res, err); }
});

performanceRouter.get("/status", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    res.json({ sync: shapeSync(await getSyncStates(brand.id)), running: isSyncRunning(brand.id) });
  } catch (err) { fail(res, err); }
});

performanceRouter.get("/hours", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const from = Number(req.query.from), to = Number(req.query.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
      res.status(400).json({ error: "from and to must be epoch milliseconds with to >= from" }); return;
    }
    const config = await getClientConfig(brand.id, brand.name);
    const dataset = await getDataSource(config).fetchHours(from, to);
    res.json({ dataset, source: config.dataSource });
  } catch (err) { fail(res, err); }
});

performanceRouter.get("/cohorts", async (req, res) => {
  let brandName = "unknown brand";
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    brandName = brand.name;
    const config = await getClientConfig(brand.id, brand.name);
    if (config.dataSource !== "live") { res.status(400).json({ error: "Offer economics needs live data (connect Shopify first)" }); return; }
    const r = typeof req.query.region === "string" ? req.query.region : "all";
    if (r !== "all" && r !== "OTH" && !config.regions.some((x) => x.key === r)) { res.status(400).json({ error: `Unknown region "${r}"` }); return; }
    const region = r === "all" ? null : r;
    const t = Date.now();
    const report = await cohortReport(config, region);
    if (Date.now() - t > 3000) console.warn(`[performance] cohorts for ${brand.name} took ${Date.now() - t} ms`);
    res.json(report);
  } catch (err) {
    console.error(`[performance] cohorts failed for ${brandName}`, err);
    fail(res, err);
  }
});

performanceRouter.get("/retention", async (req, res) => {
  let brandName = "unknown brand";
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    brandName = brand.name;
    const config = await getClientConfig(brand.id, brand.name);
    if (config.dataSource !== "live") { res.status(400).json({ error: "Retention needs live data (connect Shopify first)" }); return; }
    const r = typeof req.query.region === "string" ? req.query.region : "all";
    if (r !== "all" && r !== "OTH" && !config.regions.some((x) => x.key === r)) { res.status(400).json({ error: `Unknown region "${r}"` }); return; }
    const t = Date.now();
    const report = await retentionReport(config, r === "all" ? null : r);
    if (Date.now() - t > 5000) console.warn(`[performance] retention for ${brand.name} took ${Date.now() - t} ms`);
    res.json(report);
  } catch (err) {
    console.error(`[performance] retention failed for ${brandName}`, err);
    fail(res, err);
  }
});

performanceRouter.get("/creatives", async (req, res) => {
  let brandName = "unknown brand";
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    brandName = brand.name;
    const config = await getClientConfig(brand.id, brand.name);
    if (config.dataSource !== "live") { res.status(400).json({ error: "Creatives needs live data (connect Meta first)" }); return; }
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from = typeof req.query.from === "string" ? req.query.from : "";
    const to = typeof req.query.to === "string" ? req.query.to : "";
    if (!day.test(from) || !day.test(to) || to < from) { res.status(400).json({ error: "from and to must be YYYY-MM-DD with to >= from" }); return; }
    const t = Date.now();
    const report = await creativesReport(config, from, to);
    if (Date.now() - t > 3000) console.warn(`[performance] creatives for ${brand.name} took ${Date.now() - t} ms`);
    res.json(report);
  } catch (err) {
    console.error(`[performance] creatives failed for ${brandName}`, err);
    fail(res, err);
  }
});

performanceRouter.get("/creatives/enrich", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    res.json({ job: enrichJob(brand.id), progress: await enrichProgress(brand.id) });
  } catch (err) { fail(res, err); }
});

performanceRouter.post("/creatives/enrich", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const action = String(req.query.action ?? "") as EnrichAction;
    if (!["record", "propose", "map"].includes(action)) { res.status(400).json({ error: "action must be record, propose or map" }); return; }
    const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) { res.status(400).json({ error: "limit must be a positive whole number" }); return; }
    const config = await getClientConfig(brand.id, brand.name);
    if (!config.meta.token) { res.status(400).json({ error: "Connect Meta first" }); return; }
    const started = startEnrich(config, action, { limit });
    res.status(started ? 202 : 409).json({ started, job: enrichJob(brand.id) });
  } catch (err) { fail(res, err); }
});

performanceRouter.put("/creatives/taxonomy", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const body = (req.body ?? {}) as { taxonomy?: unknown; confirm?: boolean; dropPending?: boolean };
    const current = await getTaxonomyState(brand.id);
    const taxonomy = body.taxonomy !== undefined ? normalizeTaxonomy(body.taxonomy) : current.taxonomy;
    const confirm = body.confirm === true;
    if (confirm && (!taxonomy.angles.length || !taxonomy.profiles.length)) { res.status(400).json({ error: "The lists need at least one angle and one customer profile before they can be confirmed" }); return; }
    const next = {
      status: confirm ? ("confirmed" as const) : current.status === "none" ? ("proposed" as const) : current.status,
      taxonomy, proposedAt: current.proposedAt ?? new Date().toISOString(), confirmedAt: confirm ? new Date().toISOString() : current.confirmedAt,
      // a newer proposal waits until the person merged it into the list (or dropped it)
      pending: body.dropPending ? null : current.pending ?? null,
    };
    await saveTaxonomyState(brand.id, next);
    // put the records onto the changed lists right away (text only); a running job does it at its end
    if (confirm) startEnrich(await getClientConfig(brand.id, brand.name), "map");
    res.json({ taxonomy: await getTaxonomyState(brand.id) });
  } catch (err) { fail(res, err); }
});

performanceRouter.get("/creatives/record", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const detail = await creativeDetail(brand.id, typeof req.query.key === "string" ? req.query.key : "");
    if (!detail) { res.status(404).json({ error: "No such creative" }); return; }
    res.json({ detail });
  } catch (err) { fail(res, err); }
});

/** Briefs written for suggested iterations (each is an Ad Pipeline card). */
performanceRouter.get("/creatives/briefs", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    res.json({ briefs: await listBriefs(brand.id) });
  } catch (err) { fail(res, err); }
});

/** Claude writes the brief for one suggested iteration and it becomes an Ad Pipeline card. Only on a person's click; the same suggestion returns its card. */
performanceRouter.post("/creatives/brief", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const body = (req.body ?? {}) as { request?: unknown; from?: unknown; to?: unknown };
    const request = readRequest(body.request);
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (!request) { res.status(400).json({ error: "request must name an ad and, for a gap, a field and its new value" }); return; }
    if (typeof body.from !== "string" || typeof body.to !== "string" || !day.test(body.from) || !day.test(body.to) || body.to < body.from) { res.status(400).json({ error: "from and to must be YYYY-MM-DD with to >= from" }); return; }
    const config = await getClientConfig(brand.id, brand.name);
    if (config.dataSource !== "live") { res.status(400).json({ error: "Briefs need live data (connect Meta first)" }); return; }
    res.json({ entry: await writeBrief(config, request, body.from, body.to) });
  } catch (err) {
    if (err instanceof BriefError) { res.status(400).json({ error: err.message }); return; }
    console.error("[performance] brief failed", err instanceof Error ? err.message : err);
    fail(res, err);
  }
});

performanceRouter.post("/creatives/accept", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const keys = (req.body as { keys?: unknown } | undefined)?.keys;
    if (!Array.isArray(keys) || !keys.length || keys.length > 5000 || !keys.every((k) => typeof k === "string")) { res.status(400).json({ error: "keys must be a list of creative keys" }); return; }
    const accepted = await acceptCreatives(brand.id, keys as string[], req.auth!.user.id);
    res.json({ accepted, tags: await tagsForBrowser(brand.id) });
  } catch (err) { fail(res, err); }
});

performanceRouter.put("/creatives/tags", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const key = typeof req.query.key === "string" ? req.query.key : "";
    if (!/^[visa]:.+/.test(key)) { res.status(400).json({ error: "key must be a creative key (v:…, i:…, s:…, a:…)" }); return; }
    const patch = (req.body ?? {}) as TagPatch;
    const badValue = Object.values(patch.values ?? {}).some((v) => v !== null && !(Array.isArray(v) && v.every((x) => typeof x === "string")));
    if (badValue) { res.status(400).json({ error: "values must be lists of text" }); return; }
    try { await setManualTags(brand.id, key, patch, req.auth!.user.id, (await getClientConfig(brand.id, brand.name)).productLines.map((p) => p.key)); }
    catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : String(err) }); return; }
    res.json({ tags: (await tagsForBrowser(brand.id))[key] ?? null });
  } catch (err) { fail(res, err); }
});
