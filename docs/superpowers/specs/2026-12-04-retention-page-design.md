# Retention page: repeat purchases and subscriptions

Date: 2026-12-04 · Branch: `performance-dashboard` · Status: approved by Marcus on 2026-12-04 ("Now build it") after two review rounds. Round 1: one long page, product line breakdown. Round 2: the repeat rhythm is the median days to the 2nd order, the 2nd → 3rd order gap is shown too, and every repeat counts whatever the product line.

Source for the metrics: "The $1B Ecommerce Subscription Playbook", Brandon van Mierlo with Thomas Lalas (author of *Retention Economics*), https://youtu.be/e5QO8te6ItY. I read the full transcript (79 minutes).

This is piece B ("Repeat and subscriptions") from the offer economics spec (`docs/superpowers/specs/2026-11-26-offer-economics-cohort-ltv-design.md`).

## Goal

One place that answers three questions per brand, country and front-end offer:

1. Do customers come back on their own, and after how many days?
2. How many new customers start a subscription, and how long do subscribers stay?
3. Does the money per customer keep growing, or is it all made in the first weeks?

## Part 1: menu change

| Today | After |
|---|---|
| **Performance** with a switch "Daily \| Offer economics" | **Performance** shows the daily dashboard only. The switch is removed |
| | **Retention**, a new menu point directly below Performance |
| Offer economics is the second half of the switch | Offer economics is the last part of the Retention page, unchanged |

- The Retention page is **one long page**, no tabs: the new sections A–G first, then **Offer economics** as it is today. A row of jump links at the top (Overview · Product lines · Subscribers · One-time buyers · Value · Recurring base · Cohorts · Offer economics) scrolls to each part.
- Same access as Performance: managers and admins, and only for brands unlocked in Settings → Clients. One switch unlocks both pages. A locked brand shows the same lock screen.
- Data sources and Refresh stay on Performance. Retention reads the same synced data.

## Part 2: what the video says to measure

Lalas's main argument: a brand is worth scaling (and selling) when customers keep buying, and most brands only look at the first order. These are the numbers he names, with his rules of thumb.

| # | What he says to look at | His rule of thumb | Can we show it now? |
|---|---|---|---|
| 1 | **Natural repeat rate** of one-time buyers: do people come back without a subscription? He reads it off Shopify's cohort view: the share of a month's buyers who order again in each later month | Under 5% per month: not a subscription product. 5% is the minimum, 10% is good, 15% is excellent | Yes, from Shopify orders |
| 2 | **Days between order 1 and order 2** for one-time buyers, then between order 2 and 3 ("initially every 40 days, then every 60"). This is the customer's natural rhythm, and the subscription should ship at that rhythm | No fixed number. A subscription that ships faster than the natural rhythm causes cancellations | Yes |
| 3 | **Subscription take rate**: share of new customers who start on a subscription | Higher is better. He would sell subscription only | Yes (see "What I found") |
| 4 | **Early subscriber retention**: how many subscribers stay past the first renewals | 60–65% with a good product alone. 75–80% and up with onboarding. | Yes, counted from renewal orders |
| 5 | **Where subscribers leave**: the biggest drop comes right after a renewal charge, then after the billing reminder, then before the first delivery | The renewal drop is the largest | The drop per renewal: yes. Reminder and pre-delivery cancellations: only with Skio data (step 3) |
| 6 | **12-month retention** | Under 10%: the brand lives on new customers. 20–25%: it compounds | Yes |
| 7 | **Shape of the LTV curve**: front-loaded (all profit in the first 2–3 months, then flat) or still growing | Still growing is what makes a brand sellable | Yes, from the existing cohort engine |
| 8 | **Payback period** | 1 to 3 months | Already in Offer economics. Added here split by subscribers and one-time buyers |
| 9 | **Recurring base**: what existing customers bring in each month without ads | No number. "Could you stop ads and still make profit?" | Yes |
| 10 | **Cancellation reasons, pauses and skips** (he counts a pause or skip as a soft cancellation) | | Only with Skio data (step 3) |

