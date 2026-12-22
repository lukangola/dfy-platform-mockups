# Performance dashboard (Inana section) — mock + live (Shopify, Amazon, Meta, Google Ads)

Branch: `performance-dashboard` (worktree `.claude/worktrees/performance-dashboard`, cut from `origin/main`).
Reference implementation + spec: `~/ClaudeCowork/performance-dashboard/` (`INANA_DASHBOARD_SPEC.md`, `BUILD_PLAN.md`).

## Test it (dev)

```bash
cd "$HOME/Leverage Consulting Dropbox/Projekte/Claude/Claude Code/dfy-platform-mockups/.claude/worktrees/performance-dashboard"
PORT=3001 pnpm dev
```

Then open http://localhost:3000/workspace/performance (sign in with your normal Inana account;
you need the manager or admin role). **Performance** also appears in the left nav, directly
under Dashboard. The amber **MOCK DATA** pill means the numbers are generated, not real.

What to click:
- **Charts** (control bar) or the small expand icon on any KPI card — opens a big line chart of the
  selected date range. Pick the countries, **Country total / By product**, **Compare separately /
  Combine into one line**, the points (**Hour / Day / Week**; weeks are 7 calendar days counted back
  from the end of the range) and the metric; **Also chart** stacks more metrics underneath, **Table**
  shows the same numbers. Margin metrics are greyed out by product (no cost of goods per product).
- **Today / Yesterday / Last 3 days / Last 7 days / Last 30 days / This month / Year to date /
  Custom** — cards, tables and sparklines rescope; a single day (Today, Yesterday, a one-day
  Custom range) is hourly, Last 3 days and longer are daily. "Last N days" are the N full days ending yesterday (today left out, as in Ads Manager).
  **Custom** shows two date fields (start and end day, both included, in the shop's time zone;
  earliest = 1 January of last year, latest = today). Every range is compared with the same
  number of days right before it. The selected days are printed next to the buttons and under
  each card. Switching ranges only re-reads data already loaded in the browser.
- **Country** — Total / the brand's regions / Other (default NL/BE, UK, USA; per brand under
  Data sources → Advanced settings, e.g. `DE: DE; AT: AT` for a DACH shop). Cards and the
  platform table scope to that market; the matching region row is highlighted.
- **Compare** — Previous period shows ▲/▼ deltas on every number (green = good direction,
  red = bad; NCPA/CPA invert; spend is grey = neutral). Off hides them.
- Hover any sparkline for the bucket's time and value. **Refresh** pulls new orders and spend from the connected sources (an incremental sync, same as "Sync now") and reloads when it is done; the button reads "Syncing…" meanwhile. On mock data it just reloads.
- Switch brand in the top-left switcher: every brand gets its own mock series.
- **Offer economics** (switch next to Refresh): customers grouped by the month of their first order and by what that order contained (GGK only, Laundry only, Both, Other). Cards show LTV:CAC after 90/180/365 days, gross profit per customer, payback in days and how much cost of goods is estimated. Payback = the first 30-day step where gross profit per customer reaches CAC ("not within N days" when the data runs out). The 90/180/365-day milestones can only be picked once a cohort is that old. CAC = all ad spend in the country (or the whole shop with Country = Total) during the cohort month ÷ that month's new customers, the same for every group; spend before the first synced order is not counted, so the first month can be partial. Meta returns hourly spend only for the last ~13 months; for older months the CAC uses Meta's daily campaign × country spend (the same totals where both exist). The NCPA per offer from the Daily view is shown as a reference. Under the curve, **LTV:CAC by month since first order** draws one line per cohort month (M0 = first order, Mk = day 30·k, up to M12) with a dot where it reaches 1.0 and a chip per cohort with its break-even month; its own buttons pick the product line, the Country dropdown and the cohort range apply. Cohorts without ad spend or with fewer than 30 customers in the group are listed, not drawn. A **Lines** switch turns it into averages: one line per product line (Country dropdown applies) or one per country (product-line buttons apply), weighted like the cards, so the break-even chip equals the card's payback. Gross profit = net sales after discounts and refunds − cost of goods. Cost is the Shopify "Cost per item" at sync time (no cost history, so re-pulled old orders carry today's cost); lines without one use the product line's `| margin: 75%` (accepts `75`, `75%`, `72,5`; a value between 0 and 1 like `0.75` is rejected with a hint) or, failing that, the "Fallback margin for Other (%)" field. Needs the full order history: Shopify "Read all orders", then Data sources → **Re-pull order history (keeps data)**. It re-reads every Shopify order since 1 Jan last year without deleting anything and refreshes the cached customer order counts (the sync clears `performance_customers` first so new-customer flags are recomputed). Spec: `docs/superpowers/specs/2026-11-26-offer-economics-cohort-ltv-design.md`, plan: `docs/superpowers/plans/2026-11-26-offer-economics-cohort-ltv.md`.

