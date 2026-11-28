# Offer economics: cohort LTV vs CAC per country and front-end offer

Date: 2026-11-26 · Branch: `performance-dashboard` · Status: design approved by Marcus, awaiting spec review

## Goal

Answer, per country, which front-end offer is worth buying customers for: "is GGK or Laundry worth it in the US?". The view groups new customers by the month of their first order and by what that first order contained, follows their gross profit over time, and sets it against what a new customer cost in that country and month.

This is piece A of four ideas collected on 2026-11-26. The others are out of scope here (see the end).

## Decisions made

| Topic | Decision |
|---|---|
| Order history | Shopify "Read all orders" permission. Requested and granted on 2026-11-26; app version `goe-2` released; store approved. Guests on Earth now has 92,488 older orders reachable. wellbe's app still has the 60-day limit |
| Front-end groups | Three groups by the first order: **GGK only**, **Laundry only**, **Both** (plus a small **Other** when the first order has no configured product line) |
| CAC | One CAC per country and cohort month, the same for all groups. Existing NCPA per offer shown as a reference row |
| LTV basis | Lifetime **gross profit**: net sales − refunds − cost of goods, with a fallback margin per product line where Shopify has no unit cost |
| Computation | Calculated on request on the server, cached until the next sync or config change. No new summary table |
| Layout | "Scorecards first" (mockup A): group cards, reference row, curve, cohort table |
| Placement | Performance page gets a switch **Daily \| Offer economics** |

## Definitions

**Cohort member.** A customer whose first ever order falls in the synced history. Cohort = calendar month of that order in the shop's time zone (America/Toronto for Guests on Earth). A customer is excluded when Shopify's lifetime order count says they ordered before the history start (`performance_customers.hidden_orders > 0`, the same rule the dashboard's new-customer flag uses). Excluded too: cancelled and test orders, orders without a customer key (count shown in the view), Amazon orders (no customer identity).

**Country.** The first order's region (`performance_orders.region`: CA, US, OTH).

**Group.** From the configured product lines found in the first order's line items:
- exactly one line → that line ("GGK only", "Laundry only")
- two or more lines → "Both" (labelled "Multiple" for brands with more than two lines)
- none (for example only shipping protection) → "Other"

Groups follow the brand's product line config, so wellbe works the same way once it has product lines.

**Gross profit of an order.**
- **Net sales** = `subtotal_price` (after all discounts, without tax and shipping) − refunded net sales.
- **Refunded net sales** = sum of `refunds[].refund_line_items[].subtotal`. Cost of goods of refunded items is not given back (conservative: returned goods are rarely resold).
- **Cost of goods** = per line item: Shopify unit cost × quantity when known; otherwise the line's net value × (1 − fallback margin of the line's product line). Lines in no product line use the "Other" fallback margin.
- **Gross profit** = net sales − cost of goods.

**LTV at day N.** Sum of gross profit of all of a customer's orders created within N days after the first order (first order included, day 0), averaged over the customers of a cohort. Milestones: 0, 30, 60, 90, 180, 365. A cohort counts toward milestone N only when the end of its month is at least N days ago.

**CAC.** Ad spend (all platforms in `performance_spend_hours`: Meta, Google, TikTok if present) in that country and calendar month ÷ all cohort members of that country and month. Promo and retargeting spend included, as on the Daily view. For "Both countries", total spend ÷ total cohort members.

