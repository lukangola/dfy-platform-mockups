# Creatives page, step 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new Creatives page that shows, from Meta's own numbers, the top creatives, the recent tests with an ascension ladder, and the landing pages for the active brand.

**Architecture:** The Meta sync gets a second, separate pass that stores ad-level rows per day and country plus each ad's facts (names, media file, link, thumbnail). The server sums those rows for a date range and sends ad facts and per-ad totals to the browser. A shared, pure module groups ads into creatives and builds every table, so filters work without another request.

**Tech Stack:** TypeScript, Express, Drizzle ORM on Postgres, Meta Marketing API (read-only), React, Tailwind, wouter, vitest.

Spec: `docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md` (Part 3 sections A, B, C, G and Part 6).

**Rules for this plan**

- **No commits.** Marcus commits on request. There are no commit steps.
- Run every command from the worktree root: `/Users/macintosh/Leverage Consulting Dropbox/Projekte/Claude/Claude Code/dfy-platform-mockups/.claude/worktrees/performance-dashboard`.
- Meta is read-only. No task adds a write call to Meta.
- Never print the Meta token. It travels only in the `Authorization` header (`graphGet`).
- Leave `server/data/product-reference-template.json` alone (unrelated local change).

**Scope changes against the spec, on purpose**

| Spec says (step 1) | This plan | Why |
|---|---|---|
| Creator from old-name rules | Moved to step 2 | A creator list is per brand and belongs with the tag list in Settings |
| Target ROAS and CPA settings | Not in step 1. Colouring compares against the account's own average for the filtered period | No settings UI yet |
| Ladder levels are a setting | Fixed default `500, 1000, 5000, 10000` in the shop's currency, sent by the server | Same |
| Creative detail with daily chart and transcript | Detail shows the creative's ads and landing pages only | Transcript is step 2 |
| "Untagged spend" in the overview | "Format unknown" share and "ads without tracking tags" share | Angle tags do not exist before step 2 |
| Free date range | Presets: last 7, 14, 30 or 90 days | Enough for the weekly review; a date picker can follow |
| Landing page type can be edited | Type is derived from the path (collection, product page, listicle, page) | Editing needs a place to store it; it comes with the tag list in step 2 |
| Frequency | Left out, as the spec says | Reach cannot be added up across days |

## File structure

| File | Responsibility |
|---|---|
| `server/db/schema.ts` (modify) | Two new tables: `performance_ads`, `performance_ad_days` |
| `drizzle/0044_creative_ads.sql` (generated) | Migration for the two tables |
| `shared/performance/creatives.ts` (create) | Types of the API response, name rules (format, promo), landing page parsing, grouping ads into creatives, overview, recent tests, ladder, landing page table. Pure, no I/O |
| `shared/performance/creatives.test.ts` (create) | Tests for the above |
| `server/lib/performance/meta.ts` (modify) | Export `graphGet` and `GRAPH` |
| `server/lib/performance/metaAds.ts` (create) | Pure mappers from Meta rows to table rows, and `syncMetaAds` |
| `server/lib/performance/metaAds.test.ts` (create) | Tests for the mappers |
| `server/lib/performance/sync.ts` (modify) | Run `syncMetaAds` after the Meta spend sync; clear the new tables on full re-sync |
| `server/lib/performance/creatives.ts` (create) | `creativesReport`: SQL sums for a date range → `CreativesResponse` |
| `server/routes/performance.ts` (modify) | `GET /api/performance/creatives` |
| `client/src/lib/api.ts` (modify) | `getPerformanceCreatives` |
| `client/src/components/CreativesView.tsx` (create) | Filters, overview, top creatives, recent tests, landing pages |
| `client/src/pages/workspace/CreativesPage.tsx` (create) | Page shell: access gates, header, date range |
| `client/src/App.tsx`, `client/src/components/WorkspaceLayout.tsx` (modify) | Route and menu point |
| `docs/performance-dashboard.md` (modify) | Short section on the Creatives page |

---

### Task 1: Tables and migration

**Files:**
- Modify: `server/db/schema.ts` (insert after the `performanceSpendCampaignDays` table, before the comment block that starts "Personal access tokens")
- Create (generated): `drizzle/0044_creative_ads.sql`

- [ ] **Step 1: Add the two tables to the schema**

Insert this block right after the closing `);` of `performanceSpendCampaignDays`:

```ts
/**
 * One row per ad that ever had spend (Meta only for now): its names, where it runs and which
 * creative it shows. `creativeKey` groups the ads that use the same media file:
 * "v:<video id>", "i:<image hash>", "s:<post id>" or "a:<ad id>" when Meta gives nothing better.
 * Refreshed by every sync for the ads that had spend in the synced window (names and status change).
 */
export const performanceAds = pgTable(
  "performance_ads",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    brandId: uuid("brand_id").notNull(),
    /** META */
    platform: text("platform").notNull(),
    accountId: text("account_id").notNull(),
    adId: text("ad_id").notNull(),
    adName: text("ad_name").notNull(),
    adsetId: text("adset_id").notNull().default(""),
    adsetName: text("adset_name").notNull().default(""),
    campaignId: text("campaign_id").notNull().default(""),
    campaignName: text("campaign_name").notNull().default(""),
    /** Meta's effective_status (ACTIVE, PAUSED, …); null = the ad is gone from the account */
    status: text("status"),
    adCreatedAt: timestamp("ad_created_at", { withTimezone: true }),
    creativeKey: text("creative_key").notNull(),
    /** video | image | other */
    mediaType: text("media_type").notNull().default("other"),
    /** signed CDN link from Meta; it expires, so it is refreshed whenever the ad is synced */
    thumbnailUrl: text("thumbnail_url"),
    /** the landing page the ad links to, as set on the ad */
    link: text("link"),
    urlTags: text("url_tags"),
    /** the ad's headline */
    title: text("title"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    uniqueIndex("performance_ads_brand_platform_ad_uq").on(t.brandId, t.platform, t.adId),
    index("performance_ads_brand_creative_idx").on(t.brandId, t.creativeKey),
  ],
);

/**
 * Ad × day × country numbers as Meta reports them (level=ad, time_increment=1, breakdowns=country).
 * `day` is the report day in the ad account's time zone. Purchases and purchase value are Meta's
 * attribution, not Shopify's. A synced window replaces the account's rows in it.
 */
export const performanceAdDays = pgTable(
  "performance_ad_days",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    brandId: uuid("brand_id").notNull(),
    platform: text("platform").notNull(),
    accountId: text("account_id").notNull(),
    adId: text("ad_id").notNull(),
    /** YYYY-MM-DD in the account's zone */
    day: text("day").notNull(),
    /** ISO-2 country; "" = unknown */
    country: text("country").notNull().default(""),
    spend: numeric("spend", { precision: 12, scale: 4 }).notNull(),
    impressions: integer("impressions").notNull().default(0),
    outboundClicks: integer("outbound_clicks").notNull().default(0),
    landingPageViews: integer("landing_page_views").notNull().default(0),
    addToCarts: integer("add_to_carts").notNull().default(0),
    purchases: integer("purchases").notNull().default(0),
    purchaseValue: numeric("purchase_value", { precision: 14, scale: 4 }).notNull().default("0"),
    /** 3-second video views */
    video3s: integer("video_3s").notNull().default(0),
    thruplays: integer("thruplays").notNull().default(0),
  },
  (t) => [
    uniqueIndex("performance_ad_days_uq").on(t.brandId, t.platform, t.adId, t.day, t.country),
    index("performance_ad_days_brand_day_idx").on(t.brandId, t.day),
  ],
);
```

- [ ] **Step 2: Generate the migration**

Run: `npx drizzle-kit generate --name creative_ads`
Expected: a new file `drizzle/0044_creative_ads.sql`, a new `drizzle/meta/0044_snapshot.json` and one more entry in `drizzle/meta/_journal.json`.

- [ ] **Step 3: Check the generated SQL**

Run: `cat drizzle/0044_creative_ads.sql`
Expected: exactly two `CREATE TABLE` statements (`performance_ads`, `performance_ad_days`) and four `CREATE ... INDEX` statements. If the file contains anything else (an `ALTER TABLE` on another table, a `DROP`), stop and report it. Do not apply it.

- [ ] **Step 4: Apply it to the dev database**

Run: `npm run db:migrate`
Expected: finishes without an error.

- [ ] **Step 5: Type check**

Run: `npm run check`
Expected: no errors.

---

### Task 2: Shared module, part 1: types, name rules, landing pages

**Files:**
- Create: `shared/performance/creatives.ts`
- Test: `shared/performance/creatives.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `shared/performance/creatives.test.ts`:

```ts
// shared/performance/creatives.test.ts
import { describe, expect, it } from "vitest";
import { FORMAT_UNKNOWN, dayDiff, formatFromNames, isPromo, landingPage, pageType } from "./creatives.js";

const names = (adsetName: string, adName: string, mediaType: "video" | "image" | "other" = "video") => ({ adsetName, adName, mediaType });

describe("formatFromNames", () => {
  it("calls every image a static, whatever the name says", () => {
    expect(formatFromNames(names("27/04_UGC_CB - Listicle", "UGC_CB_2", "image"))).toBe("Static");
  });
  it("reads the format from whole words in the ad set or ad name", () => {
    expect(formatFromNames(names("27/04_UGC_CB - Listicle", "UGC_CB_2"))).toBe("UGC");
    expect(formatFromNames(names("07/08_MINIVSL_SCRIPT3 - Listicle", "HOOK 2 - GGK MINI VSL SCRIPT 3"))).toBe("Mini VSL");
    expect(formatFromNames(names("NEW BILLO ADS_Chloe_Listicle", "Chloe_Hook 2_ finally ditch toxic"))).toBe("UGC");
    expect(formatFromNames(names("CANADA ADS_Listicle_2.19", "Founder Canada"))).toBe("Founder");
  });
  it("counts interview clips (ITW) as podcast, ahead of other words", () => {
    expect(formatFromNames(names("19/08_LDR_ITW_PODCAST_JACKIE_V1- Listicle", "ITW_GUESTSONEARTH_DETERGENT_V1"))).toBe("Podcast");
    expect(formatFromNames(names("24/08_ITW_GGK", "What makes your detergent different"))).toBe("Podcast");
  });
  it("does not match inside a longer word", () => {
    expect(formatFromNames(names("Launch", "FOUNDERS DAY"))).toBe(FORMAT_UNKNOWN);
    expect(formatFromNames(names("02/10_HOLLY_VO - Listicle", "Hook 2"))).toBe(FORMAT_UNKNOWN);
  });
});

describe("isPromo", () => {
  it("is true when campaign, ad set or ad name carries a promo word", () => {
    expect(isPromo({ campaignName: "LVRG_CBO_PROMO_CA", adsetName: "x", adName: "y" })).toBe(true);
    expect(isPromo({ campaignName: "LVRG_CBO_GGK_CA", adsetName: "2026 05/11_HOLIDAY STATIC GGK", adName: "GGK_STATIC_7" })).toBe(true);
    expect(isPromo({ campaignName: "c", adsetName: "a", adName: "Black Friday teaser" })).toBe(true);
  });
  it("is false for evergreen names, and 'Sales Page Test' is not a sale", () => {
    expect(isPromo({ campaignName: "LVRG_CBO_GGK_CA", adsetName: "22/11 - Sales Page Test", adName: "UGC_CB_1" })).toBe(false);
  });
});

describe("landingPage", () => {
  it("keeps host and path, drops protocol, www, query and trailing slash", () => {
    expect(landingPage("https://www.guestsonearth.com/pages/11-reasons-why/?utm_source=fb")).toBe("guestsonearth.com/pages/11-reasons-why");
    expect(landingPage("guestsonearth.com/collections/all-products")).toBe("guestsonearth.com/collections/all-products");
    expect(landingPage("https://www.guestsonearth.com/")).toBe("guestsonearth.com");
  });
  it("is null without a link", () => {
    expect(landingPage(null)).toBeNull();
    expect(landingPage("  ")).toBeNull();
  });
});

describe("pageType", () => {
  it("names the kind of page from its path", () => {
    expect(pageType("guestsonearth.com/collections/all-products")).toBe("Collection");
    expect(pageType("guestsonearth.com/products/great-guest-kit")).toBe("Product page");
    expect(pageType("guestsonearth.com/pages/11-reasons-why-laundry")).toBe("Listicle");
    expect(pageType("guestsonearth.com/pages/great-guest-kit-holiday-offer")).toBe("Page");
    expect(pageType("guestsonearth.com")).toBe("Home");
  });
});