Reconciliation that must always hold (checked in the browser on 2026-11-09, all four ranges):
every KPI card equals the Total row's matching column; region rows sum to the Total row;
platform-table spend equals the Meta / Google / TikTok columns of the Total row.

## Go live tomorrow (what Marcus does, nothing else needed)

1. Open the Performance page → click **Data sources** (or the amber MOCK DATA pill).
2. **Shopify**: shop domain (`brand.myshopify.com`) + the app's **Client ID** and **Client secret**.
   Since 1 Jan 2026 Shopify no longer creates custom apps in the admin and shows no access token
   anywhere; apps are made in the Dev Dashboard (dev.shopify.com) instead: **Create app** → name
   (e.g. Inana.ai), App URL can stay as it is (nothing is hosted; `https://shopify.dev/apps/default-app-home`
   is Shopify's own placeholder), no redirect URL, no "embed", no "legacy install flow" →
   **Scopes**: only `read_orders, read_customers, read_products, read_inventory` (no `write_*`) →
   release the version → **install it on the store** → copy Client ID + Client secret from the
   app's Settings. The server exchanges them for a 24-hour token (client credentials grant) and
   renews it once a day; nothing else to do. Requirement: the app and the store must be in the
   same Shopify organization (create the app from the organization that owns the store; for a
   client's store the client, or someone with the App developer role there, creates it). Legacy
   custom apps created in the admin before 2026 still work: paste their `shpat_` token in the
   legacy field instead. Click **Test connection** — it exchanges the credentials, shows the shop,
   the currency and the scopes really granted, warns about missing read scopes or any write scope,
   and checks the order history: Shopify shows apps created under a *Partner* account only the
   last 60 days of orders (the dashboard backfills from 1 Jan last year). An app created from the
   store's own organization sees everything, so the test line should read "history: full". If it
   says "only the last 60 days", create the app from the store's organization or request
   "Read all orders" in the Partner Dashboard and add `read_all_orders`. No reports scope is
   needed: every number is computed from the raw orders, products and inventory items.

   **App created under a Partner organization (agency account) instead?** The exchange above is
   refused for a client's store ("same organization"). Use the install flow in the Shopify card:
   in the app's Home choose **Custom distribution** for the store (irreversible, fine for an
   agency app; "single store", not the multi-store Plus link), add the redirect URL
   `http://localhost:3000/api/performance/shopify/callback` to the app's released version config
   (the panel shows the exact one for the origin you use), save shop domain + Client ID + secret in
   Inana. The **first** install must go through Shopify's signed link: copy the install link from
   the Distribution page, open it logged in to the store, click Install (Shopify then lands on the
   app URL, which can be ignored). Inana's **Install on store** button sends a plain authorize URL,
   which Shopify rejects for a custom-distribution app that is not installed yet ("The installation
   link for this app is invalid"). Once the app is installed, click **Install on store**: Shopify
   sends the code straight back and Inana stores the token encrypted (newer apps: 1-hour token +
   90-day refresh token, renewed automatically ~10 minutes before expiry). Such apps only see the last
   60 days of orders until "Read all orders" is approved for them — Test connection says so.
   Pasting different app credentials later (e.g. the client's own app) drops the installed token;
   run a full sync afterwards to backfill the history. Set `PUBLIC_APP_URL` in `.env.local` if the
   app is reached under another origin than the browser reports.
2b. **Amazon** (clients that also sell on Amazon; skip otherwise): a private, self-authorised
   Selling Partner API app in the seller's own Seller Central. Seller Central → Apps & Services →
   **Develop Apps** (the account needs the Developer profile once; Amazon approves a private
   "seller" developer profile without a review) → **Add new app client**: name (e.g. Inana), API
   type **SP API**, OAuth login/redirect URIs empty (nothing is hosted), **Roles**: tick only
   **Inventory and Order Tracking** — that role carries the Orders API, and the dashboard calls
   nothing else (getOrders + getOrderItems + the seller's marketplace list). Optionally also tick
   **Direct-to-Consumer Shipping (Restricted)**: it lets the dashboard read the anonymised buyer
   email and the shipping country, which is what new/returning customers and the region per order
   are computed from; without it every Amazon order counts as new-customer and the region is the
   marketplace's country (amazon.de → DE). Still read-only either way. Save → **View** → copy
   **LWA client id** and **client secret** → back in the app list click **Authorize** → the
   **refresh token** is shown once; copy it. In the Amazon card paste the three values, choose the
   **region endpoint** (EU for amazon.de/.nl/.co.uk/…, NA for .com/.ca/.mx, FE for .jp/.au/.sg) and
   leave **Marketplace ids** empty to pull every marketplace the seller sells in (or list ids such
   as `A1PA6795UKMFR9` for .de, `A1805IZSGTT6HS` for .nl, `A1F83G8C2ARO7P` for .co.uk). Click
   **Test connection**: it exchanges the refresh token, lists the seller's marketplaces with
   country and currency, shows how many orders the first page since the backfill start holds and
   the oldest of them, and says whether buyer info is readable. If the Authorize step fails with
   "developer profile", finish the profile under Develop Apps first; if the refresh token is
   rejected later, re-authorise the app and paste the new token (saving the credentials again drops
   nothing else; run a full re-sync only if you change marketplaces).
3. **Meta**: a System-user access token with only `ads_read` (Business settings → Users → System
   users → Generate token, tick `ads_read`, assign the ad accounts, no expiry), and the ad accounts
   with their region: `act_123:NLBE, act_456:UK`. Click **Test connection** (account name, time
   zone, currency). Spend is split by country: Meta refuses hourly + country in one request, so
   the sync also pulls the daily spend per country and pro-rates every hour by that day's
   country shares; each slice is stored with its country and mapped to the regions exactly like
   orders. The account's region is only the fallback for days without country rows. One ad
   account serving several markets is therefore fine.
4. **Google Ads**: no developer token any more (Google retired them on 9 Sep 2026; access is granted
   to the Google Cloud project). In a Cloud project: enable the **Google Ads API**, apply for
   **Explorer access** on the Google Ads API Overview page (needed for production accounts), set up
   the consent screen (Google Auth Platform, add your Google login as test user) and create an OAuth
   client of type **Web application** with the redirect URI
   `http://localhost:3000/api/performance/google/callback` (the app's origin + that path; the card
   prints it). In the Google Ads card paste OAuth client id + secret, optional MCC id (needed when
   your login reaches the account through a manager account), and customer ids with region:
   `1234567890:NLBE`. Then click **Connect Google**: Google asks you to pick the login that can see
   the Ads account and to allow access, and sends you back with the refresh token already stored
   (encrypted, never shown). Click **Test connection**. While the consent screen is in "Testing" the
   refresh token expires after 7 days: click **Reconnect Google** to renew it ("In production" needs
   a homepage and a privacy-policy URL on the Branding page). Fallback without the button: generate
   the refresh token in the OAuth Playground with your own client (redirect URI
   `https://developers.google.com/oauthplayground`, scope `https://www.googleapis.com/auth/adwords`)
   and paste it into the Refresh token field.
   Spend is split by country like Meta's: Google refuses the hour segment on its location reports,
   so a daily `user_location_view` query (the user's physical country, all campaign types incl.
   Performance Max, adds up to the account total) gives each day's country shares, every hour is
   pro-rated by them and mapped to the regions like orders. The account's region is only the
   fallback for days without country rows. One Google Ads account serving several markets is
   therefore fine. Accounts synced before this split are re-pulled once in full.
5. Set **Data source = Live** and click **Save & sync now**. The dashboard then formats money in the
   shop's currency and starts "Today" at the shop's midnight (both from Shopify's `shop.json`, shown in
   the Shopify card and the footer) — so Today matches the Shopify admin and Ads Manager, not the
   browser's clock. (Nothing to type for margin — it
   comes from Shopify's "Cost per item"; the new-customer rule and the regions live under Advanced
   settings. Regions: `label: countries; …` with 2-letter codes of the order's shipping country, up
   to 8, everything else = Other; the ad-account mapping uses the label without punctuation as key,
   e.g. `NL/BE` → `NLBE`. Saving re-assigns the synced orders.) The first Shopify backfill (since 1 Jan last year) runs in the background;
   the header shows per-source freshness ("Shopify synced 2m ago · Meta … · Google …"). After that
   the server re-syncs every 10 minutes (configurable) while the source is Live.
6. Reconcile: Yesterday's revenue vs. Shopify admin (+ Seller Central → Business reports for
   Amazon); Yesterday's spend vs. Ads Manager (±1%); Gross margin % vs. Shopify's Profit report.
   If the header shows an amber "no cost of goods for N% of revenue" line, add costs to those
   products in Shopify (Products → variant → Cost per item) and, for Amazon, make sure the Amazon
   SKU equals the Shopify variant SKU (the server log lists the unmatched SKUs after each sync).

### Why tokens, not an OAuth login

- **Shopify**: a Dev Dashboard app installed on your own store, with the server exchanging its
  Client ID + secret for short-lived tokens, is Shopify's own flow for a single-store integration
  (the admin "custom app" with a copyable token was retired on 1 Jan 2026). For an app that lives
  in a Partner organization and is installed on a client's store, Shopify requires its install
  flow (authorization code grant) instead; the card offers that too, and the resulting token is
  stored encrypted with its refresh token. The app is scoped read-only on Shopify's side, so even
  a leaked secret could not change anything, and the 24-hour tokens from the exchange never leave
  the server (in-memory cache, never stored).
- **Amazon**: a self-authorised SP-API app is Amazon's own flow for a seller integrating their
  own account; the refresh token it issues is long-lived and the server swaps it for 1-hour access
  tokens that stay in memory. The app's roles are set in Seller Central, so the token can only read
  what the Orders role allows. No AWS keys or request signing are needed any more.
- **Meta**: a System-user token is long-lived and belongs to the business, not to a person's
  login, and carries only `ads_read`. An OAuth "Log in with Facebook" would give a 60-day token tied
  to one person and require a Meta app review for `ads_read`.
- **Google Ads**: there is no token alternative — Google requires OAuth. **Connect Google** runs the
  consent on Google's own page (one-time `state`, 10 minutes, `server/lib/performance/googleOAuth.ts`)
  and stores the refresh token server-side; after that the server refreshes access tokens itself.
- Secrets are stored AES-256-GCM encrypted (`CONNECTIONS_KEY`), never returned by any API
  (`GET /config` only says "set"), never put in URLs (Meta uses the Authorization header), and
  never logged. Nothing in the dashboard code calls a write endpoint on any platform.

Credentials are AES-256-GCM encrypted with `CONNECTIONS_KEY` from `.env.local` and are never sent
back to the browser. Sources that aren't connected simply contribute zero (TikTok stays 0 until
Phase 4). No webhook/public URL is needed — polling by `updated_at` catches new orders, edits and
cancellations.

### How live data flows

```
Shopify Admin REST (orders, 250/page, created_at_min → updated_at_min cursor) ─┐
Amazon SP-API Orders (100/page, CreatedAfter → LastUpdatedAfter cursor)      ─┼─► performance_orders (channel) / performance_spend_hours
Meta Marketing API (hourly insights × daily country shares, account tz → UTC) ─┤          │
Google Ads API (GAQL customer report, segments.date + hour, account tz → UTC) ─┘          │
                                       sync.ts (10-min loop + "Sync now") ──────────────► performance_sync_state (freshness)
                                                                                           │
LiveSource.fetchHours(from, to) ── SQL group by hour/region/platform ──► hourly buckets ──► same engine + UI as the mock
```

New-customer rule (recomputed after every Shopify sync, selectable in the panel):
`first_ever` = the customer's earliest order in our data AND the customer record was created inside the
backfill window (older customers count as returning); `window_days` = no earlier order by the same
customer within N days. Guests are keyed by email; orders without customer or email count as new.
Cancelled/voided and test orders are stored but excluded. Refunds are stored per order (`refunded_net`) and netted in Offer economics; the Daily view does not net them yet (Phase 5).

Amazon data notes (`channel = amazon` rows in `performance_orders`, same hourly buckets, no engine change):
- **Order key** = the Amazon order id (`302-1234567-1234567`), stored in the `shopify_order_id`
  column (the column predates Amazon; the unique key is brand + channel + id). **Order time** =
  `PurchaseDate`. **Revenue** = `OrderTotal` in the marketplace currency (no conversion yet, like
  Shopify); the subtotal is Σ item price − promotion discount when every item carries a price.
- **Excluded**: `Pending` / `PendingAvailability` orders are not stored at all (they have no total
  yet and come back as `Unshipped` on the next incremental run). `Canceled` and `Unfulfillable`
  orders are stored with `cancelled = true`, so a cancellation after the fact neutralises the row.
- **Region**: the order's `ShippingAddress.CountryCode` when Amazon returns it (it does for shipped
  orders; with the restricted role for all), otherwise the marketplace's country (amazon.de → DE,
  from the seller's marketplace list, else a built-in table). The sync log line says how many orders
  used which (`country from shipping N / marketplace M`).
