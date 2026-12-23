// shared/performance/creatives.ts
/**
 * Creatives page: what the server sends (ad facts + per-ad totals for a date range) and the pure
 * functions that turn it into the page's tables. A "creative" is one media file with every ad that
 * shows it (`creativeKey`). Everything here is Meta's own reporting: purchases and purchase value
 * are Meta-attributed and include returning customers, so ROAS here is not the NC ROAS of the
 * Performance page.
 * Spec: docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md
 */
import type { RegionDef, RegionKey } from "./engine.js";
import type { StoredCreativeTags, TaxonomyState } from "./creativeTags.js";

export type MediaType = "video" | "image" | "other";

export interface CreativeAd {
  adId: string;
  accountId: string;
  adName: string;
  adsetName: string;
  campaignId: string;
  campaignName: string;
  /** Meta's effective_status; null = gone from the account */
  status: string | null;
  /** ISO timestamp */
  createdAt: string | null;
  creativeKey: string;
  mediaType: MediaType;
  thumbnailUrl: string | null;
  link: string | null;
  title: string | null;
  hasUrlTags: boolean;
  /** key of the brand's product line the campaign name maps to; "" = none */
  productLine: string;
}

/** One ad in one region: its numbers in the selected range, the two 7-day windows before `to`, and since its first spend. */
export interface CreativeRow {
  adId: string;
  region: RegionKey;
  spend: number;
  impressions: number;
  outboundClicks: number;
  lpv: number;
  atc: number;
  purchases: number;
  value: number;
  v3s: number;
  thruplays: number;
  /** spend and purchase value in the 7 days ending at `to` */
  s7: number;
  v7: number;
  /** the 7 days before those */
  sp7: number;
  vp7: number;
  /** spend from the first stored day up to `to` */
  lifeSpend: number;
  /** first day with spend, YYYY-MM-DD */
  firstDay: string | null;
}

export interface CreativesResponse {
  currency: string;
  timezone: string | null;
  from: string;
  to: string;
  regions: RegionDef[];
  products: Array<{ key: string; label: string }>;
  /** spend levels of the ascension ladder, ascending, in `currency` */
  ladder: number[];
  /** first and last day with stored ad data; null = nothing synced yet */
  coverage: { from: string; to: string } | null;
  ads: CreativeAd[];
  rows: CreativeRow[];
  /** what Inana stores per creative (ID, transcript, ad record, values a person set), keyed by creativeKey */
  tags: Record<string, StoredCreativeTags>;
  /** "campaignId|creativeKey" where the campaign's budget rose in a week this creative held a winner's share of it (budgetRises) */
  budgetRose: string[];
  /** "campaignId|creativeKey" → people reached in its last normal 7-day window (pickReach); missing = not known */
  reach: Record<string, ReachWindow>;
  /** the brand's lists (angles, profiles, …) and whether they are confirmed */
  taxonomy: TaxonomyState;
}

export const DEFAULT_LADDER = [500, 1000, 5000, 10000];

/** " A B C " from any text: capitals, every run of other characters becomes one space. */
function words(...parts: string[]): string {
  return ` ${parts.join(" ").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()} `;
}
const has = (text: string, word: string): boolean => text.includes(words(word));

const PROMO_WORDS = ["PROMO", "HOLIDAY", "BFCM", "BLACK FRIDAY", "CYBER", "SALE"];

/** An ad that runs an offer: promo ads convert better whatever the creative, so they can be filtered out. */
export function isPromo(ad: Pick<CreativeAd, "campaignName" | "adsetName" | "adName">): boolean {
  const text = words(ad.campaignName, ad.adsetName, ad.adName);
  return PROMO_WORDS.some((w) => has(text, w));
}