Left out on purpose, because they are tactics or need tools Inana is not connected to: the day-14 "early benefits" survey, annual plan upgrades, acquisition cost by subscription interval, cross-sells to family members.

His rules of thumb come from consumables used daily (coffee, supplements). Guests on Earth ships refills every 2, 4 or 6 months, so the page shows his numbers as thin reference lines labelled "rule of thumb", not as targets.

## What I found in the data (read-only check, 4 Dec 2026)

**Guests on Earth** runs Skio. Shopify already marks every subscription order, so no new permission is needed:
- Each subscription order carries a tag: "Subscription First Order" or "Subscription Recurring Order".
- The line item carries the plan: "Every 2 Months", "Every 4 Months" or "Every 6 Months".
- Renewals come in through Skio as their own order source.

In the last 1,000 orders (30 Nov – 4 Dec, Cyber week, so not a normal week):
- 312 were subscription orders: 219 new subscriptions and 93 renewals.
- Of 359 new customers, 52 started with a subscription. That is a take rate of 14%.
- 167 new subscriptions were started by customers who had bought before.
- Plans: 253 every 2 months, 35 every 4 months, 28 every 6 months.

**wellbe** has no subscription orders in Shopify. For wellbe the page shows the one-time-buyer numbers only (rows 1 and 2 above), which is what Lalas uses to judge whether a product should get a subscription at all. wellbe's Shopify app still has the 60-day order limit, so its numbers stay thin until that is lifted.

We do not store these markers today. The sync has to start saving them and re-read the order history once (see "Data changes").

## The page: Retention

Controls at the top, used by every section: **Country** (Total, CA, US), **Product line** (All products, or one line such as GGK or Laundry), **Customers who first ordered in** (last 3, 6, 12 months, all).

**A. Scorecards** (for the chosen product line; "All products" by default)

| Card | Shows |
|---|---|
| Subscription take rate | Share of new customers whose first order is a subscription. Underneath: how many one-time buyers subscribed later |
| Natural repeat rate | Share of one-time buyers who ordered again within 12 months. Underneath: within 90 and within 180 days |
| Days to 2nd order | Median for one-time buyers. This is the natural rhythm |
| Days from 2nd to 3rd order | Median for one-time buyers |
| First renewal | Share of subscribers who received their first renewal order |
| 12-month retention | Share of subscribers still receiving orders after 12 months |
| Subscription revenue | Last 30 days, with its share of total revenue and the number of active subscribers |

**B. By product line** (always shows every line, whatever the picker says)

One table: the first row is **All products**, then one row per product line. Columns:

| Column | Meaning |
|---|---|
| One-time buyers | Customers in the row |
| Natural repeat rate | Ordered again within 12 months |
| Days to 2nd order | Median |
| Days 2nd → 3rd order | Median |
| Take rate | New customers of the row whose first order is a subscription |
| First renewal | Subscribers of the row who got their first renewal |
| 12-month retention | Subscribers of the row still receiving orders after 12 months |
| Subscription share | Subscription revenue ÷ revenue of the line's products, last 30 days |

Clicking a row sets the Product line picker, so the sections below show that line.

**C. Subscribers: how long they stay**
- Line chart: share of subscribers who reached renewal 1, 2, 3 … 12. One line per plan (every 2, 4, 6 months) or all plans together.
- Under it, a row with the drop at each step ("renewal 1 → 2: −18%"), with the largest drop highlighted. This is Lalas's "where do they leave" check.

**D. One-time buyers: when they come back**
- Histogram: days between order 1 and order 2, in 15-day bars, with the median marked. A switch shows the same for order 2 → order 3.
- Line under it: share of one-time buyers who have ordered again by day 30, 60, 90 … 365.
- Markers on the same axis for the subscription plans (60, 120, 180 days). If most people come back later than the shortest plan ships, the plan ships too fast.
- Monthly line: share of each first-order month's one-time buyers who order again in month 1, 2, 3 … 12, with the 5%, 10% and 15% rule-of-thumb lines. This is the number Lalas compares against.

**E. Value per customer: subscribers vs one-time buyers**
- Gross profit per customer by month since the first order, one line for customers who started on a subscription and one for one-time buyers, with the CAC line. Same math as Offer economics.
- Two figures per line: payback month, and "share of 12-month profit earned in the first 90 days". A high share means front-loaded.