- **New customer**: `customer_key = "amz:" + BuyerInfo.BuyerEmail` — Amazon's anonymised
  `…@marketplace.amazon.de` address, opaque but stable per buyer. The existing first-ever-order rule
  then applies. Keys never collide with Shopify's (`id:` / `email:`), so **NC/RC is per channel**: a
  buyer who ordered on Shopify and then on Amazon is "new" on both. Reading the buyer email needs a
  Restricted Data Token, i.e. the "Direct-to-Consumer Shipping (Restricted)" role; without it the key
  is null and the order counts as new-customer (same as a Shopify guest without email).
- **Cost of goods**: Amazon `SellerSKU` matched (trimmed, case-insensitive) against the Shopify
  variant SKUs now cached in `performance_variant_costs.sku`; cogs = Σ quantity × Shopify unit cost.
  Any unmatched SKU leaves `cogs_complete = false`, so the margin-coverage warning in the header
  fires and the log lists the SKUs. Variants cached before the `sku` column existed are refreshed the
  next time a Shopify order with that variant syncs (or on Full re-sync).
- **Rate limits**: getOrders allows 0.0167 requests/s (burst 20) and getOrderItems 0.5/s, so a
  first backfill of a few thousand orders takes hours; it runs last in the per-brand pass, upserts
  page by page, and backs off on 429 using `x-amzn-RateLimit-Limit`. Incremental runs are small.

