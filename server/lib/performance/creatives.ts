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
import { DEFAULT_LADDER, DEFAULT_WINNER_SHARE, budgetRises, dayDiff, pickReach, type CreativeAd, type CreativeRow, type CreativesResponse, type MediaType } from "../../../shared/performance/creatives.js";
import { productLineForCampaign, type PerformanceClientConfig } from "./config.js";
import { actId } from "./meta.js";
import { getTaxonomyState, tagsForBrowser } from "./creativeEnrich.js";
import { regionFor } from "./shopify.js";
import { addDays, ymd } from "./time.js";

const shift = (day: string, n: number): string => ymd(addDays(new Date(`${day}T00:00:00Z`), n));

type AggRow = {
  ad_id: string; account_id: string; country: string;
  spend: number; impressions: number; outbound_clicks: number; lpv: number; atc: number; purchases: number; value: number; v3s: number; thruplays: number;
  s7: number; v7: number; sp7: number; vp7: number; life_spend: number; first_day: string | null;
};

/**
 * `from` and `to` are YYYY-MM-DD, both inclusive, in the ad account's days. Ads without spend in the
 * range are included on purpose: they carry their creative's first day and lifetime spend (a creative
 * relaunched in a new ad is not a new launch). buildCreatives drops creatives without spend in range.
 */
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

  const taxonomy = await getTaxonomyState(config.brandId);
  // weeks count back from `to`; one more than the range holds, to compare the first with the week before
  const weeks = Math.max(1, Math.floor((dayDiff(from, to) + 1) / 7));
  const weekly = (await db.execute<{ campaign_id: string; creative_key: string; week: number; spend: number }>(sql`
    SELECT a.campaign_id, a.creative_key, ((${to}::date - d.day::date) / 7)::int AS week, SUM(d.spend)::float8 AS spend
    FROM performance_ad_days d JOIN performance_ads a ON a.brand_id = d.brand_id AND a.platform = d.platform AND a.ad_id = d.ad_id
    WHERE d.brand_id = ${config.brandId} AND d.platform = 'META' AND d.day <= ${to} AND d.day > ${shift(to, -7 * (weeks + 1))}
    GROUP BY 1, 2, 3
  `)).rows.map((r) => ({ campaignId: r.campaign_id, creativeKey: r.creative_key, week: Number(r.week), spend: Number(r.spend) || 0 }));

  // 7-day windows that end inside the range (or at most a week before a very short one)
  const days = dayDiff(from, to) + 1, weekBack = shift(to, -7);
  const reach = (await db.execute<{ campaign_id: string; creative_key: string; day: string; spend: number; impressions: number; reach: number }>(sql`
    SELECT a.campaign_id, a.creative_key, r.day, SUM(r.spend)::float8 AS spend, SUM(r.impressions)::float8 AS impressions, SUM(r.reach)::float8 AS reach
    FROM performance_ad_reach r JOIN performance_ads a ON a.brand_id = r.brand_id AND a.platform = r.platform AND a.ad_id = r.ad_id
    WHERE r.brand_id = ${config.brandId} AND r.platform = 'META' AND r.day <= ${to} AND r.day >= ${from < weekBack ? from : weekBack}
    GROUP BY 1, 2, 3
  `)).rows.map((r) => ({ campaignId: r.campaign_id, creativeKey: r.creative_key, day: r.day, spend: Number(r.spend) || 0, impressions: Number(r.impressions) || 0, reach: Number(r.reach) || 0 }));
  const adOf = new Map(ads.map((a) => [a.adId, a])), spent = new Map<string, number>();
  for (const r of rows) { const a = adOf.get(r.adId); if (a) { const k = `${a.campaignId}|${a.creativeKey}`; spent.set(k, (spent.get(k) ?? 0) + r.spend); } }

  return {
    currency: config.shopCurrency ?? "EUR", timezone: config.shopTimezone, from, to,
    regions: [...config.regions.map(({ key, label, flag }) => ({ key, label, flag })), OTHER_REGION],
    products: config.productLines.map(({ key, label }) => ({ key, label })),
    ladder: DEFAULT_LADDER,
    coverage: cov?.first && cov.last ? { from: cov.first, to: cov.last } : null,
    ads, rows,
    tags: await tagsForBrowser(config.brandId),
    budgetRose: budgetRises(weekly, taxonomy.taxonomy.winnerShare ?? DEFAULT_WINNER_SHARE, weeks),
    reach: pickReach(reach, spent, days),
    taxonomy,
  };
}