**LTV:CAC at day N.** Over the cohorts eligible for day N: Σ GP up to day N ÷ Σ (customers × that cohort's CAC). For the whole country this is simply Σ GP ÷ Σ spend. For a group it is the group's GP divided by the group's customers priced at the country CAC of their cohort, so bigger cohorts weigh more and every group is measured against the same cost per customer.

**Payback.** First 30-day step k (k = 1…12) at which the average GP per customer up to day 30·k reaches CAC, using the cohorts eligible for that step. "Not yet" when it never does.

**Estimated share.** Share of net sales whose cost of goods comes from a fallback margin rather than a Shopify unit cost. Shown on each card.

## Data changes

1. **Refunds on orders.** Add `refunds` to the Shopify order `FIELDS`; store `performance_orders.refunded_net numeric(12,2) not null default 0`. Incremental syncs already pick up refunds because they move `updated_at`.
2. **Cost per line.** Store `performance_order_lines.unit_cost numeric(12,4)` (null when Shopify has none). The variant cost cache already holds it during the sync. The order-level `cogs` stays for the Daily view.
3. **Fallback margin.** Extend `ProductLineConfig` / `ProductLineInput` with `fallbackMargin: number | null` (0–1), plus `otherFallbackMargin` on the client config for lines in no product line. Edited next to the product line settings in Data sources → Advanced. Text format stays readable, e.g. `GGK & single bundle products = products: … | campaigns: ggk | margin: 75%`.
4. **History backfill without wiping.** A "Pull full history" action (and a one-off run for Guests on Earth) resets the Shopify cursor so the next sync fetches from `backfillStart()` (1 January of last year) with `created_at_min`, upserting on top of the existing rows. Existing data stays visible while it runs; the source timeout for a first pull (3 h) applies. After it, new-customer flags are recomputed as today.

One migration covers 1–3.

## Server

`GET /api/performance/cohorts?brandId=&region=CA|US|OTH|all` → 

```ts
{
  currency: string; timezone: string; nowMs: number;
  history: { from: string; fullHistory: boolean };        // fullHistory false → 60-day banner
  marginsSet: boolean;                                      // false → cards ask for margins, no GP shown
  excludedNoCustomer: number;
  groups: Array<{ key: string; label: string }>;            // GGK only, Laundry only, Both, Other
  cohorts: Array<{
    month: string;                                          // "2025-03"
    spend: number; customers: number;                       // whole country selection
    byGroup: Record<string, {
      customers: number;
      gp: Record<"0"|"30"|"60"|"90"|"180"|"365", number>;  // sum of GP up to day N
      steps: number[];                                      // GP sum at day 30·k, k = 1..12
      netSales: number; estimatedNetSales: number;
    }>;
  }>;
}
```

Eligibility (is a cohort old enough for day N) and the 3/6/12-month cohort range are applied in the shared module, not on the server. The NCPA reference row comes from the Daily dataset on the client. The client derives cards, curve, table and payback from this, so the math for weighting lives in one shared pure module (`shared/performance/cohorts.ts`), tested on fixtures.

Query plan (one request): first order per customer (window over `performance_orders`) → group from that order's lines → all orders of cohort members with per-order GP (lines joined, fallback margin applied via a `VALUES` list of product line → margin) → sums per cohort month × group × milestone → spend per region and month from `performance_spend_hours` in the shop time zone. Cache in memory per (brand, region, months); cleared when a sync finishes or the config is saved.

## UI

On the Performance page, a segmented switch **Daily | Offer economics** above the controls. Brand and country selection are shared. In Offer economics:

- control row: cohort range (last 3, 6, 12 months, all) · milestone (90, 180, 365 days; defaults to the largest milestone with eligible cohorts)
- **group cards** (GGK only, Laundry only, Both; Other only when it has ≥ 3% of customers): LTV:CAC at the milestone, new customers, GP per customer at 90 and 365 days, payback, estimated share, and which cohort months feed the milestone
- **reference row**: NCPA per offer (existing product-line spend ÷ new-customer orders containing that line) for the same months
- **curve**: GP per customer by day since first order, one line per group, dashed CAC line, hover crosshair with values, legend with values; built with recharts like the chart dialog, colours in the fixed categorical order
- **cohort table**: rows = cohort months, columns = new customers, CAC, LTV:CAC at 0/30/60/90/180/365; group filter (all or one group); cells not yet eligible stay empty
- banners: no full history ("only the last 60 days are visible; request Read all orders"), margins not set ("set a fallback margin per product line to see gross profit"), backfill running

## Error handling

- Endpoint errors show inline like the Daily view's load errors; the switch back to Daily always works.
- No eligible cohorts for a milestone → that milestone is disabled in the picker.
- Margins missing → GP, LTV:CAC and payback hidden; customer counts and CAC still shown.
- Spend 0 for a cohort (for example ads paused) → CAC shown as "–", the cohort's GP still counts toward GP per customer but not toward LTV:CAC.

## Testing and checks

- Unit tests for `shared/performance/cohorts.ts`: grouping, eligibility, weighting, payback, empty and zero-spend cases, on a hand-built fixture with known answers.
- Server test for the group rule and refunds on a small seeded set.
- Tie-outs on live Guests on Earth data before calling it done:
  - cohort members per month and country = new-customer orders in the Daily view for that month and country
  - Σ spend of the cohort view = Daily view ad spend for the same month and country
  - three real customers' 90-day GP recalculated by hand from their Shopify orders
- Speed: the endpoint on Guests on Earth's full history in under 3 s cold; measured and noted.

## Out of scope (later pieces)

- **B. Repeat and subscriptions:** days to 2nd and 3rd order, repeat rate, subscription share and recurring revenue. The store runs **Skio Subscriptions**; history is now available.
- **C. Funnel:** CPM, CTR, outbound CPC, sessions, add-to-carts, conversion rate, AOV, revenue per visit. Needs Meta `outbound_clicks` and Shopify's read-only reports permission.
- **D. Upsells:** the store runs **One Click Upsell (Zipify)**; upsell revenue per day and take rate.
- **Campaign attribution:** only 4 of the last 250 orders carry a Meta campaign tag. Recommendation: add `utm_campaign={{campaign.id}}` to the URL parameters of every Meta ad, so future cohorts can be traced to the campaign that brought them.
- wellbe full history: needs the same "Read all orders" request on its app.

## Inputs needed from Marcus

- Fallback gross margin per product line for Guests on Earth: GGK & single bundle products, Laundry, Other.