API versions (env overrides): `SHOPIFY_API_VERSION` (2025-01), `META_GRAPH_VERSION` (v23.0),
`GOOGLE_ADS_API_VERSION` (v26); Amazon uses Orders API v0, Sellers v1, Tokens 2021-03-01. If a
platform retires a version the Test button shows the error.

## Where things live

| Piece | File |
|---|---|
| Metric engine (agg, metrics, range, series, platformStats, formatters) | `shared/performance/engine.ts` |
| Per-client config (defaults + per-brand overrides, env defaults) | `server/lib/performance/config.ts` |
| Data-source seam `fetchHours(from, to)` + source selection | `server/lib/performance/source.ts` |
| MockSource (seeded generator, cached per hour) | `server/lib/performance/mockSource.ts` |
| API: `GET /api/performance/config`, `GET /api/performance/hours`, `GET /api/performance/cohorts?brandId=&region=all\|<region key>\|OTH` (offer economics; cached per brand and country: a config save or history re-pull drops the cache, a routine sync only marks it stale so the next request gets the cached report at once while a fresh one computes, cold ≈ 3–5 s) | `server/routes/performance.ts` |
| Offer economics (cohort LTV vs CAC) | `server/lib/performance/cohorts.ts`, `shared/performance/cohorts.ts`, `client/src/components/OfferEconomicsView.tsx` |
| Page | `client/src/pages/workspace/PerformancePage.tsx` |
| Feature flag | `client/src/lib/featureFlags.ts` (`PERFORMANCE_ENABLED`) |
| Connect-data-sources panel | `client/src/components/PerformanceSourcesPanel.tsx` |
| LiveSource (SQL → hourly buckets) | `server/lib/performance/liveSource.ts` |
| Shopify orders sync + NC/RC recompute | `server/lib/performance/shopify.ts` |
| Amazon orders sync (SP-API Orders, SKU → Shopify cost) | `server/lib/performance/amazon.ts` |
| Meta hourly spend sync + campaign days | `server/lib/performance/meta.ts` |
| Product-line spend split (campaign days → hourly slices) | `server/lib/performance/productSplit.ts` |
| Google Ads hourly spend sync | `server/lib/performance/googleAds.ts` |
| Sync loop, "Sync now", freshness | `server/lib/performance/sync.ts` |
| Credential encryption | `server/lib/performance/secrets.ts` |
| Tables (migrations `drizzle/0031_performance_dashboard.sql` … `0039_product_lines.sql`) | `performance_client_configs`, `performance_orders` (`channel`), `performance_order_lines`, `performance_customers`, `performance_variant_costs` (`sku`), `performance_spend_hours`, `performance_spend_campaign_days`, `performance_sync_state` |

