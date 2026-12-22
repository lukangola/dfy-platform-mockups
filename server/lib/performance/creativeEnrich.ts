// server/lib/performance/creativeEnrich.ts
/**
 * Creatives page: gives every creative that carries spend its ad record.
 *
 *   codes     every creative with spend gets an ID C0001, C0002, … in order of first spend (once)
 *   record    Claude watches the ad (video or image, speech, copy, landing page) and fills the record
 *   propose   Claude reads all records and proposes the brand's lists (angles, profiles, desires,
 *             mechanisms, creators). Stored as "proposed"; a person confirms them on the page
 *   map       puts each record onto the confirmed lists (text only, cheap); runs again when a list changes
 *
 * A person's values and the "checked" mark are never overwritten by a pass. Jobs run in the background,
 * one per brand; progress is kept in memory. Every call to the ad account uses the Meta budget guard.
 * Media: adMedia.ts. Prompts: adRecorder.ts. Spec: docs/superpowers/specs/2026-12-19-ad-record-teardown-iterations-design.md
 */
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db.js";
import { UNCLEAR, fieldDef, isFieldId, sameVideo, type AdRecord, type FieldId, type Fingerprint } from "../../../shared/performance/adRecord.js";
import { LIST_VERSION, SEVERAL_PRODUCTS, isKnownValue, keepAccepted, normalizeTaxonomy, readTaxonomyState, type Basis, type CreativeDetail, type ManualValues, type MappedValues, type StoredCreativeTags, type Taxonomy, type TaxonomyState } from "../../../shared/performance/creativeTags.js";
import { landingPage } from "../../../shared/performance/creatives.js";
import { productLineForCampaign, type PerformanceClientConfig } from "./config.js";
import { pageText, readAds, readImage, readPreviewFrame, readVideo, type AdText } from "./adMedia.js";
import { mapRecords, proposeLists, recordAd, type RecordLine } from "./adRecorder.js";
import { actId } from "./meta.js";
import { isThrottle } from "./metaAds.js";

/** creatives worth a record: lifetime spend at least this (shop currency) */
export const ENRICH_MIN_SPEND = 1000;
/** safety net against a runaway bill, far above today's accounts */
const MAX_CREATIVES = 600;
const PARALLEL = 4, MAP_BATCH = 15;
/** the automatic run after a sync: at most this many ads, and none that already failed twice */
const AUTO_LIMIT = 25, AUTO_TRIES = 2;

// ── Jobs ─────────────────────────────────────────────────────────────────────

export type EnrichAction = "record" | "propose" | "map";
export interface EnrichJob { action: EnrichAction; status: "running" | "done" | "error"; done: number; total: number; note: string | null; startedAt: string; finishedAt: string | null }
const jobs = new Map<string, EnrichJob>();
export interface EnrichOptions { /** at most this many ads */ limit?: number; /** started by the sync, not by a person */ auto?: boolean }

export function enrichJob(brandId: string): EnrichJob | null { return jobs.get(brandId) ?? null; }

/** Start an action in the background; false when one is already running for the brand. */
export function startEnrich(config: PerformanceClientConfig, action: EnrichAction, opts: EnrichOptions = {}): boolean {
  if (jobs.get(config.brandId)?.status === "running") return false;
  const job: EnrichJob = { action, status: "running", done: 0, total: 0, note: null, startedAt: new Date().toISOString(), finishedAt: null };
  jobs.set(config.brandId, job);
  const run = action === "record" ? recordCreatives(config, job, opts) : action === "propose" ? proposeTaxonomy(config, job) : mapCreatives(config, job);
  void run
    .then(() => { job.status = "done"; })
    .catch((err) => {
      job.status = "error";
      job.note = isThrottle(err) ? "Meta's call budget for the ad account is busy; try again in 30 minutes." : (err instanceof Error ? err.message : String(err)).slice(0, 300);
      console.error(`[performance] ${config.name}: creatives ${action} failed — ${err instanceof Error ? err.message : String(err)}`);
    })
    .finally(() => { job.finishedAt = new Date().toISOString(); progressCache.delete(config.brandId); });
  return true;
}