describe("dayDiff", () => {
  it("counts whole days between two dates", () => {
    expect(dayDiff("2026-11-10", "2026-12-10")).toBe(30);
    expect(dayDiff("2026-12-10", "2026-12-10")).toBe(0);
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run --root . shared/performance/creatives.test.ts`
Expected: FAIL, cannot resolve `./creatives.js`.

- [ ] **Step 3: Write the module (part 1)**

Create `shared/performance/creatives.ts`:

```ts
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
}

export const DEFAULT_LADDER = [500, 1000, 5000, 10000];
export const FORMAT_UNKNOWN = "Video, unknown";

/** " A B C " from any text: capitals, every run of other characters becomes one space. */
function words(...parts: string[]): string {
  return ` ${parts.join(" ").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()} `;
}
const has = (text: string, word: string): boolean => text.includes(words(word));

/** First rule that matches wins, so interview clips named "ITW_PODCAST_…FOUNDER" stay Podcast. */
const FORMAT_RULES: Array<{ label: string; words: string[] }> = [
  { label: "Mini VSL", words: ["MINI VSL", "MINIVSL"] },
  { label: "Podcast", words: ["PODCAST", "ITW"] },
  { label: "Founder", words: ["FOUNDER"] },
  { label: "UGC", words: ["UGC", "BILLO"] },
  { label: "Static", words: ["STATIC"] },
];

/** Format from today's free-text names. Step 2 replaces this with tags; until then it is a best guess. */
export function formatFromNames(ad: Pick<CreativeAd, "mediaType" | "adName" | "adsetName">): string {
  if (ad.mediaType === "image") return "Static";
  const text = words(ad.adsetName, ad.adName);
  for (const r of FORMAT_RULES) if (r.words.some((w) => has(text, w))) return r.label;
  return FORMAT_UNKNOWN;
}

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
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run --root . shared/performance/creatives.test.ts`
Expected: PASS, 10 tests.

---

### Task 3: Shared module, part 2: creatives, overview, tests, ladder, landing pages

**Files:**
- Modify: `shared/performance/creatives.ts` (append)
- Test: `shared/performance/creatives.test.ts` (append)

- [ ] **Step 1: Write the failing tests**

Change the import line at the top of `shared/performance/creatives.test.ts` to:

```ts
import {
  FORMAT_UNKNOWN, NO_FILTER, buildCreatives, dayDiff, formatFromNames, isPromo, ladderCounts, landingPage, landingPages, overview, pageType,
  recentTests, testStatus, type CreativeAd, type CreativeRow, type CreativesResponse,
} from "./creatives.js";
```

Append to the file:

```ts
const ad = (over: Partial<CreativeAd> & { adId: string; creativeKey: string }): CreativeAd => ({
  accountId: "act_1", adName: over.adId, adsetName: "27/04_UGC_CB - Listicle", campaignId: "c1", campaignName: "LVRG_CBO_GGK_CA",
  status: "ACTIVE", createdAt: null, mediaType: "video", thumbnailUrl: null, link: "https://www.shop.com/pages/11-reasons-why", title: null,
  hasUrlTags: false, productLine: "GGK", ...over,
});
const row = (over: Partial<CreativeRow> & { adId: string }): CreativeRow => ({
  region: "CA", spend: 0, impressions: 0, outboundClicks: 0, lpv: 0, atc: 0, purchases: 0, value: 0, v3s: 0, thruplays: 0,
  s7: 0, v7: 0, sp7: 0, vp7: 0, lifeSpend: 0, firstDay: "2026-10-01", ...over,
});

/** Two ads share video v:1 (CA and US), one static runs a holiday promo, one video launched 5 days ago. */
const RES: CreativesResponse = {
  currency: "CAD", timezone: "America/Toronto", from: "2026-11-11", to: "2026-12-10",
  regions: [{ key: "CA", label: "Canada", flag: "🇨🇦" }, { key: "US", label: "USA", flag: "🇺🇸" }],
  products: [{ key: "GGK", label: "GGK" }, { key: "LDR", label: "Laundry" }],
  ladder: [500, 1000, 5000, 10000], coverage: { from: "2026-06-14", to: "2026-12-10" },
  ads: [
    ad({ adId: "a1", creativeKey: "v:1", adName: "UGC_CB_1" }),
    ad({ adId: "a2", creativeKey: "v:1", adName: "UGC_CB_1 – Copy", campaignId: "c2", campaignName: "LVRG_CBO_GGK_US", status: "PAUSED", hasUrlTags: true }),
    ad({ adId: "a3", creativeKey: "i:9", adName: "GGK_STATIC_7", mediaType: "image", adsetName: "2026 05/11_HOLIDAY STATIC GGK", link: "https://www.shop.com/collections/the-holiday-sale", productLine: "GGK" }),
    ad({ adId: "a4", creativeKey: "v:2", adName: "Hook 1", adsetName: "05/12_MINIVSL_SCRIPT20", campaignId: "c3", campaignName: "LVRG_CBO_LAUNDRY_CA", productLine: "LDR", link: null }),
  ],
  rows: [
    row({ adId: "a1", region: "CA", spend: 6000, impressions: 100000, outboundClicks: 1500, lpv: 1200, purchases: 60, value: 12000, v3s: 30000, thruplays: 6000, s7: 1000, v7: 1500, sp7: 2000, vp7: 5000, lifeSpend: 12000 }),
    row({ adId: "a2", region: "US", spend: 2000, impressions: 50000, outboundClicks: 500, lpv: 400, purchases: 10, value: 2000, v3s: 10000, thruplays: 1000, lifeSpend: 2000, firstDay: "2026-11-20" }),
    row({ adId: "a3", region: "CA", spend: 1500, impressions: 30000, outboundClicks: 600, lpv: 500, purchases: 40, value: 6000, lifeSpend: 1500, firstDay: "2026-11-05" }),
    row({ adId: "a4", region: "CA", spend: 500, impressions: 20000, outboundClicks: 200, lpv: 150, purchases: 5, value: 1500, v3s: 4000, thruplays: 400, s7: 500, v7: 1500, lifeSpend: 500, firstDay: "2026-12-05" }),
  ],
};

describe("buildCreatives", () => {
  it("groups ads that share a media file and sorts by spend", () => {
    const b = buildCreatives(RES, NO_FILTER);
    expect(b.creatives.map((c) => c.key)).toEqual(["v:1", "i:9", "v:2"]);
    const top = b.creatives[0];
    expect(top.name).toBe("UGC_CB_1");
    expect(top.nameCount).toBe(2);
    expect(top.ads).toHaveLength(2);
    expect(top.totals.spend).toBe(8000);
    expect(top.share).toBeCloseTo(0.8);
    expect(top.rates.roas).toBeCloseTo(1.75);
    expect(top.rates.cpa).toBeCloseTo(8000 / 70);
    expect(top.rates.hookRate).toBeCloseTo(40000 / 150000);
    expect(top.rates.holdRate).toBeCloseTo(7000 / 40000);
    expect(top.format).toBe("UGC");
    expect(top.active).toBe(true);
    expect(top.firstDay).toBe("2026-10-01");
    expect(top.ageDays).toBe(70);
    expect(top.lifeSpend).toBe(14000);
    expect(top.roas7).toBeCloseTo(1.5);
    expect(top.roasPrev7).toBeCloseTo(2.5);
    expect(b.totals.spend).toBe(10000);
  });
  it("leaves hook rate empty for statics", () => {
    const stat = buildCreatives(RES, NO_FILTER).creatives.find((c) => c.key === "i:9")!;
    expect(stat.format).toBe("Static");
    expect(stat.rates.hookRate).toBeNull();
    expect(stat.promo).toBe(true);
  });
  it("filters by region, product line, campaign, offer, status and minimum spend", () => {
    expect(buildCreatives(RES, { ...NO_FILTER, region: "US" }).creatives.map((c) => c.key)).toEqual(["v:1"]);
    expect(buildCreatives(RES, { ...NO_FILTER, region: "US" }).totals.spend).toBe(2000);
    expect(buildCreatives(RES, { ...NO_FILTER, productLine: "LDR" }).creatives.map((c) => c.key)).toEqual(["v:2"]);
    expect(buildCreatives(RES, { ...NO_FILTER, campaignId: "c2" }).creatives[0].totals.spend).toBe(2000);
    expect(buildCreatives(RES, { ...NO_FILTER, offer: "evergreen" }).creatives.map((c) => c.key)).toEqual(["v:1", "v:2"]);
    expect(buildCreatives(RES, { ...NO_FILTER, offer: "promo" }).creatives.map((c) => c.key)).toEqual(["i:9"]);
    expect(buildCreatives(RES, { ...NO_FILTER, activeOnly: true }).creatives[0].totals.spend).toBe(6000);
    const min = buildCreatives(RES, { ...NO_FILTER, minSpend: 1000 });
    expect(min.creatives.map((c) => c.key)).toEqual(["v:1", "i:9"]);
    expect(min.totals.spend).toBe(10000); // shares stay relative to everything that matched the other filters
  });
});

describe("overview", () => {
  it("sums the account and counts launches inside the range", () => {
    const b = buildCreatives(RES, NO_FILTER);
    const o = overview(b, RES);
    expect(o.spend).toBe(10000);
    expect(o.roas).toBeCloseTo(2.15);
    expect(o.cpa).toBeCloseTo(10000 / 115);
    expect(o.creatives).toBe(3);
    expect(o.activeCreatives).toBe(3);
    expect(o.launched).toBe(1); // only v:2 first spent inside 11 Nov – 10 Dec (v:1 started 1 Oct, i:9 on 5 Nov)
    expect(o.top5Share).toBe(1);
    expect(o.unknownFormatShare).toBe(0);
    expect(o.noUrlTagsShare).toBeCloseTo(0.8);
  });
});

describe("recent tests and ladder", () => {
  const b = buildCreatives(RES, NO_FILTER);
  it("picks creatives whose first spend is inside the last N days", () => {
    expect(recentTests(b.creatives, RES.to, 7).map((c) => c.key)).toEqual(["v:2"]);
    expect(recentTests(b.creatives, RES.to, 40).map((c) => c.key)).toEqual(["i:9", "v:2"]);
  });
  it("counts how many passed each spend level since launch", () => {
    const l = ladderCounts(recentTests(b.creatives, RES.to, 90), RES.ladder);
    expect(l.launched).toBe(3);
    expect(l.steps.map((s) => s.count)).toEqual([3, 2, 1, 1]);
    expect(l.steps[1].share).toBeCloseTo(2 / 3);
    expect(ladderCounts([], RES.ladder).steps[0].share).toBeNull();
  });
  it("gives each test a status", () => {
    const by = (k: string) => b.creatives.find((c) => c.key === k)!;
    expect(testStatus(by("v:1"), 2.15, RES.ladder)).toBe("Testing"); // passed the top level but under the account's ROAS
    expect(testStatus({ ...by("v:1"), rates: { ...by("v:1").rates, roas: 2.5 } }, 2.15, RES.ladder)).toBe("Scaling");
    expect(testStatus(by("i:9"), 2.15, RES.ladder)).toBe("Promising");
    expect(testStatus({ ...by("v:2"), active: false }, 2.15, RES.ladder)).toBe("Stopped");
    expect(testStatus({ ...by("v:2"), lifeSpend: 40, ageDays: 6 }, 2.15, RES.ladder)).toBe("Not picked up");
  });
});

describe("landingPages", () => {
  it("sums ads per landing page and keeps ads without a link visible", () => {
    const p = landingPages(RES, NO_FILTER);
    expect(p.map((x) => x.page)).toEqual(["shop.com/pages/11-reasons-why", "shop.com/collections/the-holiday-sale", "(no link)"]);
    expect(p[0].ads).toBe(2);
    expect(p[0].creatives).toBe(1);
    expect(p[0].type).toBe("Listicle");
    expect(p[0].share).toBeCloseTo(0.8);
    expect(p[0].rates.cvr).toBeCloseTo(70 / 1600);
    expect(p[0].rates.lpvRate).toBeCloseTo(1600 / 2000);
    expect(p[1].type).toBe("Collection");
    expect(p[2].type).toBe("Other");
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run --root . shared/performance/creatives.test.ts`
Expected: FAIL, `NO_FILTER`, `buildCreatives` and the others are not exported.

- [ ] **Step 3: Append the implementation**

Append to `shared/performance/creatives.ts`:

```ts
// ── Totals and rates ─────────────────────────────────────────────────────────

export interface Totals {
  spend: number; impressions: number;
  /** impressions of video ads only: the base of the hook rate */
  videoImpressions: number;
  outboundClicks: number; lpv: number; atc: number; purchases: number; value: number; v3s: number; thruplays: number;
}
const zero = (): Totals => ({ spend: 0, impressions: 0, videoImpressions: 0, outboundClicks: 0, lpv: 0, atc: 0, purchases: 0, value: 0, v3s: 0, thruplays: 0 });
function add(t: Totals, r: CreativeRow, video: boolean): void {
  t.spend += r.spend; t.impressions += r.impressions; if (video) t.videoImpressions += r.impressions;
  t.outboundClicks += r.outboundClicks; t.lpv += r.lpv; t.atc += r.atc; t.purchases += r.purchases; t.value += r.value;
  t.v3s += r.v3s; t.thruplays += r.thruplays;
}
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export interface Rates {
  /** Meta purchase value ÷ spend */
  roas: number | null;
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
    roas: div(t.value, t.spend), cpa: div(t.spend, t.purchases), aov: div(t.value, t.purchases), cpm: div(t.spend * 1000, t.impressions),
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

/** Every (row, ad) pair that passes the filter. */
function matching(res: CreativesResponse, f: CreativeFilter): Array<{ row: CreativeRow; ad: CreativeAd }> {
  const byId = new Map(res.ads.map((a) => [a.adId, a]));
  const out: Array<{ row: CreativeRow; ad: CreativeAd }> = [];
  for (const row of res.rows) {
    if (f.region && row.region !== f.region) continue;
    const ad = byId.get(row.adId);
    if (ad && keepAd(ad, f)) out.push({ row, ad });
  }
  return out;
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
  format: string;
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
}

export interface CreativesBuild {
  creatives: CreativeSummary[];
  /** everything that matched the filter, before `minSpend` */
  totals: Totals;
  rates: Rates;
  /** spend of matched ads that carry no URL tags */
  noUrlTagsSpend: number;
}

export function buildCreatives(res: CreativesResponse, f: CreativeFilter): CreativesBuild {
  type Acc = { ads: Map<string, { ad: CreativeAd; spend: number }>; totals: Totals; s7: number; v7: number; sp7: number; vp7: number; life: number; first: string | null };
  const groups = new Map<string, Acc>();
  const totals = zero();
  let noUrlTagsSpend = 0;
  for (const { row, ad } of matching(res, f)) {
    const video = ad.mediaType === "video";
    add(totals, row, video);
    if (!ad.hasUrlTags) noUrlTagsSpend += row.spend;
    let g = groups.get(ad.creativeKey);
    if (!g) { g = { ads: new Map(), totals: zero(), s7: 0, v7: 0, sp7: 0, vp7: 0, life: 0, first: null }; groups.set(ad.creativeKey, g); }
    add(g.totals, row, video);
    g.s7 += row.s7; g.v7 += row.v7; g.sp7 += row.sp7; g.vp7 += row.vp7; g.life += row.lifeSpend;
    if (row.firstDay && (!g.first || row.firstDay < g.first)) g.first = row.firstDay;
    const hit = g.ads.get(ad.adId);
    if (hit) hit.spend += row.spend; else g.ads.set(ad.adId, { ad, spend: row.spend });
  }
  const creatives: CreativeSummary[] = [];
  groups.forEach((g, key) => {
    if (g.totals.spend < f.minSpend) return;
    const ranked = Array.from(g.ads.values()).sort((a, b) => b.spend - a.spend);
    const top = ranked[0].ad;
    const ads = ranked.map((x) => x.ad);
    const pages = Array.from(new Set(ads.map((a) => landingPage(a.link)).filter((p): p is string => p != null)));
    creatives.push({
      key, name: top.adName, nameCount: new Set(ads.map((a) => a.adName)).size, adset: top.adsetName,
      mediaType: top.mediaType, thumbnailUrl: top.thumbnailUrl ?? ads.find((a) => a.thumbnailUrl)?.thumbnailUrl ?? null,
      format: formatFromNames(top), promo: ads.some(isPromo), active: ads.some((a) => a.status === "ACTIVE"),
      ads, totals: g.totals, rates: rates(g.totals), share: totals.spend > 0 ? g.totals.spend / totals.spend : 0,
      firstDay: g.first, ageDays: g.first ? dayDiff(g.first, res.to) : null, lifeSpend: g.life,
      spend7: g.s7, spendPrev7: g.sp7, roas7: div(g.v7, g.s7), roasPrev7: div(g.vp7, g.sp7), pages,
    });
  });
  creatives.sort((a, b) => b.totals.spend - a.totals.spend);
  return { creatives, totals, rates: rates(totals), noUrlTagsSpend };
}

export interface Overview {
  spend: number; roas: number | null; cpa: number | null;
  creatives: number; activeCreatives: number;
  /** creatives whose first spend falls inside the range */
  launched: number;
  /** share of spend in the five biggest creatives */
  top5Share: number | null;
  /** share of spend whose format the names do not reveal */
  unknownFormatShare: number | null;
  /** share of spend on ads without URL tags (Triple Whale needs them) */
  noUrlTagsShare: number | null;
}

export function overview(b: CreativesBuild, res: Pick<CreativesResponse, "from">): Overview {
  const spend = b.totals.spend;
  const sum = (list: CreativeSummary[]) => list.reduce((s, c) => s + c.totals.spend, 0);
  return {
    spend, roas: b.rates.roas, cpa: b.rates.cpa,
    creatives: b.creatives.length, activeCreatives: b.creatives.filter((c) => c.active).length,
    launched: b.creatives.filter((c) => c.firstDay != null && c.firstDay >= res.from).length,
    top5Share: div(sum(b.creatives.slice(0, 5)), spend),
    unknownFormatShare: div(sum(b.creatives.filter((c) => c.format === FORMAT_UNKNOWN)), spend),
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

export function ladderByFormat(tests: CreativeSummary[], levels: number[]): Array<{ format: string; ladder: Ladder }> {
  const by = new Map<string, CreativeSummary[]>();
  for (const c of tests) by.set(c.format, [...(by.get(c.format) ?? []), c]);
  return Array.from(by.entries()).map(([format, list]) => ({ format, ladder: ladderCounts(list, levels) })).sort((a, b) => b.ladder.launched - a.ladder.launched);
}

export type TestStatus = "Scaling" | "Promising" | "Testing" | "Not picked up" | "Stopped";
/** a test Meta did not pick up: live this many days and still under this spend */
const IDLE_DAYS = 5, IDLE_SPEND = 100;
/** fewer purchases than this say nothing about ROAS yet */
const MIN_PURCHASES = 3;

/** Fixed rules. `accountRoas` is the ROAS of everything that matched the filter (no target setting in step 1). */
export function testStatus(c: CreativeSummary, accountRoas: number | null, levels: number[]): TestStatus {
  if (!c.active) return "Stopped";
  const top = levels[levels.length - 1] ?? Infinity;
  const beats = accountRoas != null && c.rates.roas != null && c.rates.roas >= accountRoas;
  if (c.lifeSpend >= top && beats) return "Scaling";
  if ((c.ageDays ?? 0) >= IDLE_DAYS && c.lifeSpend < IDLE_SPEND) return "Not picked up";
  if (c.lifeSpend < top && beats && c.totals.purchases >= MIN_PURCHASES) return "Promising";
  return "Testing";
}

// ── Landing pages ────────────────────────────────────────────────────────────

export const NO_LINK = "(no link)";
export interface PageRow { page: string; type: PageType; ads: number; creatives: number; totals: Totals; rates: Rates; share: number }

export function landingPages(res: CreativesResponse, f: CreativeFilter): PageRow[] {
  const by = new Map<string, { totals: Totals; ads: Set<string>; creatives: Set<string> }>();
  let spend = 0;
  for (const { row, ad } of matching(res, f)) {
    const page = landingPage(ad.link) ?? NO_LINK;
    let g = by.get(page);
    if (!g) { g = { totals: zero(), ads: new Set(), creatives: new Set() }; by.set(page, g); }
    add(g.totals, row, ad.mediaType === "video");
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
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run --root . shared/performance/creatives.test.ts`
Expected: PASS, 18 tests.

- [ ] **Step 5: Type check**

Run: `npm run check`
Expected: no errors.

---

### Task 4: Meta rows → table rows (pure mappers)

**Files:**
- Modify: `server/lib/performance/meta.ts` (two exports)
- Create: `server/lib/performance/metaAds.ts`
- Test: `server/lib/performance/metaAds.test.ts`

- [ ] **Step 1: Export the Graph helpers from meta.ts**

In `server/lib/performance/meta.ts` change

```ts
const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
```

to

```ts
export const GRAPH = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
```

and change

```ts
async function graphGet<T>(url: string, token: string): Promise<T> {
```

to

```ts
export async function graphGet<T>(url: string, token: string): Promise<T> {
```

- [ ] **Step 2: Write the failing tests**

Create `server/lib/performance/metaAds.test.ts`:

```ts
// server/lib/performance/metaAds.test.ts
import { describe, expect, it } from "vitest";
import { actionValue, adDayRows, adFact, fallbackAd, type AdInsightRow, type MetaAd } from "./metaAds.js";

const B = "brand-1", ACT = "act_1";

describe("actionValue", () => {
  it("takes the first action type that is present", () => {
    const list = [{ action_type: "omni_purchase", value: "4" }, { action_type: "purchase", value: "3" }];
    expect(actionValue(list, ["purchase", "omni_purchase"])).toBe(3);
    expect(actionValue(list, ["offsite_conversion.fb_pixel_purchase", "omni_purchase"])).toBe(4);
    expect(actionValue(undefined, ["purchase"])).toBe(0);
  });
});

describe("adDayRows", () => {
  const base: AdInsightRow = {
    ad_id: "a1", date_start: "2026-12-01", country: "ca", spend: "12.5", impressions: "1000",
    outbound_clicks: [{ action_type: "outbound_click", value: "20" }],
    actions: [
      { action_type: "purchase", value: "2" }, { action_type: "landing_page_view", value: "15" },
      { action_type: "add_to_cart", value: "5" }, { action_type: "video_view", value: "300" },
    ],
    action_values: [{ action_type: "purchase", value: "180.4" }],
    video_thruplay_watched_actions: [{ action_type: "video_view", value: "40" }],
  };
  it("maps one Meta row to one table row", () => {
    expect(adDayRows(B, ACT, [base])).toEqual([{
      brandId: B, platform: "META", accountId: ACT, adId: "a1", day: "2026-12-01", country: "CA",
      spend: "12.5000", impressions: 1000, outboundClicks: 20, landingPageViews: 15, addToCarts: 5,
      purchases: 2, purchaseValue: "180.4000", video3s: 300, thruplays: 40,
    }]);
  });
  it("sums rows that land on the same ad, day and country, and treats odd countries as unknown", () => {
    const rows = adDayRows(B, ACT, [{ ...base, country: "unknown" }, { ...base, country: "" }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].country).toBe("");
    expect(rows[0].spend).toBe("25.0000");
    expect(rows[0].purchases).toBe(4);
  });
  it("skips rows without an ad id, a day, or any delivery", () => {
    expect(adDayRows(B, ACT, [{ ...base, ad_id: undefined }, { date_start: "", ad_id: "a1" }, { ad_id: "a2", date_start: "2026-12-01", spend: "0", impressions: "0" }])).toEqual([]);
  });
});

describe("adFact", () => {
  const fb = { adName: "old name", adsetId: "s0", adsetName: "old set", campaignId: "c0", campaignName: "old campaign" };
  it("reads a video ad", () => {
    const ad: MetaAd = {
      id: "a1", name: "UGC_CB_1", created_time: "2026-04-27T10:00:00+0000", effective_status: "ACTIVE",
      adset: { id: "s1", name: "27/04_UGC_CB - Listicle" }, campaign: { id: "c1", name: "LVRG_CBO_GGK_CA" },
      creative: {
        video_id: "777", thumbnail_url: "https://cdn/t.jpg", url_tags: "tw_adid={{ad.id}}", effective_object_story_id: "1_2",
        object_story_spec: { video_data: { title: "POV you have HIGH standards", call_to_action: { value: { link: "https://www.shop.com/pages/11-reasons-why" } } } },
      },
    };
    expect(adFact(B, ACT, ad, fb)).toMatchObject({
      brandId: B, platform: "META", accountId: ACT, adId: "a1", adName: "UGC_CB_1", adsetId: "s1", adsetName: "27/04_UGC_CB - Listicle",
      campaignId: "c1", campaignName: "LVRG_CBO_GGK_CA", status: "ACTIVE", creativeKey: "v:777", mediaType: "video",
      thumbnailUrl: "https://cdn/t.jpg", link: "https://www.shop.com/pages/11-reasons-why", urlTags: "tw_adid={{ad.id}}", title: "POV you have HIGH standards",
    });
    expect(adFact(B, ACT, ad, fb).adCreatedAt?.toISOString()).toBe("2026-04-27T10:00:00.000Z");
  });
  it("reads an image ad built from an asset feed", () => {
    const ad: MetaAd = { id: "a2", name: "GGK_STATIC_7", creative: { image_url: "https://cdn/i.jpg", asset_feed_spec: { images: [{ hash: "abc" }], link_urls: [{ website_url: "https://shop.com/collections/all" }], titles: [{ text: "Up to 40% Off" }] } } };
    expect(adFact(B, ACT, ad, fb)).toMatchObject({ creativeKey: "i:abc", mediaType: "image", thumbnailUrl: "https://cdn/i.jpg", link: "https://shop.com/collections/all", title: "Up to 40% Off", adsetName: "old set", campaignName: "old campaign", status: null, urlTags: null });
  });
  it("falls back to the post id, then the ad id", () => {
    expect(adFact(B, ACT, { id: "a3", creative: { effective_object_story_id: "9_9" } }, fb)).toMatchObject({ creativeKey: "s:9_9", mediaType: "other", adName: "old name" });
    expect(adFact(B, ACT, { id: "a4" }, fb)).toMatchObject({ creativeKey: "a:a4", mediaType: "other" });
  });
});

describe("fallbackAd", () => {
  it("builds a minimal row for an ad Meta no longer lists", () => {
    expect(fallbackAd(B, ACT, { ad_id: "a9", ad_name: "Gone", adset_id: "s9", adset_name: "Set", campaign_id: "c9", campaign_name: "Camp", date_start: "2026-12-01" }))
      .toMatchObject({ adId: "a9", adName: "Gone", adsetName: "Set", campaignName: "Camp", status: null, creativeKey: "a:a9", mediaType: "other", link: null });
  });
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run --root . server/lib/performance/metaAds.test.ts`
Expected: FAIL, cannot resolve `./metaAds.js`.

- [ ] **Step 4: Write the mappers**

Create `server/lib/performance/metaAds.ts`:

```ts
// server/lib/performance/metaAds.ts
/**
 * Meta Marketing API → performance_ad_days + performance_ads (the Creatives page).
 * Ad-level insights per day and country, and for every ad seen there its names, status and the
 * creative it shows (media file, landing page link, headline, thumbnail). Read-only; the token
 * travels only in the Authorization header (graphGet).
 *
 * Kept apart from the spend sync (meta.ts): the dashboard's spend must never wait for, or fail
 * with, the ad-level pass. The pass is resumable: it walks 14-day chunks oldest first and starts
 * 3 days before the last stored day, so an interrupted backfill continues where it stopped.
 */
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "../db.js";
import type { PerformanceClientConfig } from "./config.js";
import { GRAPH, actId, graphGet } from "./meta.js";
import { addDays, dateChunks } from "./time.js";

export const ADS_BACKFILL_DAYS = 180;
const CHUNK_DAYS = 14;
/** chunks per run: a first backfill spreads over several sync runs instead of blocking one for long */
const MAX_CHUNKS_PER_RUN = 4;

type Act = { action_type: string; value: string };
export interface AdInsightRow {
  ad_id?: string; ad_name?: string; adset_id?: string; adset_name?: string; campaign_id?: string; campaign_name?: string;
  date_start: string; country?: string; spend?: string; impressions?: string;
  outbound_clicks?: Act[]; actions?: Act[]; action_values?: Act[]; video_thruplay_watched_actions?: Act[];
}
interface MetaCreative {
  video_id?: string; image_hash?: string; thumbnail_url?: string; image_url?: string; url_tags?: string; effective_object_story_id?: string;
  object_story_spec?: {
    link_data?: { link?: string; name?: string; image_hash?: string };
    video_data?: { video_id?: string; title?: string; call_to_action?: { value?: { link?: string } } };
    template_data?: { link?: string; name?: string };
  };
  asset_feed_spec?: { videos?: Array<{ video_id?: string }>; images?: Array<{ hash?: string }>; link_urls?: Array<{ website_url?: string }>; titles?: Array<{ text?: string }> };
}
export interface MetaAd {
  id: string; name?: string; created_time?: string; effective_status?: string;
  adset?: { id?: string; name?: string }; campaign?: { id?: string; name?: string }; creative?: MetaCreative;
}
export type AdDayRow = typeof schema.performanceAdDays.$inferInsert;
export type AdRow = typeof schema.performanceAds.$inferInsert;

/** Meta lists a purchase under several action types; the first one present is used so nothing is counted twice. */
const PURCHASE = ["purchase", "omni_purchase", "offsite_conversion.fb_pixel_purchase"];
const ADD_TO_CART = ["add_to_cart", "omni_add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"];

export function actionValue(list: Act[] | undefined, types: string[]): number {
  for (const t of types) {
    const hit = list?.find((x) => x.action_type === t);
    if (hit) return Number(hit.value) || 0;
  }
  return 0;
}

/** Ad × day × country rows with delivery; duplicates (two "unknown" countries) are summed. */
export function adDayRows(brandId: string, accountId: string, rows: AdInsightRow[]): AdDayRow[] {
  type Sum = { adId: string; day: string; country: string; spend: number; impressions: number; outboundClicks: number; landingPageViews: number; addToCarts: number; purchases: number; purchaseValue: number; video3s: number; thruplays: number };
  const byKey = new Map<string, Sum>();
  for (const r of rows) {
    if (!r.ad_id || !r.date_start) continue;
    const spend = Number(r.spend ?? 0), impressions = Number(r.impressions ?? 0);
    if (!(spend > 0) && !(impressions > 0)) continue;
    const cc = (r.country ?? "").toUpperCase();
    const country = /^[A-Z]{2}$/.test(cc) ? cc : "";
    const key = `${r.ad_id}|${r.date_start}|${country}`;
    let s = byKey.get(key);
    if (!s) { s = { adId: r.ad_id, day: r.date_start, country, spend: 0, impressions: 0, outboundClicks: 0, landingPageViews: 0, addToCarts: 0, purchases: 0, purchaseValue: 0, video3s: 0, thruplays: 0 }; byKey.set(key, s); }
    s.spend += spend; s.impressions += impressions;
    s.outboundClicks += actionValue(r.outbound_clicks, ["outbound_click"]);
    s.landingPageViews += actionValue(r.actions, ["landing_page_view"]);
    s.addToCarts += actionValue(r.actions, ADD_TO_CART);
    s.purchases += actionValue(r.actions, PURCHASE);
    s.purchaseValue += actionValue(r.action_values, PURCHASE);
    s.video3s += actionValue(r.actions, ["video_view"]);
    s.thruplays += actionValue(r.video_thruplay_watched_actions, ["video_view"]);
  }
  return Array.from(byKey.values()).map((s) => ({
    brandId, platform: "META", accountId, adId: s.adId, day: s.day, country: s.country,
    spend: s.spend.toFixed(4), impressions: Math.round(s.impressions), outboundClicks: Math.round(s.outboundClicks),
    landingPageViews: Math.round(s.landingPageViews), addToCarts: Math.round(s.addToCarts), purchases: Math.round(s.purchases),
    purchaseValue: s.purchaseValue.toFixed(4), video3s: Math.round(s.video3s), thruplays: Math.round(s.thruplays),
  }));
}

export interface AdNameFallback { adName: string; adsetId: string; adsetName: string; campaignId: string; campaignName: string }

/** One ad's facts. Names fall back to what the insights row carried when the ads list leaves them out. */
export function adFact(brandId: string, accountId: string, ad: MetaAd, fb: AdNameFallback): AdRow {
  const c = ad.creative ?? {};
  const oss = c.object_story_spec ?? {};
  const afs = c.asset_feed_spec ?? {};
  const videoId = c.video_id ?? oss.video_data?.video_id ?? afs.videos?.[0]?.video_id ?? null;
  const imageHash = c.image_hash ?? oss.link_data?.image_hash ?? afs.images?.[0]?.hash ?? null;
  const creativeKey = videoId ? `v:${videoId}` : imageHash ? `i:${imageHash}` : c.effective_object_story_id ? `s:${c.effective_object_story_id}` : `a:${ad.id}`;
  // Meta writes the offset as "+0000"; with a colon every JavaScript engine reads it
  const created = ad.created_time ? new Date(ad.created_time.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) : null;
  return {
    brandId, platform: "META", accountId, adId: ad.id,
    adName: ad.name ?? fb.adName, adsetId: ad.adset?.id ?? fb.adsetId, adsetName: ad.adset?.name ?? fb.adsetName,
    campaignId: ad.campaign?.id ?? fb.campaignId, campaignName: ad.campaign?.name ?? fb.campaignName,
    status: ad.effective_status ?? null, adCreatedAt: created && !Number.isNaN(created.getTime()) ? created : null,
    creativeKey, mediaType: videoId ? "video" : imageHash ? "image" : "other",
    thumbnailUrl: c.thumbnail_url ?? c.image_url ?? null,
    link: oss.link_data?.link ?? oss.video_data?.call_to_action?.value?.link ?? oss.template_data?.link ?? afs.link_urls?.[0]?.website_url ?? null,
    urlTags: c.url_tags ?? null,
    title: oss.video_data?.title ?? oss.link_data?.name ?? oss.template_data?.name ?? afs.titles?.[0]?.text ?? null,
    updatedAt: new Date(),
  };
}

const namesOf = (r: AdInsightRow): AdNameFallback => ({
  adName: r.ad_name ?? r.ad_id ?? "", adsetId: r.adset_id ?? "", adsetName: r.adset_name ?? "", campaignId: r.campaign_id ?? "", campaignName: r.campaign_name ?? "",
});

/** An ad with spend that Meta's ads list no longer returns (deleted): keep its numbers under its own key. */
export function fallbackAd(brandId: string, accountId: string, r: AdInsightRow): AdRow {
  return adFact(brandId, accountId, { id: r.ad_id ?? "" }, namesOf(r));
}
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run --root . server/lib/performance/metaAds.test.ts`
Expected: PASS, 8 tests.

---

### Task 5: The ad-level sync

**Files:**
- Modify: `server/lib/performance/metaAds.ts` (append)
- Modify: `server/lib/performance/sync.ts`

- [ ] **Step 1: Append `syncMetaAds` to metaAds.ts**

```ts
const INSIGHT_FIELDS = "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,outbound_clicks,actions,action_values,video_thruplay_watched_actions";
const AD_FIELDS = "id,name,created_time,effective_status,adset{id,name},campaign{id,name},creative{id,video_id,image_hash,thumbnail_url,image_url,url_tags,effective_object_story_id,object_story_spec,asset_feed_spec}";
/** ad ids per ads request: 40 keeps the filter well inside Meta's URL limits */
const AD_ID_CHUNK = 40;

async function pageAll<T>(first: string, token: string): Promise<T[]> {
  const all: T[] = [];
  let url: string | null = first;
  while (url) {
    const page: { data?: T[]; paging?: { next?: string } } = await graphGet(url, token);
    all.push(...(page.data ?? []));
    url = page.paging?.next ?? null;
  }
  return all;
}

/** Last stored day of the account's ad rows; null = none yet. */
async function lastAdDay(brandId: string, accountId: string): Promise<string | null> {
  const [r] = (await db.execute<{ d: string | null }>(sql`
    SELECT MAX(day) AS d FROM performance_ad_days WHERE brand_id = ${brandId} AND platform = 'META' AND account_id = ${accountId}
  `)).rows;
  return r?.d ?? null;
}

/**
 * Pull ad-level days and ad facts for every Meta account of the brand. Resumes 3 days before the
 * last stored day (late-attributed purchases settle), or 180 days back on the first run, and does
 * at most MAX_CHUNKS_PER_RUN chunks, so a first backfill finishes over a few sync runs.
 */
export async function syncMetaAds(config: PerformanceClientConfig): Promise<{ rows: number }> {
  const { token, accounts } = config.meta;
  if (!token || !accounts.length) return { rows: 0 };
  const to = new Date();
  let rows = 0;
  for (const acct of accounts) {
    const id = actId(acct.id);
    const last = await lastAdDay(config.brandId, id);
    const floor = addDays(to, -ADS_BACKFILL_DAYS);
    const resume = last ? addDays(new Date(`${last}T00:00:00Z`), -3) : floor;
    const from = resume > floor ? resume : floor;
    for (const [since, until] of dateChunks(from, to, CHUNK_DAYS).slice(0, MAX_CHUNKS_PER_RUN)) {
      const params = new URLSearchParams({
        level: "ad", fields: INSIGHT_FIELDS, breakdowns: "country", time_increment: "1",
        time_range: JSON.stringify({ since, until }), limit: "500",
      });
      const insights = await pageAll<AdInsightRow>(`${GRAPH}/${id}/insights?${params.toString()}`, token);
      const days = adDayRows(config.brandId, id, insights);

      // facts for every ad that delivered in the window
      const seen = new Map<string, AdInsightRow>();
      for (const r of insights) if (r.ad_id && !seen.has(r.ad_id)) seen.set(r.ad_id, r);
      const ids = Array.from(seen.keys());
      const facts = new Map<string, AdRow>();
      for (let i = 0; i < ids.length; i += AD_ID_CHUNK) {
        const p = new URLSearchParams({
          filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: ids.slice(i, i + AD_ID_CHUNK) }]),
          fields: AD_FIELDS, limit: String(AD_ID_CHUNK),
        });
        for (const ad of await pageAll<MetaAd>(`${GRAPH}/${id}/ads?${p.toString()}`, token)) {
          const r = seen.get(ad.id);
          if (r) facts.set(ad.id, adFact(config.brandId, id, ad, namesOf(r)));
        }
      }
      const adRows: AdRow[] = ids.map((adId) => facts.get(adId) ?? fallbackAd(config.brandId, id, seen.get(adId)!));

      // The window is re-pulled as a whole: replace the account's rows in it.
      await db.transaction(async (tx) => {
        await tx.delete(schema.performanceAdDays).where(and(
          eq(schema.performanceAdDays.brandId, config.brandId), eq(schema.performanceAdDays.platform, "META"),
          eq(schema.performanceAdDays.accountId, id), gte(schema.performanceAdDays.day, since), lte(schema.performanceAdDays.day, until),
        ));
        for (let i = 0; i < days.length; i += 500) await tx.insert(schema.performanceAdDays).values(days.slice(i, i + 500));
      });
      for (let i = 0; i < adRows.length; i += 200) {
        await db.insert(schema.performanceAds).values(adRows.slice(i, i + 200)).onConflictDoUpdate({
          target: [schema.performanceAds.brandId, schema.performanceAds.platform, schema.performanceAds.adId],
          set: {
            accountId: sql`excluded.account_id`, adName: sql`excluded.ad_name`, adsetId: sql`excluded.adset_id`, adsetName: sql`excluded.adset_name`,
            campaignId: sql`excluded.campaign_id`, campaignName: sql`excluded.campaign_name`, status: sql`excluded.status`,
            // an ad Meta no longer lists comes back without creative facts: keep what an earlier sync stored
            adCreatedAt: sql`COALESCE(excluded.ad_created_at, performance_ads.ad_created_at)`,
            creativeKey: sql`CASE WHEN excluded.media_type = 'other' AND performance_ads.media_type <> 'other' THEN performance_ads.creative_key ELSE excluded.creative_key END`,
            mediaType: sql`CASE WHEN excluded.media_type = 'other' THEN performance_ads.media_type ELSE excluded.media_type END`,
            thumbnailUrl: sql`COALESCE(excluded.thumbnail_url, performance_ads.thumbnail_url)`,
            link: sql`COALESCE(excluded.link, performance_ads.link)`,
            urlTags: sql`COALESCE(excluded.url_tags, performance_ads.url_tags)`,
            title: sql`COALESCE(excluded.title, performance_ads.title)`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
      }
      rows += days.length;
    }
  }
  return { rows };
}
```

- [ ] **Step 2: Run it after the Meta spend sync**

In `server/lib/performance/sync.ts` add the import below the `syncMetaSpend` import:

```ts
import { syncMetaAds } from "./metaAds.js";
```

In `runBrandSync`, directly after this existing line

```ts
        console.log(`[performance] ${brandName}: ${source} synced ${rows} rows in ${((Date.now() - startedAt.getTime()) / 1000).toFixed(1)}s`);
```

add:

```ts
        if (source === "meta") {
          // Ad-level rows feed the Creatives page only. Own time budget and own error handling: a slow first
          // backfill or a failure here never marks the spend sync as failed. It resumes from the last stored day.
          const t = Date.now();
          await withTimeout(syncMetaAds(config), SOURCE_TIMEOUT_MS.meta, "meta ads sync")
            .then((r) => { if (r.rows) console.log(`[performance] ${brandName}: meta ads synced ${r.rows} rows in ${((Date.now() - t) / 1000).toFixed(1)}s`); })
            .catch((err) => logSyncError(brandName, "meta ads", err));
        }
```

- [ ] **Step 3: Clear the new tables on a full re-sync**

In `clearBrandData` in the same file, after the line that deletes `performanceSpendCampaignDays`, add:

```ts
  await db.delete(schema.performanceAdDays).where(eq(schema.performanceAdDays.brandId, brandId));
  await db.delete(schema.performanceAds).where(eq(schema.performanceAds.brandId, brandId));
```

- [ ] **Step 4: Type check and run all tests**

Run: `npm run check && npm test`
Expected: no type errors; all tests pass.

- [ ] **Step 5: Run the sync once against Guests on Earth in the dev database**

The dev brand id of Guests on Earth is `ab822b37-f5ad-4d52-89ed-7b0f4f605918`. Run:

```bash
npx tsx --env-file=.env.local -e "(async () => { const { getClientConfig } = await import('./server/lib/performance/config.ts'); const { syncMetaAds } = await import('./server/lib/performance/metaAds.ts'); const cfg = await getClientConfig('ab822b37-f5ad-4d52-89ed-7b0f4f605918', 'Guests on Earth'); const t = Date.now(); const r = await syncMetaAds(cfg); console.log('rows', r.rows, 'seconds', Math.round((Date.now() - t) / 1000)); process.exit(0); })().catch((e) => { console.error(e.message); process.exit(1); });"
```

Expected: `rows` above 0 and no error. One run covers 56 days (4 chunks). Run the same command three more times until a run reports only a few thousand rows, which means it reached today.

If Meta answers "Please reduce the amount of data you're asking for", change `CHUNK_DAYS` to `7` and `MAX_CHUNKS_PER_RUN` to `8`, then run again.
If it says the brand has no Meta token in dev, stop and report: the dev database has no connection for this brand, and the check has to wait for a deployed build.

- [ ] **Step 6: Check what landed**

```bash
npx tsx --env-file=.env.local -e "(async () => { const { db } = await import('./server/lib/db.ts'); const { sql } = await import('drizzle-orm'); const b = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918'; const d = (await db.execute(sql\`SELECT MIN(day) AS first, MAX(day) AS last, COUNT(*)::int AS n, COUNT(DISTINCT ad_id)::int AS ads, ROUND(SUM(spend))::int AS spend FROM performance_ad_days WHERE brand_id = \${b}\`)).rows[0]; const a = (await db.execute(sql\`SELECT media_type, COUNT(*)::int AS n, COUNT(link)::int AS with_link, COUNT(thumbnail_url)::int AS with_thumb FROM performance_ads WHERE brand_id = \${b} GROUP BY media_type\`)).rows; console.log(d, a); process.exit(0); })();"
```

Expected: `first` about 180 days back, `last` today or yesterday, `ads` in the hundreds, and most ads with `media_type` video or image, a link and a thumbnail. If nearly all ads are `other`, the `AD_FIELDS` request is not returning the creative: print one raw ad (without the token) and fix the field list before going on.

---

### Task 6: Report and route

**Files:**
- Create: `server/lib/performance/creatives.ts`
- Modify: `server/routes/performance.ts`

- [ ] **Step 1: Write the report**

Create `server/lib/performance/creatives.ts`:

```ts
// server/lib/performance/creatives.ts
/**
 * Creatives report: sums the stored ad days per ad and region for a date range and returns them
 * with the ads' facts. Grouping into creatives and every table is done by the shared builder
 * (shared/performance/creatives.ts) in the browser, so filters need no second request.
 * Read-only on our own tables; nothing is fetched from Meta here.
 */
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../db.js";
import { OTHER_REGION } from "../../../shared/performance/engine.js";
import { DEFAULT_LADDER, type CreativeAd, type CreativeRow, type CreativesResponse, type MediaType } from "../../../shared/performance/creatives.js";
import { productLineForCampaign, type PerformanceClientConfig } from "./config.js";
import { actId } from "./meta.js";
import { regionFor } from "./shopify.js";
import { addDays, ymd } from "./time.js";

const shift = (day: string, n: number): string => ymd(addDays(new Date(`${day}T00:00:00Z`), n));

type AggRow = {
  ad_id: string; account_id: string; country: string;
  spend: number; impressions: number; outbound_clicks: number; lpv: number; atc: number; purchases: number; value: number; v3s: number; thruplays: number;
  s7: number; v7: number; sp7: number; vp7: number; life_spend: number; first_day: string | null;
};

/** `from` and `to` are YYYY-MM-DD, both inclusive, in the ad account's days. */
export async function creativesReport(config: PerformanceClientConfig, from: string, to: string): Promise<CreativesResponse> {
  const last7 = shift(to, -6), prevTo = shift(to, -7), prevFrom = shift(to, -13);
  const inRange = sql`day >= ${from} AND day <= ${to}`;
  const agg = (await db.execute<AggRow>(sql`
    SELECT ad_id, account_id, country,
      COALESCE(SUM(spend) FILTER (WHERE ${inRange}), 0)::float8 AS spend,
      COALESCE(SUM(impressions) FILTER (WHERE ${inRange}), 0)::float8 AS impressions,
      COALESCE(SUM(outbound_clicks) FILTER (WHERE ${inRange}), 0)::float8 AS outbound_clicks,
      COALESCE(SUM(landing_page_views) FILTER (WHERE ${inRange}), 0)::float8 AS lpv,
      COALESCE(SUM(add_to_carts) FILTER (WHERE ${inRange}), 0)::float8 AS atc,
      COALESCE(SUM(purchases) FILTER (WHERE ${inRange}), 0)::float8 AS purchases,
      COALESCE(SUM(purchase_value) FILTER (WHERE ${inRange}), 0)::float8 AS value,
      COALESCE(SUM(video_3s) FILTER (WHERE ${inRange}), 0)::float8 AS v3s,
      COALESCE(SUM(thruplays) FILTER (WHERE ${inRange}), 0)::float8 AS thruplays,
      COALESCE(SUM(spend) FILTER (WHERE day >= ${last7}), 0)::float8 AS s7,
      COALESCE(SUM(purchase_value) FILTER (WHERE day >= ${last7}), 0)::float8 AS v7,
      COALESCE(SUM(spend) FILTER (WHERE day >= ${prevFrom} AND day <= ${prevTo}), 0)::float8 AS sp7,
      COALESCE(SUM(purchase_value) FILTER (WHERE day >= ${prevFrom} AND day <= ${prevTo}), 0)::float8 AS vp7,
      COALESCE(SUM(spend), 0)::float8 AS life_spend,
      MIN(day) FILTER (WHERE spend > 0) AS first_day
    FROM performance_ad_days
    WHERE brand_id = ${config.brandId} AND platform = 'META' AND day <= ${to}
    GROUP BY ad_id, account_id, country
    HAVING COALESCE(SUM(spend) FILTER (WHERE ${inRange}), 0) > 0
  `)).rows;

  // country → region; rows without a country take the ad account's region
  const accountRegion = new Map(config.meta.accounts.map((a) => [actId(a.id), a.region]));
  const merged = new Map<string, CreativeRow>();
  for (const r of agg) {
    const region = r.country ? regionFor(r.country, config.regionMapping) : (accountRegion.get(r.account_id) ?? OTHER_REGION.key);
    const key = `${r.ad_id}|${region}`;
    const n = (v: unknown) => Number(v) || 0;
    const hit = merged.get(key);
    if (!hit) {
      merged.set(key, {
        adId: r.ad_id, region, spend: n(r.spend), impressions: n(r.impressions), outboundClicks: n(r.outbound_clicks), lpv: n(r.lpv), atc: n(r.atc),
        purchases: n(r.purchases), value: n(r.value), v3s: n(r.v3s), thruplays: n(r.thruplays),
        s7: n(r.s7), v7: n(r.v7), sp7: n(r.sp7), vp7: n(r.vp7), lifeSpend: n(r.life_spend), firstDay: r.first_day,
      });
      continue;
    }
    hit.spend += n(r.spend); hit.impressions += n(r.impressions); hit.outboundClicks += n(r.outbound_clicks); hit.lpv += n(r.lpv); hit.atc += n(r.atc);
    hit.purchases += n(r.purchases); hit.value += n(r.value); hit.v3s += n(r.v3s); hit.thruplays += n(r.thruplays);
    hit.s7 += n(r.s7); hit.v7 += n(r.v7); hit.sp7 += n(r.sp7); hit.vp7 += n(r.vp7); hit.lifeSpend += n(r.life_spend);
    if (r.first_day && (!hit.firstDay || r.first_day < hit.firstDay)) hit.firstDay = r.first_day;
  }
  const rows = Array.from(merged.values());

  const wanted = new Set(rows.map((r) => r.adId));
  const stored = await db.select().from(schema.performanceAds).where(eq(schema.performanceAds.brandId, config.brandId));
  const ads: CreativeAd[] = stored.filter((a) => wanted.has(a.adId)).map((a) => ({
    adId: a.adId, accountId: a.accountId, adName: a.adName, adsetName: a.adsetName, campaignId: a.campaignId, campaignName: a.campaignName,
    status: a.status, createdAt: a.adCreatedAt ? a.adCreatedAt.toISOString() : null,
    creativeKey: a.creativeKey, mediaType: (a.mediaType === "video" || a.mediaType === "image" ? a.mediaType : "other") as MediaType,
    thumbnailUrl: a.thumbnailUrl, link: a.link, title: a.title, hasUrlTags: Boolean(a.urlTags && a.urlTags.trim()),
    productLine: productLineForCampaign(a.campaignName, config.productLines),
  }));

  const [cov] = (await db.execute<{ first: string | null; last: string | null }>(sql`
    SELECT MIN(day) AS first, MAX(day) AS last FROM performance_ad_days WHERE brand_id = ${config.brandId} AND platform = 'META'
  `)).rows;

  return {
    currency: config.shopCurrency ?? "EUR", timezone: config.shopTimezone, from, to,
    regions: [...config.regions.map(({ key, label, flag }) => ({ key, label, flag })), OTHER_REGION],
    products: config.productLines.map(({ key, label }) => ({ key, label })),
    ladder: DEFAULT_LADDER,
    coverage: cov?.first && cov.last ? { from: cov.first, to: cov.last } : null,
    ads, rows,
  };
}
```

- [ ] **Step 2: Add the route**

In `server/routes/performance.ts`:

Add this line to the route list in the header comment, below the `/retention` line:

```ts
 *   GET  /api/performance/creatives?brandId=&from=YYYY-MM-DD&to=YYYY-MM-DD → CreativesResponse  ad-level Meta numbers for the Creatives page
```

Add the import below the `retentionReport` import:

```ts
import { creativesReport } from "../lib/performance/creatives.js";
```

Add this handler right after the `/retention` handler:

```ts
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
```

- [ ] **Step 3: Type check**

Run: `npm run check`
Expected: no errors.

- [ ] **Step 4: Check the report against the stored rows**

```bash
npx tsx --env-file=.env.local -e "(async () => { const { getClientConfig } = await import('./server/lib/performance/config.ts'); const { creativesReport } = await import('./server/lib/performance/creatives.ts'); const { buildCreatives, overview, NO_FILTER, landingPages } = await import('./shared/performance/creatives.ts'); const cfg = await getClientConfig('ab822b37-f5ad-4d52-89ed-7b0f4f605918', 'Guests on Earth'); const to = new Date().toISOString().slice(0, 10); const from = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10); const r = await creativesReport(cfg, from, to); const b = buildCreatives(r, NO_FILTER); console.log({ ads: r.ads.length, rows: r.rows.length, coverage: r.coverage }); console.log(overview(b, r)); console.log(b.creatives.slice(0, 5).map((c) => [c.name, c.format, Math.round(c.totals.spend), c.rates.roas?.toFixed(2)])); console.log(landingPages(r, NO_FILTER).slice(0, 5).map((p) => [p.page, Math.round(p.totals.spend), p.rates.roas?.toFixed(2)])); process.exit(0); })();"
```

Expected, as an order of magnitude (the read-only pull of 10 Dec 2026 for 10 Nov – 10 Dec showed 669 ads, CA$541k spend, ROAS 2.24, top creative `GGK_STATIC_7`, top page `guestsonearth.com/collections/all-products`): several hundred ads, spend in the hundreds of thousands, ROAS near 2. Numbers will differ by date. A spend of 0 or a ROAS far from 2 means the sync or the sums are wrong: stop and find out why.

---

### Task 7: API client, page shell, route and menu

**Files:**
- Modify: `client/src/lib/api.ts`
- Create: `client/src/pages/workspace/CreativesPage.tsx`
- Create: `client/src/components/CreativesView.tsx` (a first version that only loads and shows the overview; Tasks 8–10 extend it)
- Modify: `client/src/App.tsx`
- Modify: `client/src/components/WorkspaceLayout.tsx`

- [ ] **Step 1: API function**

In `client/src/lib/api.ts`, extend the type imports near `PerformanceRetention`:

```ts
import type { CreativesResponse as PerformanceCreatives } from "@shared/performance/creatives";
```

Change `export type { PerformanceCohorts, PerformanceRetention };` to:

```ts
export type { PerformanceCohorts, PerformanceRetention, PerformanceCreatives };
```

Add below `getPerformanceRetention`:

```ts
/** Creatives: ad-level Meta numbers for a date range (YYYY-MM-DD, both inclusive). */
export function getPerformanceCreatives(brandId: string, from: string, to: string): Promise<PerformanceCreatives> {
  const q = new URLSearchParams({ brandId, from, to });
  return get(`/api/performance/creatives?${q.toString()}`);
}
```

- [ ] **Step 2: The view, first version**

Create `client/src/components/CreativesView.tsx`:

```tsx
// client/src/components/CreativesView.tsx
/**
 * Creatives — Meta's ad-level numbers for one brand and date range.
 *   filters        country, product line, campaign, offer, active only, minimum spend
 *   A overview     spend, Meta ROAS, CPA, creatives, launches, concentration, gaps
 *   B top creatives (Task 8) · C recent tests (Task 9) · G landing pages (Task 10)
 * Math: shared/performance/creatives.ts. Data: GET /api/performance/creatives.
 * Spec: docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { getPerformanceCreatives, type PerformanceCreatives } from "@/lib/api";
import { SegButton, selectCls } from "@/components/PerformanceUi";
import { money, num } from "@shared/performance/engine";
import { NO_FILTER, buildCreatives, overview, type CreativeFilter } from "@shared/performance/creatives";

export const CREATIVE_SECTIONS = [
  { id: "cr-overview", label: "Overview" },
  { id: "cr-top", label: "Top creatives" },
  { id: "cr-tests", label: "Recent tests" },
  { id: "cr-pages", label: "Landing pages" },
];

/** Percent with one decimal below 10%, none above. */
export const pc = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`);
export const x2 = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}x`);

export const cardCls = "rounded-xl border border-white/[0.07] bg-[#0D0F12]";
export const thCls = "px-3 py-2 text-[10px] font-mono uppercase tracking-wider text-white/35 font-normal whitespace-nowrap";
export const tdCls = "px-3 py-2 text-[12px] font-mono text-white/75 whitespace-nowrap";

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={`${cardCls} px-4 py-3`}>
      <div className="text-[10px] font-mono uppercase tracking-wider text-white/35">{label}</div>
      <div className="mt-1 text-xl font-semibold text-white/90">{value}</div>
      {note && <div className="mt-0.5 text-[11px] font-mono text-white/40">{note}</div>}
    </div>
  );
}

export default function CreativesView({ brandId, from, to, reloadKey }: {
  brandId: string;
  /** YYYY-MM-DD, both inclusive */
  from: string;
  to: string;
  /** changes whenever the page reloads its data: refetch then */
  reloadKey: number;
}) {
  // Tagged with its request, so a brand or range switch never shows the previous numbers.
  const [loaded, setLoaded] = useState<{ tag: string; value: PerformanceCreatives } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<CreativeFilter>(NO_FILTER);
  const tag = `${brandId}|${from}|${to}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    getPerformanceCreatives(brandId, from, to)
      .then((r) => { if (!cancelled) setLoaded({ tag: `${brandId}|${from}|${to}`, value: r }); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [brandId, from, to, reloadKey]);

  // another brand's filter values mean nothing here
  useEffect(() => { setFilter(NO_FILTER); }, [brandId]);

  const res = loaded?.tag === tag ? loaded.value : null;
  const built = useMemo(() => (res ? buildCreatives(res, filter) : null), [res, filter]);
  const over = useMemo(() => (res && built ? overview(built, res) : null), [res, built]);
  const campaigns = useMemo(() => {
    if (!res) return [];
    const by = new Map<string, string>();
    for (const a of res.ads) if (a.campaignId) by.set(a.campaignId, a.campaignName);
    return Array.from(by.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [res]);

  if (error) {
    return <div className="flex items-center gap-2 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs font-mono text-rose-300"><AlertTriangle size={13} /> {error}</div>;
  }
  if (!res || !built || !over) {
    return <div className="flex items-center gap-2 text-white/40 text-sm"><Loader2 size={14} className="animate-spin" /> {loading ? "Loading…" : "No data"}</div>;
  }
  if (!res.coverage) {
    return <p className="text-xs font-mono text-white/45">No ad data yet. It arrives with the next Meta sync (Performance → Refresh) and fills 180 days of history over the following syncs.</p>;
  }

  const cur = res.currency;
  const set = (patch: Partial<CreativeFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const partial = res.coverage.from > res.from;

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3 flex-wrap">
        <select className={selectCls} value={filter.region} onChange={(e) => set({ region: e.target.value })} aria-label="Country">
          <option value="">All countries</option>
          {res.regions.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
        {res.products.length > 0 && (
          <select className={selectCls} value={filter.productLine} onChange={(e) => set({ productLine: e.target.value })} aria-label="Product line">
            <option value="">All product lines</option>
            {res.products.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        )}
        <select className={selectCls} value={filter.campaignId} onChange={(e) => set({ campaignId: e.target.value })} aria-label="Campaign">
          <option value="">All campaigns</option>
          {campaigns.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <div className="inline-flex items-center gap-1">
          {(["all", "evergreen", "promo"] as const).map((o) => (
            <SegButton key={o} active={filter.offer === o} onClick={() => set({ offer: o })} title={o === "evergreen" ? "Hide ads whose campaign, ad set or ad name says promo, holiday, BFCM, Black Friday, cyber or sale" : undefined}>
              {o === "all" ? "All ads" : o === "evergreen" ? "Evergreen only" : "Promo only"}
            </SegButton>
          ))}
        </div>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/55">
          <input type="checkbox" checked={filter.activeOnly} onChange={(e) => set({ activeOnly: e.target.checked })} /> Active ads only
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/55">
          Min spend
          <select className={selectCls} value={filter.minSpend} onChange={(e) => set({ minSpend: Number(e.target.value) })}>
            {[0, 100, 500, 1000].map((v) => <option key={v} value={v}>{v === 0 ? "none" : money(v, 0, cur)}</option>)}
          </select>
        </label>
      </div>

      {partial && (
        <p className="text-[11px] font-mono text-amber-300/80">Ad history is still loading: data starts {res.coverage.from}. The selected range starts {res.from}.</p>
      )}

      <section id="cr-overview" className="scroll-mt-16 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white/85">Overview</h2>
          <p className="text-[11px] font-mono text-white/40 mt-0.5">Meta's own numbers. Purchases include returning customers, so this ROAS is not the NC ROAS on Performance.</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Spend" value={money(over.spend, 0, cur)} />
          <Stat label="Meta ROAS" value={x2(over.roas)} />
          <Stat label="CPA" value={money(over.cpa, 0, cur)} note="spend per Meta purchase" />
          <Stat label="Creatives" value={num(over.creatives)} note={`${num(over.activeCreatives)} with an active ad`} />
          <Stat label="Launched in range" value={num(over.launched)} note="first spend inside the range" />
          <Stat label="Top 5 share" value={pc(over.top5Share)} note="of spend in the 5 biggest creatives" />
          <Stat label="Format unknown" value={pc(over.unknownFormatShare)} note="of spend, names do not say" />
          <Stat label="No tracking tags" value={pc(over.noUrlTagsShare)} note="of spend on ads without URL tags" />
        </div>
      </section>
    </div>
  );
}
```

- [ ] **Step 3: The page**

Create `client/src/pages/workspace/CreativesPage.tsx`:

```tsx
/**
 * DESIGN: Studio Control Room — Creatives
 *
 * Creative reporting for the ACTIVE brand from Meta's ad-level numbers: top creatives, recent
 * tests with the ascension ladder, landing pages. Reads data the Meta sync stores; connecting
 * sources and Refresh stay on Performance.
 * Access: managers + admins, on brands an admin unlocked in Settings → Clients
 * (brands.performance_enabled) — the same switch as Performance and Retention.
 * Spec: docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md
 */
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Clapperboard, Loader2, Lock, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useBrand } from "@/contexts/BrandContext";
import { usePerformanceData } from "@/hooks/usePerformanceData";
import { EmptyState, SegButton } from "@/components/PerformanceUi";
import CreativesView, { CREATIVE_SECTIONS } from "@/components/CreativesView";
import { validTimeZone } from "@shared/performance/engine";

const RANGES = [7, 14, 30, 90];

/** Today as YYYY-MM-DD in the shop's time zone (the browser's when unknown). */
function today(tz: string | undefined): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function shiftDay(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export default function CreativesPage() {
  const { role } = useAuth();
  const { activeBrandId, activeBrand } = useBrand();
  const canUse = role === "admin" || role === "manager";
  const unlocked = Boolean(activeBrand?.performanceEnabled); // admin switch in Settings → Clients
  const [days, setDays] = useState(30);
  const { config, running, data, source, error } = usePerformanceData(activeBrandId, canUse && unlocked);
  const tz = validTimeZone(config?.timezone);
  const to = useMemo(() => today(tz), [tz, data?.now]);
  const from = shiftDay(to, -(days - 1));

  if (!canUse) {
    return <EmptyState icon={ShieldAlert} title="Managers and admins only" body="Ask an admin to upgrade your role to see creative reporting." />;
  }
  if (!activeBrandId) {
    return <EmptyState icon={Clapperboard} title="Select a brand" body="Creatives is scoped to the active brand. Pick one in the switcher above." />;
  }
  if (!unlocked) {
    return (
      <EmptyState
        icon={Lock}
        title={`Creatives is locked for ${activeBrand?.name ?? "this brand"}`}
        body={role === "admin"
          ? "Unlock it in Settings → Clients (Performance switch, it covers all three pages). Then connect the brand's Meta account on the Performance page."
          : "Ask an admin to unlock it in Settings → Clients."}
        action={role === "admin" ? { label: "Open Settings → Clients", href: "/workspace/settings?tab=clients" } : undefined}
      />
    );
  }

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="p-8 space-y-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Creatives / Meta ads</div>
          <h1 className="text-lg font-semibold text-white/90 mt-1">{activeBrand?.name ?? "Brand"}</h1>
          <p className="text-xs text-white/40 font-mono mt-1">
            {from} to {to}{running ? " · syncing…" : ""} ·{" "}
            <Link href="/workspace/performance" className="text-cyan-300/70 hover:text-cyan-300">data sources and refresh are on Performance</Link>
          </p>
        </div>
        <div className="inline-flex items-center gap-1">
          {RANGES.map((d) => <SegButton key={d} active={days === d} onClick={() => setDays(d)}>{d} days</SegButton>)}
        </div>
      </div>

      <nav aria-label="Sections" className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.06] pb-2">
        {CREATIVE_SECTIONS.map((l) => (
          <button key={l.id} type="button" onClick={() => jump(l.id)} className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-mono text-white/50 hover:text-cyan-300 hover:bg-white/[0.04] transition-colors">
            {l.label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs font-mono text-rose-300">
          <AlertTriangle size={13} /> {error}
        </div>
      )}

      {source === null ? (
        !error && <div className="flex items-center gap-2 text-white/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading…</div>
      ) : source !== "live" ? (
        <p className="text-xs font-mono text-white/45">Creatives needs live data: connect Meta under Performance → Data sources.</p>
      ) : (
        <CreativesView brandId={activeBrandId} from={from} to={to} reloadKey={data?.now ?? 0} />
      )}
    </div>
  );
}
```

- [ ] **Step 4: Route**

In `client/src/App.tsx` add below the `RetentionPage` import:

```tsx
import CreativesPage from "./pages/workspace/CreativesPage";
```

and below the `/workspace/retention` route block:

```tsx
      {/* Creatives — creative reporting from Meta's ad-level numbers for the active brand.
          Same gate as Performance (managers + admins, brand unlocked). */}
      <Route path="/workspace/creatives">
        <RequireAuth><WorkspaceLayout><CreativesPage /></WorkspaceLayout></RequireAuth>
      </Route>
```

- [ ] **Step 5: Menu point**

In `client/src/components/WorkspaceLayout.tsx`:

Add `Clapperboard` to the `lucide-react` import that already lists `LayoutDashboard, BarChart3, Lock, Repeat,`.

Add below the `RETENTION_ITEM` constant:

```tsx
// Creatives: creative reporting from Meta's ad-level numbers (top creatives, recent tests, landing pages).
// Same access and the same per-brand unlock as Performance, directly below Retention.
const CREATIVES_ITEM = {
  id: "creatives",
  label: "Creatives",
  icon: Clapperboard,
  path: "/workspace/creatives",
  description: "Creative reporting",
};
```

Change

```tsx
    ...(showAdTools ? [PERFORMANCE_ITEM, RETENTION_ITEM] : []),
```

to

```tsx
    ...(showAdTools ? [PERFORMANCE_ITEM, RETENTION_ITEM, CREATIVES_ITEM] : []),
```

Change

```tsx
                  {(item.id === "performance" || item.id === "retention") && performanceLocked && !collapsed && (
```

to

```tsx
                  {(item.id === "performance" || item.id === "retention" || item.id === "creatives") && performanceLocked && !collapsed && (
```

- [ ] **Step 6: Type check**

Run: `npm run check`
Expected: no errors.

- [ ] **Step 7: Look at it**

Start the dev server with the preview tool (`preview_start`, the project's entry in `.claude/launch.json`; never through Bash). Open `/workspace/creatives`, pick Guests on Earth.
Expected: the menu shows **Creatives** below Retention; the page shows the filter row and eight overview cards with a spend in the hundreds of thousands and a ROAS near 2 for "30 days". Switching to "Evergreen only" lowers the spend and the ROAS. The browser console shows no errors.

---

### Task 8: Top creatives table

**Files:**
- Modify: `client/src/components/CreativesView.tsx`

- [ ] **Step 1: Add the table component**

In `client/src/components/CreativesView.tsx`, change the React import to:

```tsx
import { Fragment, useEffect, useMemo, useState } from "react";
```

change the lucide import to:

```tsx
import { AlertTriangle, ChevronDown, ChevronRight, ImageOff, Loader2 } from "lucide-react";
```

and change the shared import to:

```tsx
import { NO_FILTER, buildCreatives, overview, type CreativeFilter, type CreativeSummary, type Rates } from "@shared/performance/creatives";
```

Add these pieces above `export default function CreativesView`:

```tsx
/** Green when clearly better than the account, red when clearly worse. `lowerIsBetter` for costs. */
function tone(v: number | null, base: number | null, lowerIsBetter = false): string {
  if (v == null || base == null || base <= 0) return "";
  const r = lowerIsBetter ? base / v : v / base;
  return r >= 1.15 ? "text-emerald-300" : r <= 0.85 ? "text-rose-300" : "";
}

function Thumb({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return <div className="h-10 w-10 rounded bg-white/[0.04] flex items-center justify-center"><ImageOff size={13} className="text-white/25" /></div>;
  return <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} className="h-10 w-10 rounded object-cover bg-white/[0.04]" />;
}

/** Spend and ROAS of the last 7 days against the 7 before. */
function Trend({ c }: { c: CreativeSummary }) {
  if (c.spendPrev7 <= 0 && c.spend7 <= 0) return <span className="text-white/25">—</span>;
  const spend = c.spendPrev7 > 0 ? c.spend7 / c.spendPrev7 - 1 : null;
  const roas = c.roas7 != null && c.roasPrev7 != null && c.roasPrev7 > 0 ? c.roas7 / c.roasPrev7 - 1 : null;
  const fmt = (d: number | null) => (d == null ? "new" : `${d >= 0 ? "+" : ""}${Math.round(d * 100)}%`);
  const col = (d: number | null) => (d == null ? "text-white/45" : d >= 0.1 ? "text-emerald-300" : d <= -0.1 ? "text-rose-300" : "text-white/55");
  return (
    <span title="Last 7 days against the 7 days before">
      <span className={col(spend)}>spend {fmt(spend)}</span>
      <span className="text-white/25"> · </span>
      <span className={col(roas)}>ROAS {roas == null ? "—" : fmt(roas)}</span>
    </span>
  );
}

const PAGE = 25;

function TopCreatives({ creatives, base, currency }: { creatives: CreativeSummary[]; base: Rates; currency: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const list = creatives.slice(0, shown);
  return (
    <div className={`${cardCls} overflow-x-auto`}>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-white/[0.06]">
            <th className={thCls}>Creative</th><th className={thCls}>Format</th>
            <th className={`${thCls} text-right`}>Spend</th><th className={`${thCls} text-right`}>Share</th>
            <th className={`${thCls} text-right`}>ROAS</th><th className={`${thCls} text-right`}>CPA</th><th className={`${thCls} text-right`}>AOV</th>
            <th className={`${thCls} text-right`}>CPM</th><th className={`${thCls} text-right`}>Hook</th><th className={`${thCls} text-right`}>Hold</th>
            <th className={`${thCls} text-right`}>CTR</th><th className={`${thCls} text-right`}>Purch / LPV</th>
            <th className={`${thCls} text-right`}>Age</th><th className={thCls}>Last 7 days</th>
          </tr>
        </thead>
        <tbody>
          {list.map((c) => (
            <Fragment key={c.key}>
              <tr className="border-b border-white/[0.04] hover:bg-white/[0.02] cursor-pointer" onClick={() => setOpen(open === c.key ? null : c.key)}>
                <td className={tdCls}>
                  <div className="flex items-center gap-2.5">
                    {open === c.key ? <ChevronDown size={12} className="text-white/35 shrink-0" /> : <ChevronRight size={12} className="text-white/35 shrink-0" />}
                    <Thumb url={c.thumbnailUrl} />
                    <div className="min-w-0">
                      <div className="text-white/85 truncate max-w-[260px]" title={c.name}>{c.name}</div>
                      <div className="text-[10px] text-white/35">
                        {c.ads.length} {c.ads.length === 1 ? "ad" : "ads"}{c.nameCount > 1 ? ` · ${c.nameCount} names` : ""}{c.promo ? " · promo" : ""}{c.active ? "" : " · not active"}
                      </div>
                    </div>
                  </div>
                </td>
                <td className={tdCls}>{c.format}</td>
                <td className={`${tdCls} text-right text-white/90`}>{money(c.totals.spend, 0, currency)}</td>
                <td className={`${tdCls} text-right`}>{pc(c.share)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.roas, base.roas)}`}>{x2(c.rates.roas)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.cpa, base.cpa, true)}`}>{money(c.rates.cpa, 0, currency)}</td>
                <td className={`${tdCls} text-right`}>{money(c.rates.aov, 0, currency)}</td>
                <td className={`${tdCls} text-right`}>{money(c.rates.cpm, 2, currency)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.hookRate, base.hookRate)}`}>{pc(c.rates.hookRate)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.holdRate, base.holdRate)}`}>{pc(c.rates.holdRate)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.ctr, base.ctr)}`}>{pc(c.rates.ctr)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.cvr, base.cvr)}`}>{pc(c.rates.cvr)}</td>
                <td className={`${tdCls} text-right`}>{c.ageDays == null ? "—" : `${c.ageDays} d`}</td>
                <td className={tdCls}><Trend c={c} /></td>
              </tr>
              {open === c.key && (
                <tr className="border-b border-white/[0.04] bg-white/[0.015]">
                  <td colSpan={14} className="px-6 py-3">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-white/35 mb-1.5">Ads that show this creative</div>
                    <div className="space-y-1">
                      {c.ads.map((a) => (
                        <div key={a.adId} className="text-[11px] font-mono text-white/60 flex gap-3 flex-wrap">
                          <span className="text-white/80">{a.adName}</span>
                          <span>{a.campaignName}</span>
                          <span className="text-white/40">{a.adsetName}</span>
                          <span className={a.status === "ACTIVE" ? "text-emerald-300/80" : "text-white/35"}>{a.status ?? "gone"}</span>
                        </div>
                      ))}
                    </div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-white/35 mt-3 mb-1">Landing pages</div>
                    <div className="text-[11px] font-mono text-white/60">{c.pages.length ? c.pages.join(" · ") : "no link on these ads"}</div>
                    <div className="text-[11px] font-mono text-white/40 mt-2">First spend {c.firstDay ?? "—"} · spend since then {money(c.lifeSpend, 0, currency)}</div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {list.length === 0 && <tr><td colSpan={14} className={`${tdCls} text-white/40`}>No creative matches these filters.</td></tr>}
        </tbody>
      </table>
      {creatives.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="w-full py-2 text-[11px] font-mono text-cyan-300/80 hover:text-cyan-300 border-t border-white/[0.06]">
          Show {Math.min(PAGE, creatives.length - shown)} more of {creatives.length}
        </button>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Put the section on the page**

In the JSX returned by `CreativesView`, directly after the closing `</section>` of `cr-overview`, add:

```tsx
      <section id="cr-top" className="scroll-mt-16 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white/85">Top creatives</h2>
          <p className="text-[11px] font-mono text-white/40 mt-0.5">One row per video or image, with every ad that shows it. Green and red compare against the account average for these filters. Hook = 3-second views ÷ impressions. Hold = ThruPlays ÷ 3-second views.</p>
        </div>
        <TopCreatives creatives={built.creatives} base={built.rates} currency={cur} />
      </section>
```

- [ ] **Step 3: Type check**

Run: `npm run check`
Expected: no errors.

- [ ] **Step 4: Look at it**

Reload `/workspace/creatives` for Guests on Earth, 30 days.
Expected: a table sorted by spend with thumbnails. If every thumbnail shows the placeholder icon, check the browser console for a blocked image request (content security policy) and report it instead of changing the policy. The first rows are large creatives (on 10 Dec 2026: `GGK_STATIC_7`, `Founder Canada`). A static shows "—" for Hook and Hold. A click on a row opens its ads and landing pages. "Show 25 more" adds rows. No console errors.

---

### Task 9: Recent tests and the ascension ladder

**Files:**
- Modify: `client/src/components/CreativesView.tsx`

- [ ] **Step 1: Add the component**

Extend the shared import in `client/src/components/CreativesView.tsx` to:

```tsx
import {
  NO_FILTER, buildCreatives, ladderByFormat, ladderCounts, overview, recentTests, testStatus,
  type CreativeFilter, type CreativeSummary, type Ladder, type Rates, type TestStatus,
} from "@shared/performance/creatives";
```

Add above `export default function CreativesView`:

```tsx
const STATUS_CLS: Record<TestStatus, string> = {
  Scaling: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
  Promising: "bg-cyan-500/15 text-cyan-300 border-cyan-400/30",
  Testing: "bg-white/[0.05] text-white/60 border-white/[0.1]",
  "Not picked up": "bg-amber-500/10 text-amber-300 border-amber-400/25",
  Stopped: "bg-white/[0.03] text-white/35 border-white/[0.06]",
};
const TEST_WINDOWS = [7, 14, 30];

function LadderRow({ label, ladder }: { label: string; ladder: Ladder }) {
  return (
    <tr className="border-b border-white/[0.04]">
      <td className={`${tdCls} text-white/85`}>{label}</td>
      <td className={`${tdCls} text-right`}>{num(ladder.launched)}</td>
      {ladder.steps.map((s) => (
        <td key={s.level} className={`${tdCls} text-right`}>{num(s.count)} <span className="text-white/35">({pc(s.share)})</span></td>
      ))}
    </tr>
  );
}

function RecentTests({ creatives, to, levels, accountRoas, currency }: { creatives: CreativeSummary[]; to: string; levels: number[]; accountRoas: number | null; currency: string }) {
  const [days, setDays] = useState(14);
  const tests = useMemo(() => recentTests(creatives, to, days), [creatives, to, days]);
  const all = useMemo(() => ladderCounts(tests, levels), [tests, levels]);
  const byFormat = useMemo(() => ladderByFormat(tests, levels), [tests, levels]);
  // newest batch first; a batch is the ad set of the creative's biggest ad
  const batches = useMemo(() => {
    const by = new Map<string, CreativeSummary[]>();
    for (const c of tests) by.set(c.adset, [...(by.get(c.adset) ?? []), c]);
    return Array.from(by.entries()).sort((a, b) => (a[1][0].firstDay! < b[1][0].firstDay! ? 1 : -1));
  }, [tests]);

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1">
        {TEST_WINDOWS.map((d) => <SegButton key={d} active={days === d} onClick={() => setDays(d)}>Last {d} days</SegButton>)}
      </div>

      <div className={`${cardCls} overflow-x-auto`}>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-white/[0.06]">
              <th className={thCls}>Ascension ladder</th><th className={`${thCls} text-right`}>Launched</th>
              {levels.map((l) => <th key={l} className={`${thCls} text-right`}>Passed {money(l, 0, currency)}</th>)}
            </tr>
          </thead>
          <tbody>
            <LadderRow label="All tests" ladder={all} />
            {byFormat.map((f) => <LadderRow key={f.format} label={f.format} ladder={f.ladder} />)}
          </tbody>
        </table>
      </div>

      {batches.length === 0 && <p className="text-xs font-mono text-white/45">No creative had its first spend in the last {days} days (with these filters).</p>}
      {batches.map(([adset, list]) => (
        <div key={adset} className={`${cardCls} overflow-x-auto`}>
          <div className="px-3 py-2 border-b border-white/[0.06] text-[11px] font-mono text-white/55">
            <span className="text-white/85">{adset || "(no ad set name)"}</span> · first spend {list[0].firstDay} · {list.length} {list.length === 1 ? "creative" : "creatives"}
          </div>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className={thCls}>Creative</th><th className={thCls}>Status</th><th className={thCls}>Format</th>
                <th className={`${thCls} text-right`}>Spend since launch</th><th className={`${thCls} text-right`}>ROAS</th><th className={`${thCls} text-right`}>CPA</th>
                <th className={`${thCls} text-right`}>Purchases</th><th className={`${thCls} text-right`}>Hook</th><th className={`${thCls} text-right`}>CTR</th><th className={`${thCls} text-right`}>Age</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const st = testStatus(c, accountRoas, levels);
                return (
                  <tr key={c.key} className="border-b border-white/[0.04]">
                    <td className={tdCls}><div className="flex items-center gap-2.5"><Thumb url={c.thumbnailUrl} /><span className="text-white/85 truncate max-w-[240px]" title={c.name}>{c.name}</span></div></td>
                    <td className={tdCls}><span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] ${STATUS_CLS[st]}`}>{st}</span></td>
                    <td className={tdCls}>{c.format}</td>
                    <td className={`${tdCls} text-right text-white/90`}>{money(c.lifeSpend, 0, currency)}</td>
                    <td className={`${tdCls} text-right ${tone(c.rates.roas, accountRoas)}`}>{x2(c.rates.roas)}</td>
                    <td className={`${tdCls} text-right`}>{money(c.rates.cpa, 0, currency)}</td>
                    <td className={`${tdCls} text-right`}>{num(c.totals.purchases)}</td>
                    <td className={`${tdCls} text-right`}>{pc(c.rates.hookRate)}</td>
                    <td className={`${tdCls} text-right`}>{pc(c.rates.ctr)}</td>
                    <td className={`${tdCls} text-right`}>{c.ageDays == null ? "—" : `${c.ageDays} d`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Put the section on the page**

Directly after the closing `</section>` of `cr-top`, add:

```tsx
      <section id="cr-tests" className="scroll-mt-16 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white/85">Recent tests</h2>
          <p className="text-[11px] font-mono text-white/40 mt-0.5">
            Creatives whose first spend falls in the chosen days, grouped by ad set. The ladder counts how many passed each spend level since launch.
            Scaling = passed the top level at or above the account's ROAS. Promising = above the account's ROAS with 3+ purchases. Not picked up = live 5+ days under {money(100, 0, cur)}.
            A test only shows here when its first spend lies inside the selected date range.
          </p>
        </div>
        <RecentTests creatives={built.creatives} to={res.to} levels={res.ladder} accountRoas={built.rates.roas} currency={cur} />
      </section>
```

- [ ] **Step 3: Type check**

Run: `npm run check`
Expected: no errors.

- [ ] **Step 4: Look at it**

Reload the page, choose "90 days" at the top, then "Last 30 days" in Recent tests.
Expected: a ladder table with "All tests" and one row per format, counts falling from left to right; below it one card per ad set with its creatives and a status chip each. With "Active ads only" on, no row shows "Stopped". No console errors.

---

### Task 10: Landing pages

**Files:**
- Modify: `client/src/components/CreativesView.tsx`

- [ ] **Step 1: Add the component**

Add `landingPages` and `type PageRow` to the shared import list in `client/src/components/CreativesView.tsx`. Add above `export default function CreativesView`:

```tsx
function LandingPages({ pages, base, currency }: { pages: PageRow[]; base: Rates; currency: string }) {
  return (
    <div className={`${cardCls} overflow-x-auto`}>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-white/[0.06]">
            <th className={thCls}>Landing page</th><th className={thCls}>Type</th>
            <th className={`${thCls} text-right`}>Ads</th><th className={`${thCls} text-right`}>Creatives</th>
            <th className={`${thCls} text-right`}>Spend</th><th className={`${thCls} text-right`}>Share</th>
            <th className={`${thCls} text-right`}>ROAS</th><th className={`${thCls} text-right`}>CPA</th><th className={`${thCls} text-right`}>AOV</th>
            <th className={`${thCls} text-right`}>LPV / click</th><th className={`${thCls} text-right`}>Purch / LPV</th>
          </tr>
        </thead>
        <tbody>
          {pages.map((p) => (
            <tr key={p.page} className="border-b border-white/[0.04]">
              <td className={`${tdCls} text-white/85`}><span className="truncate inline-block max-w-[380px] align-bottom" title={p.page}>{p.page}</span></td>
              <td className={tdCls}>{p.type}</td>
              <td className={`${tdCls} text-right`}>{num(p.ads)}</td>
              <td className={`${tdCls} text-right`}>{num(p.creatives)}</td>
              <td className={`${tdCls} text-right text-white/90`}>{money(p.totals.spend, 0, currency)}</td>
              <td className={`${tdCls} text-right`}>{pc(p.share)}</td>
              <td className={`${tdCls} text-right ${tone(p.rates.roas, base.roas)}`}>{x2(p.rates.roas)}</td>
              <td className={`${tdCls} text-right ${tone(p.rates.cpa, base.cpa, true)}`}>{money(p.rates.cpa, 0, currency)}</td>
              <td className={`${tdCls} text-right`}>{money(p.rates.aov, 0, currency)}</td>
              <td className={`${tdCls} text-right`}>{pc(p.rates.lpvRate)}</td>
              <td className={`${tdCls} text-right ${tone(p.rates.cvr, base.cvr)}`}>{pc(p.rates.cvr)}</td>
            </tr>
          ))}
          {pages.length === 0 && <tr><td colSpan={11} className={`${tdCls} text-white/40`}>No ad matches these filters.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: Put the section on the page**

Inside `CreativesView`, below the line that defines `over`, add:

```tsx
  const pages = useMemo(() => (res ? landingPages(res, filter) : []), [res, filter]);
```

Directly after the closing `</section>` of `cr-tests`, add:

```tsx
      <section id="cr-pages" className="scroll-mt-16 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-white/85">Landing pages</h2>
          <p className="text-[11px] font-mono text-white/40 mt-0.5">The page each ad links to, read from the ad itself. Purchases are Meta-attributed. Use "Evergreen only" to compare pages without promo traffic.</p>
        </div>
        <LandingPages pages={pages} base={built.rates} currency={cur} />
      </section>
```

- [ ] **Step 3: Type check and tests**

Run: `npm run check && npm test`
Expected: no type errors; all tests pass.

- [ ] **Step 4: Look at it**

Reload the page, 30 days.
Expected: about ten rows for Guests on Earth, the largest ones `guestsonearth.com/collections/all-products`, `…/pages/11-reasons-why-laundry` and `…/pages/11-reasons-why`, with types Collection and Listicle. Shares add up to 100%. No console errors.

---

### Task 11: Documentation

**Files:**
- Modify: `docs/performance-dashboard.md`

- [ ] **Step 1: Find the place**

Run: `grep -n "^## " docs/performance-dashboard.md`
Add the new section after the section that describes the Retention page (or at the end of the file when there is none).

- [ ] **Step 2: Add the section**

```markdown
## Creatives page

Menu: **Creatives**, below Retention. Same access as Performance: managers and admins, on brands unlocked in Settings → Clients.

**What it shows.** Meta's own ad-level numbers for the active brand:

- **Overview**: spend, Meta ROAS, CPA, number of creatives, launches in the range, share of spend in the five biggest creatives, share of spend with unknown format, share of spend on ads without URL tags.
- **Top creatives**: one row per video or image with every ad that shows it. Hook rate is 3-second views ÷ impressions, hold rate is ThruPlays ÷ 3-second views.
- **Recent tests**: creatives whose first spend falls in the last 7, 14 or 30 days, grouped by ad set, with a status and the ascension ladder (how many passed 500, 1,000, 5,000 and 10,000 in spend since launch).
- **Landing pages**: the page each ad links to, with spend, ROAS and purchases per landing page view.

**Read this before comparing numbers.** Purchases and ROAS on this page are Meta-attributed and include returning customers. They are not the new-customer numbers on the Performance page.

**Filters.** Country, product line, campaign, "Evergreen only / Promo only" (an ad counts as promo when its campaign, ad set or ad name contains promo, holiday, BFCM, Black Friday, cyber or sale), active ads only, minimum spend.

**Where the data comes from.** Every Meta sync also pulls ad-level rows per day and country and each ad's names, media file, link and thumbnail (tables `performance_ads` and `performance_ad_days`). The first run loads 180 days over a few syncs; the page says so while history is still loading. Nothing is written to Meta.

**Not there yet.** Angle, ICP, creator and visual style need tags (step 2). New-customer ROAS and % new visitors per creative need Triple Whale (step 3). Format is a best guess from today's ad names until tags exist.

Spec: `docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md`.
```

---

### Task 12: Final check

- [ ] **Step 1: Tests and types**

Run: `npm test && npm run check`
Expected: every test passes, including `shared/performance/creatives.test.ts` (18) and `server/lib/performance/metaAds.test.ts` (8); no type errors.

- [ ] **Step 2: A regular sync still works and stays fast**

With the dev server running, open Performance for Guests on Earth and click Refresh.
Expected in the server log: `Guests on Earth: meta synced … rows` followed by `Guests on Earth: meta ads synced … rows in …s`, the second one within about a minute once the backfill is done. The Meta source shows no error in Data sources.

- [ ] **Step 3: Cross-check one number against Meta**

Pick the largest creative on the Creatives page for "7 days", all filters off. Compare its spend with the same ads in Ads Manager for the same 7 days (or with a read-only insights request).
Expected: within 2% (today's spend moves while you look). A larger gap means the day window or the country merge is wrong: find out before reporting done.

- [ ] **Step 4: Another brand and the locked state**

Switch to a brand without Meta connected.
Expected: the page says "Creatives needs live data" or "No ad data yet", not an error. Switch to a locked brand: the lock screen shows.

- [ ] **Step 5: Report**

Report to Marcus: what works, the numbers seen for Guests on Earth, anything that differed from this plan, and that nothing is committed or deployed. Deploying needs his OK and applies migration `0044_creative_ads` to the live database.