Hourly-bucket contract (every source must produce it):
`{ t, c: { REGION: [ncOrders, ncRev, rcOrders, rcRev, cogs] }, s: { PLATFORM: [spendPerRegion] } }` — the
dataset carries the brand's `regions` (named ones, then Other); spend arrays are indexed like it.
With product lines configured each bucket also carries `pc: { PRODUCT: { REGION: [ncOrders, ncRev, rcOrders, rcRev] } }`
and `ps: { PRODUCT: [spendPerRegion] }` (`Dataset.products`, "Other / unassigned" last).

### What each sync pulls (so nothing is re-downloaded needlessly)

| Source | First run | Every 10 min after |
| --- | --- | --- |
| Shopify orders | all orders since 1 Jan last year, 250/page | only orders whose `updated_at` moved past the cursor (new, edited, cancelled, refunded) |
| Shopify refunds / unit_cost | stored per order and line item with the order (no extra request); unit cost is the cost cached at sync time | with every order upsert; "Re-pull order history (keeps data)" re-reads them for all orders since 1 Jan last year |
| Shopify unit costs | one GraphQL request per 100 distinct variants seen in orders | only variants not cached yet, or cached > 30 days ago (or without SKU) and seen again |
| Amazon orders | all orders created since 1 Jan last year, 100/page + one items call per live order | only orders whose `LastUpdateDate` moved past the cursor |
| Meta spend | hourly rows since 1 Jan last year, 60-day chunks | last 3 days per account (late attribution settles) |
| Meta campaign days | daily spend per campaign × country, same chunks (product-line split) | same 3 days; an account without campaign days yet gets one full re-pull |
| Shopify line items | stored with every order (no extra request) | with every order upsert; a brand whose orders predate product lines re-pulls its window once |
| Google spend | hourly rows since 1 Jan last year, 90-day chunks | last 3 days per account |