**F. Recurring base by month**
- Stacked bars per calendar month: revenue from new customers, from subscription renewals, from other returning customers.
- Table under it: subscription orders, subscription revenue, share of revenue, new subscribers, active subscribers.

**G. Cohort table**
- Rows: first-order month. Columns: month 1 … 12. Cell: share of that month's customers who ordered again in that month. Switch between all customers, subscribers and one-time buyers. This is the Shopify cohort view Lalas refers to, with the filters Shopify does not have.

**Offer economics** follows as the last part of the page, unchanged. It keeps its own grouping by what the *first* order contained (GGK only, Laundry only, Both), because it answers a different question: which front-end offer is worth buying customers for.

Brands without subscription orders see sections D, G, the one-time-buyer cards and the one-time-buyer columns of table B. The subscription sections are replaced by one line: "No subscription orders found for this brand."

## Definitions

- **Subscription order.** An order with a subscription plan on a line item. *First*: placed by the customer at checkout. *Renewal*: created by the subscription app. The tags are used as a second check. The rule uses Shopify's own subscription marker, so it should work for other subscription apps too, but I have only checked it against Skio.
- **Subscriber.** A customer with at least one subscription order. *From day one* when their first order ever is a subscription order, otherwise *later subscriber*.
- **One-time buyer.** A customer for as long as they have no subscription order. Their orders before a first subscription count as one-time behaviour.
- **Product line rows.** "All products" is every customer. A product line row is the customers whose first order contained that line. Every later order of theirs counts as a repeat, whatever it contains. A customer whose first order holds two lines appears in both rows. Only "Subscription share" looks at the line's own products.
- **Repeat.** An order the customer placed at least one day after their previous one. Orders on the same day count as one purchase (about 1.6% of second orders at Guests on Earth come within a day, mostly add-ons). Renewals created by the subscription app are never a repeat.
- **Natural repeat rate.** One-time buyers who ordered again within N days ÷ all one-time buyers of first-order months that ended at least N days ago. The card shows N = 365, with 90 and 180 underneath.
- **Days to 2nd order, days from 2nd to 3rd order.** The median gap in days, over repeats that came within 365 days. Young first-order months have only had time for fast returns, so with "last 3 months" selected the median runs short; the page says so.
- **Monthly repeat rate.** One-time buyers who placed an order in month k after their first order (30-day months) ÷ all one-time buyers of months old enough.
- **Reached renewal k.** The subscriber has at least k renewal orders. A first-order month counts for renewal k only when k plan intervals plus 15 days have passed, so young months do not drag the number down.
- **Active subscriber.** Last subscription order is not older than 1.5 plan intervals. This is an estimate: without Skio data we see renewals that happened, not cancellations, so a skipped delivery looks like a pause and a long pause looks like a cancellation.
- **Plan interval.** Read from the plan name ("Every 2 Months" = 60 days). If it cannot be read, the median gap between that customer's renewals.
- Countries, front-end offers, gross profit, CAC and "old enough to count" rules are the ones from Offer economics. Cancelled and test orders, orders without a customer and Amazon orders are left out, as there.

## Data changes

1. **Shopify sync** reads three more things per order, all inside the read-only orders permission we already have: tags, order source, and (for subscription orders only, one extra read-only lookup per batch) the subscription plan of each line item.
2. **Three new columns**: on stored orders the subscription kind (first, renewal, or empty) and the plan interval in days; on stored line items the plan interval in days. One migration.
3. **One re-read of the order history** per brand to fill those columns for old orders, using the existing "Pull full history" action. It runs in the background and the dashboards stay usable. For Guests on Earth that is about 105,000 orders.
4. **Server:** one new read-only endpoint `GET /api/performance/retention` (brand, country; returns All products and every product line in one answer, so switching lines is instant), calculated on request and cached until the next sync, like the cohorts endpoint. The math lives in a shared, tested module `shared/performance/retention.ts`.

No new credentials and no write access anywhere.

## Build order