/** "host/path" of a link: no protocol, no "www.", no query, no trailing slash. null = no link. */
export function landingPage(link: string | null | undefined): string | null {
  const m = (link ?? "").trim().match(/^(?:https?:\/\/)?([^/?#\s]+)([^?#\s]*)/i);
  if (!m) return null;
  return m[1].toLowerCase().replace(/^www\./, "") + m[2].replace(/\/+$/, "");
}

export type PageType = "Collection" | "Product page" | "Listicle" | "Page" | "Home" | "Other";

export function pageType(page: string): PageType {
  const i = page.indexOf("/");
  if (i < 0) return "Home";
  const path = page.slice(i).toLowerCase();
  if (path.includes("/collections/")) return "Collection";
  if (path.includes("/products/")) return "Product page";
  if (/reasons|listicle/.test(path)) return "Listicle";
  if (path.includes("/pages/")) return "Page";
  return "Other";
}

/** Whole days from day `a` to day `b` (both YYYY-MM-DD). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ── Totals and rates ─────────────────────────────────────────────────────────

export interface Totals {
  spend: number; impressions: number;
  /** impressions of video ads only: the base of the hook rate */
  videoImpressions: number;
  outboundClicks: number; lpv: number; atc: number; purchases: number; value: number; v3s: number; thruplays: number;
  /** purchase value the same spend would have brought at the average ROAS of the campaigns it ran in */
  expected: number;
  /** impressions and people reached in the creative's 7-day window (CampaignResult.window); 0 = not known. People two creatives share count twice. */
  winImpressions: number; winReach: number;
}
export const zeroTotals = (): Totals => ({ spend: 0, impressions: 0, videoImpressions: 0, outboundClicks: 0, lpv: 0, atc: 0, purchases: 0, value: 0, v3s: 0, thruplays: 0, expected: 0, winImpressions: 0, winReach: 0 });
export function addTotals(a: Totals, b: Totals): void {
  for (const k of Object.keys(a) as Array<keyof Totals>) a[k] += b[k];
}
/** `video` = the row's impressions belong in the hook-rate base: every ad that is not a still image
 *  (posts, carousels and ads without creative facts can carry video), and any row with video views. */
function add(t: Totals, r: CreativeRow, video: boolean, expected: number): void {
  t.expected += expected;
  t.spend += r.spend; t.impressions += r.impressions; if (video || r.v3s > 0) t.videoImpressions += r.impressions;
  t.outboundClicks += r.outboundClicks; t.lpv += r.lpv; t.atc += r.atc; t.purchases += r.purchases; t.value += r.value;
  t.v3s += r.v3s; t.thruplays += r.thruplays;
}
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export interface Rates {
  /** Meta purchase value ÷ spend */
  roas: number | null;
  /** purchase value ÷ expected value: 1.00 = the average of its campaigns, 1.20 = 20% better */
  vsCampaign: number | null;
  /** how often a person saw the ad in 7 days; the closer to 1, the more new people */
  frequency: number | null;
  cpa: number | null;
  aov: number | null;
  cpm: number | null;
  /** 3-second views ÷ impressions of video ads */
  hookRate: number | null;
  /** ThruPlays ÷ 3-second views */
  holdRate: number | null;
  /** outbound clicks ÷ impressions */
  ctr: number | null;
  /** purchases ÷ landing page views */
  cvr: number | null;
  /** landing page views ÷ outbound clicks */
  lpvRate: number | null;
}
export function rates(t: Totals): Rates {
  return {
    roas: div(t.value, t.spend), vsCampaign: div(t.value, t.expected), frequency: div(t.winImpressions, t.winReach), cpa: div(t.spend, t.purchases), aov: div(t.value, t.purchases), cpm: div(t.spend * 1000, t.impressions),
    hookRate: div(t.v3s, t.videoImpressions), holdRate: div(t.thruplays, t.v3s), ctr: div(t.outboundClicks, t.impressions),
    cvr: div(t.purchases, t.lpv), lpvRate: div(t.lpv, t.outboundClicks),
  };
}

// ── Filter ───────────────────────────────────────────────────────────────────

export interface CreativeFilter {
  /** "" = every region */
  region: RegionKey | "";
  /** product line key; "" = all */
  productLine: string;
  campaignId: string;
  offer: "all" | "evergreen" | "promo";
  activeOnly: boolean;
  /** hide creatives that spent less than this in the range (totals and shares still count them) */
  minSpend: number;
}
export const NO_FILTER: CreativeFilter = { region: "", productLine: "", campaignId: "", offer: "all", activeOnly: false, minSpend: 0 };

function keepAd(a: CreativeAd, f: CreativeFilter): boolean {
  if (f.productLine && a.productLine !== f.productLine) return false;
  if (f.campaignId && a.campaignId !== f.campaignId) return false;
  if (f.offer !== "all" && isPromo(a) !== (f.offer === "promo")) return false;
  if (f.activeOnly && a.status !== "ACTIVE") return false;
  return true;
}

interface Matched { row: CreativeRow; ad: CreativeAd; /** purchase value at its campaign's average ROAS */ expected: number; campaign: { spend: number; value: number } }

/**
 * Every (row, ad) pair that passes the filter, with its campaign's totals. A campaign is always taken
 * whole (every ad in it, in the chosen region and range), so the comparison does not move with the other filters.
 */
function matching(res: CreativesResponse, f: CreativeFilter): Matched[] {
  const byId = new Map(res.ads.map((a) => [a.adId, a]));
  const campaigns = new Map<string, { spend: number; value: number }>();
  for (const row of res.rows) {
    const ad = byId.get(row.adId);
    if (!ad || (f.region && row.region !== f.region)) continue;
    const c = campaigns.get(ad.campaignId) ?? { spend: 0, value: 0 };
    c.spend += row.spend; c.value += row.value;
    campaigns.set(ad.campaignId, c);
  }
  const out: Matched[] = [];
  for (const row of res.rows) {
    if (f.region && row.region !== f.region) continue;
    const ad = byId.get(row.adId);
    if (!ad || !keepAd(ad, f)) continue;
    const campaign = campaigns.get(ad.campaignId)!;
    out.push({ row, ad, campaign, expected: campaign.spend > 0 ? (row.spend * campaign.value) / campaign.spend : 0 });
  }
  return out;
}

// ── Outcome labels ───────────────────────────────────────────────────────────

/**
 * A breakthrough carries its campaign's spend while still reaching new people (low 7-day frequency).
 * Its ROAS is shown but does not decide: people who already know the brand buy more easily, so ads
 * that find new ones look worse. Under a winner's share, ROAS against the campaign decides.
 * Not confirmed on new customers: no source gives new-customer ROAS or % new visitors per ad yet.
 *   spend_winner   a winner's share, frequency not known
 *   warm_spender   a winner's share, shown to the same people again and again
 */
export type Outcome = "breakthrough" | "spend_winner" | "warm_spender" | "kpi_winner" | "loser" | "too_early";
export const OUTCOMES: readonly Outcome[] = ["breakthrough", "spend_winner", "warm_spender", "kpi_winner", "loser", "too_early"];
/** A spend winner above the frequency limit ("warm_spender") is shown under the same name: the frequency is next to it. */
export const OUTCOME_LABEL: Record<Outcome, string> = { breakthrough: "Breakthrough", spend_winner: "Spend winner", warm_spender: "Spend winner", kpi_winner: "KPI winner", loser: "Loser", too_early: "Too early" };
/** The labels as the page shows them: both kinds of spend winner in one group. */
export type LabelGroup = "breakthrough" | "spend" | "kpi" | "loser" | "early";
export const LABEL_GROUPS: ReadonlyArray<{ id: LabelGroup; label: string; plural: string; outcomes: readonly Outcome[] }> = [
  { id: "breakthrough", label: "Breakthrough", plural: "Breakthroughs", outcomes: ["breakthrough"] },
  { id: "spend", label: "Spend winner", plural: "Spend winners", outcomes: ["spend_winner", "warm_spender"] },
  { id: "kpi", label: "KPI winner", plural: "KPI winners", outcomes: ["kpi_winner"] },
  { id: "loser", label: "Loser", plural: "Losers", outcomes: ["loser"] },
  { id: "early", label: "Too early", plural: "Too early", outcomes: ["too_early"] },
];
export const groupOf = (o: Outcome): LabelGroup => LABEL_GROUPS.find((g) => g.outcomes.includes(o))!.id;
/** share of campaign spend from which an ad counts as a winner, when the brand sets none */
export const DEFAULT_WINNER_SHARE = 0.15;
/** 7-day frequency up to which a winner counts as reaching new people, when the brand sets none */
export const DEFAULT_MAX_FREQUENCY = 1.3;
export interface LabelRules { winnerShare?: number; maxFrequency?: number }
/** before this an ad has no label; neither has one whose campaign tracked no purchase (nothing to compare with) */
export const MIN_LABEL_DAYS = 7, MIN_LABEL_SPEND = 1000;

/** Impressions and reach of one creative in one campaign in the 7 days ending on `day`. */
export interface ReachWindow { day: string; impressions: number; reach: number }
/**
 * Per "campaignId|creativeKey", the latest window in which the creative spent at least half of its
 * usual week in the range. An ad that ran only a day or two of a window has a low frequency whatever it is.
 * `spent` = its spend in the range, `days` = days in the range. Several ads with the same creative are
 * added up, so people who saw two of them count twice and the true frequency is a little higher.
 */
export function pickReach(rows: Array<ReachWindow & { campaignId: string; creativeKey: string; spend: number }>, spent: Map<string, number>, days: number): Record<string, ReachWindow> {
  const out: Record<string, ReachWindow> = {};
  for (const r of rows) {
    const k = `${r.campaignId}|${r.creativeKey}`, usual = ((spent.get(k) ?? 0) * 7) / Math.max(1, days);
    if (!(r.reach > 0) || !(usual > 0) || r.spend < usual / 2 || (out[k] && out[k].day >= r.day)) continue;
    out[k] = { day: r.day, impressions: r.impressions, reach: r.reach };
  }
  return out;
}

/** The campaign where a creative spent the most, and the label it earned there. */
export interface CampaignResult {
  id: string; name: string;
  /** the creative's share of that campaign's spend */
  share: number;
  roas: number | null; campaignRoas: number | null;
  /** the campaign's budget rose by 10% or more in a week this creative held a winner's share of it */
  budgetRose: boolean;
  /** the 7 days its frequency is from; null = not known */
  window: ReachWindow | null;
  frequency: number | null;
}
export function outcomeOf(x: { share: number; frequency: number | null; roas: number | null; campaignRoas: number | null; spend: number; ageDays: number | null }, { winnerShare = DEFAULT_WINNER_SHARE, maxFrequency = DEFAULT_MAX_FREQUENCY }: LabelRules = {}): Outcome {
  if (x.spend < MIN_LABEL_SPEND || (x.ageDays != null && x.ageDays < MIN_LABEL_DAYS) || !x.campaignRoas) return "too_early";
  if (x.share >= winnerShare) return x.frequency == null ? "spend_winner" : x.frequency <= maxFrequency ? "breakthrough" : "warm_spender";
  return x.roas != null && x.roas >= x.campaignRoas ? "kpi_winner" : "loser";
}

/** Spend of one creative in one campaign in one week; week 0 is the 7 days ending at the range's last day, 1 the 7 before. */
export interface WeekSpend { campaignId: string; creativeKey: string; week: number; spend: number }
/** Where a campaign's spend rose by 10% or more on the week before while a creative held at least `share` of it, for weeks 0 … `weeks` - 1. */
export function budgetRises(rows: WeekSpend[], share: number, weeks: number): string[] {
  const total = new Map<string, number>();
  for (const r of rows) total.set(`${r.campaignId}|${r.week}`, (total.get(`${r.campaignId}|${r.week}`) ?? 0) + r.spend);
  const out = new Set<string>();
  for (const r of rows) {
    if (r.week >= weeks) continue;
    const now = total.get(`${r.campaignId}|${r.week}`)!, before = total.get(`${r.campaignId}|${r.week + 1}`) ?? 0;
    if (before > 0 && now >= before * 1.1 && r.spend >= now * share) out.add(`${r.campaignId}|${r.creativeKey}`);
  }
  return Array.from(out);
}

// ── Creatives ────────────────────────────────────────────────────────────────

export interface CreativeSummary {
  key: string;
  /** name of the ad that spent the most */
  name: string;
  /** how many different ad names show this creative */
  nameCount: number;
  /** ad set of the ad that spent the most: the launch batch */
  adset: string;
  mediaType: MediaType;
  thumbnailUrl: string | null;
  /** at least one of its ads runs an offer */
  promo: boolean;
  /** at least one of its ads is active */
  active: boolean;
  ads: CreativeAd[];
  totals: Totals;
  rates: Rates;
  /** share of the filtered spend */
  share: number;
  firstDay: string | null;
  /** days from the first spend to the end of the range */
  ageDays: number | null;
  lifeSpend: number;
  spend7: number;
  spendPrev7: number;
  roas7: number | null;
  roasPrev7: number | null;
  /** landing pages its ads link to */
  pages: string[];
  outcome: Outcome;
  campaign: CampaignResult;
}

export interface CreativesBuild {
  /** creatives with spend in the range, after `minSpend` (what the tables show) */
  creatives: CreativeSummary[];
  /** every creative with spend in the range, before `minSpend` (counts, recent tests, the ladder, mix tables) */
  all: CreativeSummary[];
  /** everything that matched the filter, before `minSpend` */
  totals: Totals;
  rates: Rates;
  /** spend of matched ads that carry no URL tags */
  noUrlTagsSpend: number;
}

export function buildCreatives(res: CreativesResponse, f: CreativeFilter, rules: LabelRules = {}): CreativesBuild {
  type InCampaign = { name: string; spend: number; value: number; all: { spend: number; value: number } };
  const rose = new Set(res.budgetRose);
  type Acc = { ads: Map<string, { ad: CreativeAd; spend: number }>; totals: Totals; s7: number; v7: number; sp7: number; vp7: number; life: number; first: string | null; campaigns: Map<string, InCampaign> };
  const groups = new Map<string, Acc>();
  const totals = zeroTotals();
  let noUrlTagsSpend = 0;
  for (const { row, ad, expected, campaign } of matching(res, f)) {
    const video = ad.mediaType !== "image";
    add(totals, row, video, expected);
    if (!ad.hasUrlTags) noUrlTagsSpend += row.spend;
    let g = groups.get(ad.creativeKey);
    if (!g) { g = { ads: new Map(), totals: zeroTotals(), s7: 0, v7: 0, sp7: 0, vp7: 0, life: 0, first: null, campaigns: new Map() }; groups.set(ad.creativeKey, g); }
    add(g.totals, row, video, expected);
    const inC = g.campaigns.get(ad.campaignId) ?? { name: ad.campaignName, spend: 0, value: 0, all: campaign };
    inC.spend += row.spend; inC.value += row.value;
    g.campaigns.set(ad.campaignId, inC);
    g.s7 += row.s7; g.v7 += row.v7; g.sp7 += row.sp7; g.vp7 += row.vp7; g.life += row.lifeSpend;
    if (row.firstDay && (!g.first || row.firstDay < g.first)) g.first = row.firstDay;
    const hit = g.ads.get(ad.adId);
    if (hit) hit.spend += row.spend; else g.ads.set(ad.adId, { ad, spend: row.spend });
  }
  const creatives: CreativeSummary[] = [];
  groups.forEach((g, key) => {
    // rows of ads that did not spend in the range still carry first day, lifetime spend and trend
    if (!(g.totals.spend > 0)) return;
    const ranked = Array.from(g.ads.values()).sort((a, b) => b.spend - a.spend);
    const top = ranked[0].ad;
    const ads = ranked.map((x) => x.ad);
    const pages = Array.from(new Set(ads.map((a) => landingPage(a.link)).filter((p): p is string => p != null)));
    const ageDays = g.first ? dayDiff(g.first, res.to) : null;
    const [cid, main] = Array.from(g.campaigns.entries()).reduce((a, b) => (b[1].spend > a[1].spend ? b : a));
    const window = res.reach[`${cid}|${key}`] ?? null;
    if (window) for (const t of [g.totals, totals]) { t.winImpressions += window.impressions; t.winReach += window.reach; }
    const campaign: CampaignResult = {
      id: cid, name: main.name, share: div(main.spend, main.all.spend) ?? 0, roas: div(main.value, main.spend), campaignRoas: div(main.all.value, main.all.spend), budgetRose: rose.has(`${cid}|${key}`),
      window, frequency: window ? div(window.impressions, window.reach) : null,
    };
    creatives.push({
      key, name: top.adName, nameCount: new Set(ads.map((a) => a.adName)).size, adset: top.adsetName,
      mediaType: top.mediaType, thumbnailUrl: top.thumbnailUrl ?? ads.find((a) => a.thumbnailUrl)?.thumbnailUrl ?? null,
      promo: ads.some(isPromo), active: ads.some((a) => a.status === "ACTIVE"),
      ads, totals: g.totals, rates: rates(g.totals), share: totals.spend > 0 ? g.totals.spend / totals.spend : 0,
      firstDay: g.first, ageDays, lifeSpend: g.life,
      spend7: g.s7, spendPrev7: g.sp7, roas7: div(g.v7, g.s7), roasPrev7: div(g.vp7, g.sp7), pages,
      campaign, outcome: outcomeOf({ ...campaign, spend: g.totals.spend, ageDays }, rules),
    });
  });
  creatives.sort((a, b) => b.totals.spend - a.totals.spend);
  return { creatives: creatives.filter((c) => c.totals.spend >= f.minSpend), all: creatives, totals, rates: rates(totals), noUrlTagsSpend };
}

export interface Overview {
  spend: number; roas: number | null; cpa: number | null;
  creatives: number; activeCreatives: number;
  /** creatives whose first spend falls inside the range */
  launched: number;
  /** share of spend in the five biggest creatives */
  top5Share: number | null;
  /** share of spend on ads without URL tags (Triple Whale needs them) */
  noUrlTagsShare: number | null;
}

export function overview(b: CreativesBuild, res: Pick<CreativesResponse, "from">): Overview {
  const spend = b.totals.spend;
  const sum = (list: CreativeSummary[]) => list.reduce((s, c) => s + c.totals.spend, 0);
  return {
    spend, roas: b.rates.roas, cpa: b.rates.cpa,
    creatives: b.all.length, activeCreatives: b.all.filter((c) => c.active).length,
    launched: b.all.filter((c) => c.firstDay != null && c.firstDay >= res.from).length,
    top5Share: div(sum(b.all.slice(0, 5)), spend),
    noUrlTagsShare: div(b.noUrlTagsSpend, spend),
  };
}

// ── Recent tests ─────────────────────────────────────────────────────────────

/** Creatives whose first spend falls in the last `days` days ending at `to`, oldest first. */
export function recentTests(creatives: CreativeSummary[], to: string, days: number): CreativeSummary[] {
  return creatives
    .filter((c) => c.firstDay != null && dayDiff(c.firstDay, to) < days)
    .sort((a, b) => (a.firstDay! < b.firstDay! ? -1 : a.firstDay! > b.firstDay! ? 1 : b.totals.spend - a.totals.spend));
}

export interface Ladder { launched: number; steps: Array<{ level: number; count: number; share: number | null }> }

/** Of the launched creatives, how many passed each spend level since their first spend. */
export function ladderCounts(tests: CreativeSummary[], levels: number[]): Ladder {
  return {
    launched: tests.length,
    steps: levels.map((level) => {
      const count = tests.filter((c) => c.lifeSpend >= level).length;
      return { level, count, share: div(count, tests.length) };
    }),
  };
}

/** The ladder split by a label of each creative (its visual format, for example), most launches first. */
export function ladderBy(tests: CreativeSummary[], levels: number[], labelOf: (c: CreativeSummary) => string): Array<{ label: string; ladder: Ladder }> {
  const by = new Map<string, CreativeSummary[]>();
  for (const c of tests) { const l = labelOf(c); by.set(l, [...(by.get(l) ?? []), c]); }
  return Array.from(by.entries()).map(([label, list]) => ({ label, ladder: ladderCounts(list, levels) })).sort((a, b) => b.ladder.launched - a.ladder.launched);
}

export type TestStatus = "Scaling" | "Promising" | "Testing" | "Not picked up" | "Stopped";
/** a test Meta did not pick up: live this many days and still under this spend */
const IDLE_DAYS = 5, IDLE_SPEND = 100;
/** fewer purchases than this say nothing about ROAS yet */
const MIN_PURCHASES = 3;

/** Better than the average of its own campaign, on enough purchases to say so. */
export function beatsCampaign(c: Pick<CreativeSummary, "rates" | "totals">): boolean {
  return c.rates.vsCampaign != null && c.rates.vsCampaign >= 1 && c.totals.purchases >= MIN_PURCHASES;
}

/** Fixed rules. A test is judged against its own campaign: the account's ROAS is pulled up by promo campaigns. */
export function testStatus(c: CreativeSummary, levels: number[]): TestStatus {
  if (!c.active) return "Stopped";
  const top = levels[levels.length - 1] ?? Infinity;
  const beats = beatsCampaign(c);
  if (c.lifeSpend >= top && beats) return "Scaling";
  if ((c.ageDays ?? 0) >= IDLE_DAYS && c.lifeSpend < IDLE_SPEND) return "Not picked up";
  return beats ? "Promising" : "Testing";
}

// ── Landing pages ────────────────────────────────────────────────────────────

export const NO_LINK = "(no link)";
export interface PageRow { page: string; type: PageType; ads: number; creatives: number; totals: Totals; rates: Rates; share: number }

export function landingPages(res: CreativesResponse, f: CreativeFilter): PageRow[] {
  const by = new Map<string, { totals: Totals; ads: Set<string>; creatives: Set<string> }>();
  let spend = 0;
  for (const { row, ad, expected } of matching(res, f)) {
    if (!(row.spend > 0) && !(row.impressions > 0)) continue;
    const page = landingPage(ad.link) ?? NO_LINK;
    let g = by.get(page);
    if (!g) { g = { totals: zeroTotals(), ads: new Set(), creatives: new Set() }; by.set(page, g); }
    add(g.totals, row, ad.mediaType !== "image", expected);
    g.ads.add(ad.adId); g.creatives.add(ad.creativeKey);
    spend += row.spend;
  }
  return Array.from(by.entries())
    .map(([page, g]) => ({
      page, type: page === NO_LINK ? ("Other" as PageType) : pageType(page), ads: g.ads.size, creatives: g.creatives.size,
      totals: g.totals, rates: rates(g.totals), share: spend > 0 ? g.totals.spend / spend : 0,
    }))
    .sort((a, b) => b.totals.spend - a.totals.spend);
}