**Refresh** on the dashboard runs an incremental sync (the same as "Sync now") and reloads;
the range/country/compare controls only re-read the local database and never call Shopify or
the ad platforms. "Full re-sync" is the only button that redoes the backfill.

**A sync cannot hang forever.** A regular run takes about 10 seconds (Shopify, Meta and Google
a few seconds each; the server log prints the time per source). If a connection dies mid-run
(laptop sleep, network change), the source is cut off after 10 minutes (Amazon 30, a first pull
or full re-sync 3 hours), shows "error" with "did not finish within … min", and the next run
retries it. The database pool uses TCP keep-alive so a dead connection fails within seconds
instead of waiting. Before this, one lost connection left the brand on "Syncing…" until the
server was restarted.

## Access and env

- Per-brand unlock: the **Performance** menu item shows on every brand for managers and admins.
  A brand stays locked (lock icon in the menu, lock screen on the page, `/api/performance/*`
  answers 403 `{ locked: true }`, background sync skips it) until an admin turns on its
  **Perf.** switch in **Settings → Clients** (`brands.performance_enabled`, migration 0042,
  `PATCH /api/brands/:id/performance`). This replaced the old `FEATURE_PERFORMANCE` /
  `VITE_FEATURE_PERFORMANCE` env flags.
- `PERFORMANCE_DATA_SOURCE=mock|live` — default for brands without a saved config (the panel's
  Data source setting wins per brand).
- `CONNECTIONS_KEY` — 32-byte hex, encrypts stored credentials (already in Marcus's `.env.local`).

## Metric definitions

- Cost of goods (COGS) = Σ quantity × Shopify "Cost per item" over the order's line items (Amazon
  items by SKU match); gross margin % = (revenue − COGS) ÷ revenue. Mock data uses a calibrated ~52% margin.
- CM = revenue − COGS − ad spend
- NC CM = margin × NC revenue − ad spend (all ad spend counts as acquisition); RC CM = margin × RC revenue
- NC revenue = total price of new-customer orders (the "New customer revenue" card); NCPA = ad spend ÷ NC orders; NC ROAS = NC revenue ÷ ad spend
- New customer = first-ever order of that customer (Shopify's and Triple Whale's definition). For
  customers whose Shopify record predates the oldest synced order (with a Partner-organization app
  that is the 60-day floor, with full history the backfill start) the sync fetches the customer's
  lifetime order count (`Customer.numberOfOrders`, scope read_customers) once and stores how many of
  those orders we cannot see (`performance_customers.hidden_orders`); the order is new only when
  none is hidden. Customers without a count (deleted, or the lookup failed) count as returning.
- Platform ROAS/CPA use fixed mock attribution factors (Meta 2.05, Google 6.2, TikTok 2.4)

### By product line (front-end offers)

The table under "By region" repeats the weekly tracker's product rows per region: Ad spend, NC
revenue, NC orders, NC ROAS, NCPA, NC AOV (+ all-customer revenue), with the region's totals as the
group header. Product lines are per brand (Connect data sources → Advanced settings → Product
lines), one per row:

```
GGK & single bundle products = products: -laundry, -durga, -protection | campaigns: ggk
Laundry = products: laundry, durga | campaigns: laundry
```

- **Sales**: every Shopify line item is stored (`performance_order_lines`) and assigned to the first
  product line whose product keywords match its title — case-insensitive substring; `-kw` means the
  title must not contain kw, no plain keyword means any title. This mirrors the Shopify report
  filters the tracker was filled from ("does not contain Laundry, Durga, Protection" → GGK,
  "contains Laundry / Durga" → Laundry). An order counts in **every** product line it has an item in
  (like a line-item report, so product order counts exceed the region's order count — the tracker's
  rows behave the same way), while the order's revenue (the configured revenue field) is split
  across its product lines in proportion to the net line value, so product revenue adds up to the
  region's revenue. Items no product line claims (Shipping Protection) and orders without stored
  items (Amazon) sit in "Other / unassigned".