/** After a sync: record new creatives, once a person confirmed the lists (that is the go-ahead for this brand's cost). */
export async function autoRecord(config: PerformanceClientConfig): Promise<void> {
  if ((await getTaxonomyState(config.brandId)).status === "confirmed") startEnrich(config, "record", { auto: true, limit: AUTO_LIMIT });
}

// ── The brand's lists ────────────────────────────────────────────────────────

export async function getTaxonomyState(brandId: string): Promise<TaxonomyState> {
  const [row] = await db.select({ t: schema.performanceClientConfigs.creativeTaxonomy }).from(schema.performanceClientConfigs).where(eq(schema.performanceClientConfigs.brandId, brandId)).limit(1);
  return readTaxonomyState(row?.t);
}

export async function saveTaxonomyState(brandId: string, state: TaxonomyState): Promise<void> {
  const value = { version: LIST_VERSION, ...state, taxonomy: normalizeTaxonomy(state.taxonomy), pending: state.pending ? normalizeTaxonomy(state.pending) : null };
  await db.insert(schema.performanceClientConfigs).values({ brandId, creativeTaxonomy: value })
    .onConflictDoUpdate({ target: schema.performanceClientConfigs.brandId, set: { creativeTaxonomy: value, updatedAt: new Date() } });
}

// ── Creatives to work on ─────────────────────────────────────────────────────

interface CreativeFacts {
  key: string; spend: number; firstDay: string;
  names: string[]; adsets: string[]; title: string | null; thumbnailUrl: string | null;
  /** campaigns it ran in, biggest spend first */
  campaigns: string[];
  /** the ad that spent most stands for the creative: its account, copy and landing page */
  adId: string; accountId: string; link: string | null;
}

/** Every creative with spend, biggest lifetime spend first, with the names of all its ads. */
async function creativeFacts(brandId: string): Promise<CreativeFacts[]> {
  const rows = (await db.execute<{ key: string; spend: number; first_day: string; names: string[]; adsets: string[]; campaigns: string[]; title: string | null; thumb: string | null; ad_id: string; account_id: string; link: string | null }>(sql`
    WITH per_ad AS (
      SELECT ad_id, platform, SUM(spend)::float8 AS spend, MIN(day) FILTER (WHERE spend > 0) AS first_day
      FROM performance_ad_days WHERE brand_id = ${brandId} GROUP BY ad_id, platform
    )
    SELECT a.creative_key AS key, SUM(p.spend)::float8 AS spend, MIN(p.first_day) AS first_day,
      ARRAY_AGG(DISTINCT a.ad_name) AS names, ARRAY_AGG(DISTINCT a.adset_name) AS adsets, MAX(a.title) AS title, MAX(a.thumbnail_url) AS thumb,
      ARRAY_AGG(a.campaign_name ORDER BY p.spend DESC) AS campaigns, (ARRAY_AGG(a.ad_id ORDER BY p.spend DESC))[1] AS ad_id, (ARRAY_AGG(a.account_id ORDER BY p.spend DESC))[1] AS account_id,
      (ARRAY_AGG(a.link ORDER BY (a.link IS NULL), p.spend DESC))[1] AS link
    FROM per_ad p JOIN performance_ads a ON a.brand_id = ${brandId} AND a.platform = p.platform AND a.ad_id = p.ad_id
    GROUP BY a.creative_key HAVING SUM(p.spend) > 0 ORDER BY SUM(p.spend) DESC
  `)).rows;
  return rows.map((r) => ({
    key: r.key, spend: Number(r.spend), firstDay: r.first_day, names: r.names ?? [], adsets: r.adsets ?? [], campaigns: r.campaigns ?? [], title: r.title, thumbnailUrl: r.thumb,
    adId: r.ad_id, accountId: actId(r.account_id), link: r.link,
  }));
}

const worthRecording = (all: CreativeFacts[]): CreativeFacts[] => all.filter((c) => c.spend >= ENRICH_MIN_SPEND).slice(0, MAX_CREATIVES);

/**
 * Give every creative with spend a code (C0001, …) in order of first spend; existing codes stay.
 * One brand at a time (a transaction-scoped advisory lock): a sync and a job may call this
 * together, and both would otherwise hand out the same next number.
 */