1. **Menu change.** Performance = daily only, new Retention menu point showing Offer economics. Small, can go live on its own.
2. **New sections A–G** above Offer economics. Sync change, history re-read, endpoint.
3. **Skio connection (not built until you say so).** Real cancellation dates and reasons, pauses and skips, exact active subscriber count. Needs a Skio API key from you, stored encrypted like the other keys. I would first check whether Skio offers a read-only key.

## As built (2026-12-04)

Where the build differs from the plan above, or adds a detail:

- **Subscription plan lookup.** Shopify's order list (REST) carries the tags and the order source but not the plan. For orders that look like subscription orders, the sync reads the plan of each line item through one extra read-only lookup per 15 orders. One-time orders cost nothing extra.
- **A fourth column**, `subscription_markers_at` on the brand's performance settings: when the whole order history was last read with subscription markers. Empty until "Re-pull order history (keeps data)" has run once; until then the page shows a yellow note that subscription numbers are incomplete.
- **Natural repeat rate.** The card shows "within 12 months" with 90 and 180 days and the average month underneath. Section D adds the curve by day and the monthly rate with the 5 / 10 / 15% lines.
- **Subscribers** are counted per customer, from their first subscription order, in the month it was placed. The "first ordered in the last …" filter therefore means "subscription started in the last …" for the subscriber numbers.
- **Product line rows** use the customer's first order for everything except "Subscription share", which looks at the line's own products in the last 30 days.
- **Recurring base** covers every Shopify order of the country, including customers who first ordered before the synced history. It shows net sales (after discounts and refunds, without tax and shipping).
- **Brand switch.** The shared loader of Performance and Retention now withholds the previous brand's numbers until the new brand's have loaded (before, they stayed on screen for a moment under the new brand's name).
- **Speed.** The first load after a server start, a settings change or a history re-pull reads all orders of the brand and takes several seconds. After that the result is kept, and refreshed in the background after each sync.
- Files: `shared/performance/retention.ts` (+ tests), `server/lib/performance/retention.ts`, `server/lib/performance/subscriptions.ts` (+ tests), `client/src/components/RetentionView.tsx`, `client/src/pages/workspace/RetentionPage.tsx`, `client/src/hooks/usePerformanceData.ts`, migration `drizzle/0043_retention_subscriptions.sql`.

## Checks before calling it done

- Unit tests for the shared math on hand-built examples with known answers: take rate, repeat rate, median gaps (1st → 2nd, 2nd → 3rd), same-day orders, product line rows, renewals reached, "old enough" rules, brands without subscriptions.
- Tie-outs on live Guests on Earth data:
  - subscription orders per day = the count of Skio-tagged orders in Shopify for the same day
  - new customers per month = the Offer economics cohort sizes
  - three real customers' order histories followed by hand
- A check in the browser on Guests on Earth and wellbe, with a screenshot.

### Results on the dev database, 2026-12-04 (Guests on Earth, full history re-read: 107,091 orders in 62 minutes)

- 206 automated tests pass (38 new), type check and production build are clean.
- Orders, subscription first orders and renewals per day equal Shopify's own counts on all 7 sampled days between June 2025 and November 2026.
- Customers and ad spend per first-order month equal Offer economics in all 77 month-and-country checks.
- Three customers followed by hand (a one-time buyer with five purchases, a subscriber from day one, a one-time buyer who subscribed later): gaps, months and renewal counts are as counted by the page.
- Every subscription order got a plan interval (none unknown).
- Checked in the browser on Guests on Earth and wellbe.
- Not done yet: nothing is live. On live, each brand needs "Re-pull order history (keeps data)" once after the deploy.
- Known: the first load after a server start takes about 10 to 15 seconds for Guests on Earth.

## Questions for Marcus

All answered on 2026-12-04:

1. One long page instead of tabs. Numbers for all products and per product line.
2. The "80% of returning buyers" window is dropped. It was my own construction and is not in the video. The rhythm is the median days to the 2nd order, with the 2nd → 3rd order gap next to it; the repeat rate uses fixed marks (90, 180, 365 days) and the monthly view.
3. Every repeat counts, not only a re-buy of the same product line.