- **Spend**: Meta is also pulled at campaign level per day and country
  (`performance_spend_campaign_days`); a campaign maps to a product line by the campaign keywords
  (GoE: `LVRG_CBO_GGK_CA`, `LVRG_CBO_LAUNDRY_US`, …). Each hourly spend slice is split in the
  proportions of that day's **attributed** spend for the same account and country — so spend no
  rule claims (promo campaigns, retargeting) is distributed pro-rata over the product lines, the
  same rule as the tracker's promo column. Fallbacks: the day's shares across all countries of the
  account, then any campaign day of the same region (how Google spend without campaign data is
  split), else "Other / unassigned". NC ROAS and NCPA per product therefore include the
  distributed share.
- Changing product lines re-assigns the stored line items and campaign days in SQL; nothing is
  re-downloaded except the one-time re-pull when a brand had no line items yet.
- Difference to the tracker: the tracker's product revenue is Shopify "gross sales" (before
  discounts, tax and shipping); Inana uses the same revenue definition as the rest of the dashboard
  (order total by default), so absolute revenue differs slightly while ROAS/NCPA stay comparable in
  shape.

## Creatives page

Menu: **Creatives**, below Retention. Same access as Performance: managers and admins, on brands unlocked in Settings → Clients.

**What it shows.** Meta's own ad-level numbers for the active brand:

- **Overview**: spend, Meta ROAS, CPA, number of creatives, launches in the range, share of spend in the five biggest creatives, share of spend analysed and checked, share of spend on ads without URL tags.
- **Top creatives**: one row per video or image with every ad that shows it. Hook rate is 3-second views ÷ impressions, hold rate is ThruPlays ÷ 3-second views.
- **Recent tests**: creatives whose first spend falls in the last 7, 14 or 30 days, grouped by ad set, with a status and the ascension ladder (how many passed 500, 1,000, 5,000 and 10,000 in spend since launch).
- **Landing pages**: the page each ad links to, with spend, ROAS and purchases per landing page view.

**Read this before comparing numbers.** Purchases and ROAS on this page are Meta-attributed and include returning customers. They are not the new-customer numbers on the Performance page.

**Filters.** Country, product line, campaign, "Evergreen only / Promo only" (an ad counts as promo when its campaign, ad set or ad name contains promo, holiday, BFCM, Black Friday, cyber or sale), active ads only, minimum spend.

**Where the data comes from.** Every Meta sync also pulls ad-level rows per day and country and each ad's names, media file, link and thumbnail (tables `performance_ads` and `performance_ad_days`). The first run loads 180 days over a few syncs; the page says so while history is still loading. Nothing is written to Meta.

**Meta's call budget.** Meta gives every ad account a call budget per app, shared by every copy of Inana (live and any dev machine) and by the spend sync. The ad-level pass reads Meta's usage headers and only runs while the account is below 40%, one 7-day window per run, and once caught up at most hourly. On 10 Dec 2026 an earlier, unthrottled backfill from a dev machine used up Guests on Earth's budget and the live spend sync failed with "too many calls" for about 40 minutes. A dev machine whose database holds live brands should set `PERFORMANCE_SYNC_LOOP=off` (Refresh still works).

**Ad records.** Claude watches each ad and fills one record: who it speaks to, how it is made, what it says, how it is crafted. Fields and values are those of the `ad-teardown` skill (tag schema 1.0) and live in `shared/performance/adRecord.ts`; the instructions are in `server/lib/performance/adRecorder.ts`. When the skill changes, both have to be changed by hand.