export async function assignCodes(brandId: string): Promise<number> {
  const all = await creativeFacts(brandId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`creative-codes:${brandId}`}))`);
    const existing = await tx.select({ key: schema.performanceCreativeTags.creativeKey, code: schema.performanceCreativeTags.code })
      .from(schema.performanceCreativeTags).where(eq(schema.performanceCreativeTags.brandId, brandId));
    const coded = new Set(existing.filter((e) => e.code).map((e) => e.key));
    let next = existing.reduce((m, e) => Math.max(m, Number(e.code?.slice(1) ?? 0) || 0), 0) + 1;
    const todo = all.filter((c) => !coded.has(c.key)).sort((a, b) => (a.firstDay < b.firstDay ? -1 : a.firstDay > b.firstDay ? 1 : b.spend - a.spend));
    for (const c of todo) {
      const code = `C${String(next++).padStart(4, "0")}`;
      await tx.insert(schema.performanceCreativeTags).values({ brandId, creativeKey: c.key, code })
        .onConflictDoUpdate({ target: [schema.performanceCreativeTags.brandId, schema.performanceCreativeTags.creativeKey], set: { code: sql`COALESCE(performance_creative_tags.code, excluded.code)` } });
    }
    return todo.length;
  });
}

type TagRow = typeof schema.performanceCreativeTags.$inferSelect;
async function storedTags(brandId: string): Promise<TagRow[]> {
  return db.select().from(schema.performanceCreativeTags).where(eq(schema.performanceCreativeTags.brandId, brandId));
}

async function updateTags(brandId: string, key: string, set: Partial<typeof schema.performanceCreativeTags.$inferInsert>): Promise<void> {
  await db.insert(schema.performanceCreativeTags).values({ brandId, creativeKey: key, ...set })
    .onConflictDoUpdate({ target: [schema.performanceCreativeTags.brandId, schema.performanceCreativeTags.creativeKey], set: { ...set, updatedAt: new Date() } });
}

// ── Record ───────────────────────────────────────────────────────────────────

/** First sentence of a transcript without its time marks, at most 160 characters. */
export function hookLineOf(transcript: string): string | null {
  const t = transcript.replace(/\[\d+:\d\d\]\s*/g, "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const m = t.match(/^(.{8,}?[.!?])(\s|$)/);
  return (m ? m[1] : t).slice(0, 160);
}

/** Run `work` over `items`, `n` at a time. The first error thrown by `work` stops new items and is rethrown. */
export async function pool<T>(items: T[], n: number, work: (item: T) => Promise<void>): Promise<void> {
  let i = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && !failed) {
      const item = items[i++];
      try { await work(item); } catch (err) { failed = true; throw err; }
    }
  }));
}

const productsText = (config: PerformanceClientConfig) => config.productLines.map((p) => p.label).join(", ") || "not set";

/** Videos with a record, or being recorded right now: the same video uploaded again (to the same page) reuses the record. */
interface KnownVideo { code: string; page: string | null; fingerprint: Fingerprint; record: Promise<AdRecord> }

/** Record one creative and return its cost. A problem with this ad is thrown and becomes its note; Meta's budget limit stops the job. */
async function recordOne(config: PerformanceClientConfig, token: string, c: CreativeFacts, code: string, ad: AdText | undefined, page: () => Promise<string | null>, known: KnownVideo[]): Promise<number> {
  let basis: Basis = "copy", transcript: string | null = null, seconds: number | null = null, note: string | null = null;
  let images: Array<{ at: number | null; url: string }> = [];
  let fingerprint: Fingerprint | undefined;
  if (c.key.startsWith("i:")) {
    const img = await readImage(c.accountId, token, c.key.slice(2), c.thumbnailUrl);
    if (!img) throw new Error("The image could not be loaded from Meta");
    basis = "image"; images = [{ at: null, url: img }];
  } else {
    if (ad?.igMediaId) {
      try {
        const v = await readVideo(c.accountId, token, ad.igMediaId);
        if (v?.frames.length) { basis = "video"; images = v.frames; transcript = v.transcript || null; seconds = v.seconds; fingerprint = v.fingerprint; }
        else note = "Meta returned no video file";
      } catch (err) {
        if (isThrottle(err)) throw err;
        note = `The video could not be read: ${(err instanceof Error ? err.message : String(err)).slice(0, 160)}`;
      }
    } else note = "The ad has no Instagram version, so Meta gives no video file";
    if (basis === "copy") {
      const frame = await readPreviewFrame(c.accountId, token, c.adId);
      if (frame) images = [{ at: null, url: frame }];
      if (!frame && !ad?.copy) throw new Error(`${note}; there is no frame or copy either`);
      note = `Read without video. ${note}.`;
    }
  }
  const pageKey = landingPage(c.link);
  const twin = fingerprint && known.find((k) => k.page === pageKey && sameVideo(k.fingerprint, fingerprint));
  let record = twin ? await twin.record.catch(() => null) : null, costUsd = 0;
  if (record) note = `Same video as ${twin!.code}`;
  else {
    // registered below before anything is awaited, so two copies running side by side find each other
    const made = page().then((text) => recordAd({
      brand: config.name, products: productsText(config), basis, adNames: c.names, adsetNames: c.adsets,
      copy: ad?.copy ?? null, headline: ad?.headline ?? c.title, transcript, seconds, images, page: pageKey, pageText: text,
    }));
    if (fingerprint) { const r = made.then((m) => m.record); r.catch(() => undefined); known.push({ code, page: pageKey, fingerprint, record: r }); }
    ({ record, costUsd } = await made);
  }
  if (fingerprint) record = { ...record, fingerprint };
  await updateTags(config.brandId, c.key, {
    record, recordAt: new Date(), recordBasis: basis, recordCostUsd: costUsd, recordTries: 0, mediaNote: note,
    transcript, transcribedAt: transcript ? new Date() : null, adCopy: ad?.copy ?? null,
    hookLine: record.text.hookSpoken || record.text.hookOnScreen || (transcript ? hookLineOf(transcript) : null),
  });
  return costUsd;
}

async function recordCreatives(config: PerformanceClientConfig, job: EnrichJob, opts: EnrichOptions): Promise<void> {
  const token = config.meta.token;
  if (!token) throw new Error("Meta is not connected");
  await assignCodes(config.brandId);
  const have = new Map((await storedTags(config.brandId)).map((t) => [t.creativeKey, t]));
  const todo = worthRecording(await creativeFacts(config.brandId))
    .filter((c) => !have.get(c.key)?.record && !(opts.auto && (have.get(c.key)?.recordTries ?? 0) >= AUTO_TRIES))
    .slice(0, opts.limit ?? MAX_CREATIVES);
  job.total = todo.length;
  if (!todo.length) { if (!opts.auto) job.note = "Every creative with enough spend has a record"; return; }

  const byAccount = new Map<string, CreativeFacts[]>();
  for (const c of todo) byAccount.set(c.accountId, [...(byAccount.get(c.accountId) ?? []), c]);
  const pages = new Map<string, Promise<string | null>>();
  const page = (link: string | null) => () => {
    const key = landingPage(link);
    if (!key || !link) return Promise.resolve(null);
    if (!pages.has(key)) pages.set(key, pageText(link));
    return pages.get(key)!;
  };
  const links = new Map((await creativeFacts(config.brandId)).map((c) => [c.key, landingPage(c.link)]));
  const known: KnownVideo[] = Array.from(have.values()).flatMap((t) => {
    const r = t.record as AdRecord | null;
    return r?.fingerprint && t.code ? [{ code: t.code, page: links.get(t.creativeKey) ?? null, fingerprint: r.fingerprint, record: Promise.resolve(r) }] : [];
  });
  let cost = 0, failed = 0, inRow = 0;
  for (const [account, list] of Array.from(byAccount.entries())) {
    const texts = await readAds(account, token, list.map((c) => c.adId));
    await pool(list, PARALLEL, async (c) => {
      try {
        // not `cost += await …`: that reads the total before waiting and loses what parallel ads added
        const spent = await recordOne(config, token, c, have.get(c.key)?.code ?? c.key, texts.get(c.adId), page(c.link), known);
        cost += spent;
        inRow = 0;
      } catch (err) {
        if (isThrottle(err)) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        failed++;
        await updateTags(config.brandId, c.key, { mediaNote: `Not analysed: ${msg.slice(0, 200)}`, recordTries: sql`performance_creative_tags.record_tries + 1` as unknown as number });
        // a wrong key or an outage fails every ad: stop instead of trying them all
        if (++inRow >= 5) throw new Error(`Stopped after 5 failures in a row. Last: ${msg.slice(0, 160)}`);
      }
      job.done++;
      job.note = `$${cost.toFixed(2)} so far`;
    });
  }
  if ((await getTaxonomyState(config.brandId)).status === "confirmed") await mapCreatives(config);
  job.note = `${todo.length - failed} analysed for $${cost.toFixed(2)}${failed ? `, ${failed} failed (see the note on each)` : ""}`;
}

// ── Propose and map ──────────────────────────────────────────────────────────

async function recordLines({ brandId, productLines }: PerformanceClientConfig): Promise<Array<RecordLine & { key: string; row: TagRow }>> {
  const rows = new Map((await storedTags(brandId)).map((t) => [t.creativeKey, t]));
  const facts = (await creativeFacts(brandId)).filter((c) => rows.get(c.key)?.record && rows.get(c.key)?.code);
  const total = facts.reduce((s, c) => s + c.spend, 0);
  return facts.map((c) => {
    const row = rows.get(c.key)!;
    const campaignProduct = c.campaigns.map((n) => productLineForCampaign(n, productLines)).find(Boolean) ?? "";
    return { key: c.key, row, code: row.code!, share: c.spend / Math.max(1, total), record: row.record as AdRecord, campaignProduct, page: landingPage(c.link) };
  });
}

/** a list made from very few ads would miss most angles */
const MIN_FOR_PROPOSAL = 20;

async function proposeTaxonomy(config: PerformanceClientConfig, job: EnrichJob): Promise<void> {
  const lines = await recordLines(config);
  if (lines.length < MIN_FOR_PROPOSAL) throw new Error(`Analyse at least ${MIN_FOR_PROPOSAL} ads first (${lines.length} so far)`);
  job.total = 1;
  const { lists, costUsd } = await proposeLists(config.name, config.productLines.map(({ key, label }) => ({ key, label })), lines);
  if (!lists.angles.length || !lists.profiles.length) throw new Error("Claude proposed no angles or profiles; try again");
  // example codes → creative keys, so the page can show the examples
  const byCode = new Map(lines.map((l) => [l.code, l.key]));
  const keyed = (list: Array<{ examples?: string[] }>) => list.forEach((it) => { if (it.examples) it.examples = it.examples.map((e) => byCode.get(e.toUpperCase()) ?? e); });
  keyed(lists.angles); lists.angles.forEach((a) => keyed(a.subAngles)); keyed(lists.profiles); keyed(lists.desires); keyed(lists.mechanisms);
  const current = await getTaxonomyState(config.brandId);
  const full: Taxonomy = { ...lists, ...(current.taxonomy.productCodes ? { productCodes: current.taxonomy.productCodes } : {}), ...(current.taxonomy.winnerShare ? { winnerShare: current.taxonomy.winnerShare } : {}), ...(current.taxonomy.maxFrequency ? { maxFrequency: current.taxonomy.maxFrequency } : {}) };
  // a confirmed list stays in use: the new proposal waits next to it until a person merges it
  await saveTaxonomyState(config.brandId, current.status === "confirmed"
    ? { ...current, pending: full, proposedAt: new Date().toISOString() }
    : { status: "proposed", proposedAt: new Date().toISOString(), confirmedAt: null, taxonomy: full, pending: null });
  job.done = 1;
  job.note = `Proposed ${lists.angles.length} angles, ${lists.profiles.length} profiles, ${lists.desires.length} desires, ${lists.mechanisms.length} mechanisms and ${lists.creators.length} creators for $${costUsd.toFixed(2)}`;
}

/** Is this record on the current lists? Not when it was never mapped, or mapped before the record or the lists last changed. */
function isMapped(row: Pick<TagRow, "mappedAt" | "recordAt">, state: TaxonomyState): boolean {
  return row.mappedAt != null && row.mappedAt.getTime() >= Math.max(state.confirmedAt ? Date.parse(state.confirmedAt) : 0, row.recordAt?.getTime() ?? 0);
}

async function mapCreatives(config: PerformanceClientConfig, job?: EnrichJob): Promise<void> {
  const state = await getTaxonomyState(config.brandId);
  if (state.status !== "confirmed") throw new Error("Confirm the lists first");
  const todo = (await recordLines(config)).filter(({ row }) => !isMapped(row, state));
  if (job) job.total = todo.length;
  let cost = 0, missing = 0;
  const batches = Array.from({ length: Math.ceil(todo.length / MAP_BATCH) }, (_, i) => todo.slice(i * MAP_BATCH, (i + 1) * MAP_BATCH));
  await pool(batches, PARALLEL, async (batch) => {
    const { mapped, costUsd } = await mapRecords(state.taxonomy, config.productLines.map(({ key, label }) => ({ key, label })), batch);
    cost += costUsd;
    for (const l of batch) {
      const m: MappedValues | undefined = mapped.get(l.code);
      // a creative a person accepted keeps its values
      if (m) await updateTags(config.brandId, l.key, { mapped: l.row.checkedAt ? keepAccepted(l.row.mapped as MappedValues | null, m, state.taxonomy) : m, mappedAt: new Date() }); else missing++;
    }
    if (job) job.done += batch.length;
  });
  if (job) job.note = `${todo.length - missing} ads put onto the lists for $${cost.toFixed(2)}${missing ? `; ${missing} got no answer, run it again` : ""}`;
}

// ── Values a person sets ─────────────────────────────────────────────────────

export interface TagPatch { /** field → values; null or [] clears the person's value */ values?: Record<string, string[] | null>; parent?: string | null; /** product line key or "both" */ product?: string | null; checked?: boolean }

/** Set or clear values a person chose, and mark the creative as checked. Throws on unknown fields and values. */
export async function setManualTags(brandId: string, creativeKey: string, patch: TagPatch, userId: string | null, products: string[] = []): Promise<void> {
  const tax = (await getTaxonomyState(brandId)).taxonomy;
  const [row] = await db.select().from(schema.performanceCreativeTags)
    .where(and(eq(schema.performanceCreativeTags.brandId, brandId), eq(schema.performanceCreativeTags.creativeKey, creativeKey))).limit(1);
  const manual: ManualValues = { ...((row?.manual ?? {}) as ManualValues) };
  for (const [k, v] of Object.entries(patch.values ?? {})) {
    if (!isFieldId(k) || k === "stage" || k === "length") throw new Error(`"${k}" cannot be set`);
    const id: FieldId = k;
    if (!v || !v.length) { delete manual[id]; continue; }
    if (fieldDef(id).kind !== "list" && v.length > 1) throw new Error(`${fieldDef(id).label} takes one value`);
    for (const x of v) if (x !== UNCLEAR && !isKnownValue(tax, id, x)) throw new Error(`"${x}" is not in the list for ${fieldDef(id).label}`);
    manual[id] = Array.from(new Set(v));
  }
  if (patch.product !== undefined) {
    if (!patch.product) delete manual.product;
    else if (patch.product === SEVERAL_PRODUCTS || products.includes(patch.product)) manual.product = patch.product;
    else throw new Error("Unknown product line");
  }
  if (patch.parent !== undefined) {
    if (!patch.parent) delete manual.parent;
    else if (/^C\d{4}$/.test(patch.parent) && patch.parent !== row?.code) manual.parent = patch.parent;
    else throw new Error("The parent ad must be another ad's ID, for example C0397");
  }
  await updateTags(brandId, creativeKey, {
    manual, ...(patch.checked === undefined ? {} : patch.checked ? { checkedAt: new Date(), checkedBy: userId } : { checkedAt: null, checkedBy: null }),
  });
}

/** Accept Claude's record of every given creative that has one and is unchecked (default: all of the brand's). Returns how many. */
export async function acceptCreatives(brandId: string, keys: string[] | null, userId: string | null): Promise<number> {
  const t = schema.performanceCreativeTags;
  const rows = await db.update(t).set({ checkedAt: new Date(), checkedBy: userId, updatedAt: new Date() })
    .where(and(eq(t.brandId, brandId), isNotNull(t.record), isNull(t.checkedAt), ...(keys ? [inArray(t.creativeKey, keys)] : [])))
    .returning({ key: t.creativeKey });
  return rows.length;
}

// ── For the browser ──────────────────────────────────────────────────────────

function forBrowser(t: TagRow): StoredCreativeTags {
  const record = t.record as AdRecord | null;
  return {
    creativeKey: t.creativeKey, code: t.code, hookLine: t.hookLine, record: record ? { values: record.values } : null, recordAt: t.recordAt?.toISOString() ?? null,
    basis: (t.recordBasis as Basis | null) ?? null, mapped: (t.mapped as MappedValues | null) ?? null, manual: (t.manual ?? {}) as ManualValues,
    checkedAt: t.checkedAt?.toISOString() ?? null, mediaNote: t.mediaNote,
  };
}

/** All stored tags of a brand, keyed by creative (values only; the details load per creative). */
export async function tagsForBrowser(brandId: string): Promise<Record<string, StoredCreativeTags>> {
  return Object.fromEntries((await storedTags(brandId)).map((t) => [t.creativeKey, forBrowser(t)]));
}

export async function creativeDetail(brandId: string, key: string): Promise<CreativeDetail | null> {
  const [t] = await db.select().from(schema.performanceCreativeTags)
    .where(and(eq(schema.performanceCreativeTags.brandId, brandId), eq(schema.performanceCreativeTags.creativeKey, key))).limit(1);
  if (!t) return null;
  const ads = await db.select({ link: schema.performanceAds.link }).from(schema.performanceAds).where(and(eq(schema.performanceAds.brandId, brandId), eq(schema.performanceAds.creativeKey, key)));
  return {
    creativeKey: t.creativeKey, code: t.code, basis: (t.recordBasis as Basis | null) ?? null, recordAt: t.recordAt?.toISOString() ?? null, mediaNote: t.mediaNote,
    record: (t.record as AdRecord | null) ?? null, transcript: t.transcript, adCopy: t.adCopy, page: landingPage(ads.find((a) => a.link)?.link), mapped: (t.mapped as MappedValues | null) ?? null,
  };
}

export interface EnrichProgress {
  minSpend: number;
  /** creatives with enough spend, and how many of them have a record */
  worth: number; recorded: number;
  /** records made without the video file */
  withoutVideo: number;
  /** tried, no record yet */
  failed: number;
  /** recorded creatives on the confirmed lists */
  mapped: number;
  /** average cost of a record so far; null = none made yet */
  avgCostUsd: number | null;
}
/** progress is a full-history query: cached briefly, since the page polls it every few seconds while a job runs */
const progressCache = new Map<string, { at: number; value: EnrichProgress }>();
const PROGRESS_TTL_MS = 15_000;

export async function enrichProgress(brandId: string): Promise<EnrichProgress> {
  const hit = progressCache.get(brandId);
  if (hit && Date.now() - hit.at < PROGRESS_TTL_MS && jobs.get(brandId)?.status === "running") return hit.value;
  const state = await getTaxonomyState(brandId);
  const worth = worthRecording(await creativeFacts(brandId));
  const tags = new Map((await storedTags(brandId)).map((t) => [t.creativeKey, t]));
  const rows = worth.map((c) => tags.get(c.key));
  const recorded = rows.filter((t) => t?.record);
  // a repeated video costs nothing: leave it out, so the estimate for new ads is not too low
  const costs = recorded.map((t) => t!.recordCostUsd).filter((x): x is number => x != null && x > 0);
  const value: EnrichProgress = {
    minSpend: ENRICH_MIN_SPEND, worth: worth.length, recorded: recorded.length,
    withoutVideo: recorded.filter((t) => t!.recordBasis === "copy").length, failed: rows.filter((t) => !t?.record && (t?.recordTries ?? 0) > 0).length,
    mapped: recorded.filter((t) => isMapped(t!, state)).length, avgCostUsd: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : null,
  };
  progressCache.set(brandId, { at: Date.now(), value });
  return value;
}