1. **Analyse ads** (`record`): ads with lifetime spend of at least 1,000 (shop currency), biggest first, 4 at a time. Claude Opus 5.5 gets up to 24 frames (every second for the first 4 seconds, then every 2 seconds or wider), the speech with timings (fal Whisper), the ad copy and the text of the landing page. About $0.10 per ad. The page offers 5 ads first, so the cost is known before the rest.
   - *Video file:* Meta refuses a video by its Facebook ID (#10) and by the post ID (#100), but the creative's `effective_instagram_media_id` returns `media_url` with `ads_read` (185 of 186 GoE videos, 19 Dec 2026). Links are read fresh; video and frames are deleted afterwards.
   - *No Instagram version:* the record is made from copy and one frame and marked "read without video".
   - *Same video uploaded twice:* recognised by its frames; the copy reuses the record.
   - Images go to Claude inline, because Anthropic may not fetch Meta's CDN links (robots.txt).
   - An ad that fails twice is skipped by the automatic run. Five failures in a row stop a run.
2. **Confirm the lists** (`propose`): from at least 20 records Claude proposes angles with sub-angles, customer profiles, desires, mechanisms and creators. A person edits and confirms them. Each product line (front-end offer) has its own angle list: every angle and sub-angle carries the product lines it is for, none = all of them. The product code for ad names (LAUNDRY → LDR) is set there too. A later proposal waits next to the confirmed lists until someone merges it.
3. **Put ads onto the lists** (`map`): reads only the records. Claude first decides which product line the ad sells, from its content with the campaign as a hint, and then uses only that product's angles. Ads in campaigns without a product (promo, retargeting) take this product in the filter, tables and names. Runs by itself after the lists are saved.

After the lists are confirmed, every Meta sync analyses up to 25 new ads by itself. Confirming is therefore also the go-ahead for that brand's running cost.

Where a value comes from, highest first: set by a person → an ad name that follows the convention → creator names and "Copy" / "V2" in old names → Claude. Claude's values count at once; the tables show the share nobody checked. *Review* lists the biggest unchecked ads first and can accept all ads of the selection at once. An accepted ad keeps its values when the lists change later, as long as they are still in the lists.

**ROAS vs. campaign** (`rates.vsCampaign`): the purchase value an ad brought in, divided by what the same spend would have brought at the average ROAS of its campaigns. 1.00 is average. Campaigns are taken whole; only country and date range change them. An ad that carries most of its campaign is compared mainly with itself.

**Outcome labels**, judged in the campaign where the creative spent the most. With 15%+ of the campaign's spend, frequency decides: breakthrough (7-day frequency up to 1.3), warm spender (above), spend winner (not known). Under 15%, Meta ROAS decides: KPI winner (at or above the campaign's), loser (below). Too early = live under 7 days, under 1,000 of spend, or a campaign without purchases. An arrow means the campaign's budget rose by 10% or more in a week the ad held a winner's share. Both limits are edited above *Top creatives* and saved with the lists.

**Frequency** (`performance_ad_reach`) = impressions ÷ people reached in 7 days. Each ad pass reads the window ending yesterday once, plus one missing Sunday window of the last 180 days (`syncReach`). The page uses the last window in the range in which the ad spent at least half of its usual week (`pickReach`). For several ads together, people who saw two of them count twice.

*Breakdown* works with any field, sorts by any column, and opens to a second field and to the ads. *Matrix* crosses two fields. *Awareness* shows the 12 levels. *Opportunities* (`shared/performance/coverage.ts`) lists what to scale and which gaps to test, per product line, from fixed rules; "never run" looks at the whole stored history. *Names* previews the new ad names; Inana does not rename ads yet.

Tables: `performance_creative_tags` (ID, transcript, copy, record, mapping, a person's values, checked by) and `performance_client_configs.creative_taxonomy` (the lists). Migrations `0044` to `0050`. ffmpeg comes from the npm package `@ffmpeg-installer/ffmpeg`; `FFMPEG_PATH` overrides it.

**Not there yet.** New-customer ROAS and % new visitors per creative need Triple Whale (step 3). The ladder levels (500 / 1,000 / 5,000 / 10,000) are not a setting yet.

Specs: `docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md` and, newer, `2026-12-19-ad-record-teardown-iterations-design.md`.

## Still open (not blocking the live dashboard)

1. Prospecting vs. remarketing split of spend is not modelled (all spend = acquisition spend, so
   RC CM carries no spend). A real split needs the campaign naming convention → per-campaign
   insights (Phase 4).
2. Platform ROAS/CPA in the by-platform table still use mock attribution factors; platform-reported
   conversions come with the campaign-level pull (Phase 4).
3. TikTok and Windsor.ai fallback (Phase 4). Refund netting in the Daily view, currency conversion across sources (the dashboard shows every figure in
   the Shopify shop's currency — CAD for Guests on Earth, EUR for wellbe — and cuts "Today" at the
   shop's midnight, both read from `shop.json` on every sync; Amazon totals and ad spend are stored
   in their own currency as-is and are not converted, so a USD ad account on a CAD shop would mix), auth hardening for
   production (Phase 5). Amazon: the Reports API (`GET_FLAT_FILE_ALL_ORDERS_DATA_BY_LAST_UPDATE_GENERAL`)
   would make the first backfill minutes instead of hours; Amazon ad spend (Advertising API) is a
   separate platform and not pulled.
4. Merge note: `drizzle/0031_performance_dashboard.sql` was generated from `main` (regenerated on
   2026-11-10 to include unit costs; the dev DB was reset to it). The unmerged `ai-employees`
   branch has its own 0031 (already applied to the shared dev DB) — renumber on merge.

## Deliberate Phase A choices

- Client config + credentials live in `performance_client_configs` (one row per brand), written
  from the panel; brands without a row run on defaults (mock).
- Styling follows the live Studio Control Room look (dark cards, cyan accent, mono labels), not
  the pale-lavender description in the spec, because that is what the running app uses.
- Hand-rolled SVG sparklines (no chart lib), identical to the reference.
