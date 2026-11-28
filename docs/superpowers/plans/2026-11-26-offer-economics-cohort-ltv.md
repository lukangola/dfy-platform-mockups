# Offer Economics (Cohort LTV vs CAC) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an "Offer economics" view to the Performance page that shows, per country and front-end group (GGK only, Laundry only, Both, Other), cohort gross-profit LTV against the country CAC, with LTV:CAC, payback month, a curve and a cohort table.

**Architecture:** The Shopify sync additionally stores refunds per order and unit cost per line; product lines get a fallback margin. A new server module computes per-cohort sums in one SQL pass on request (cached until the next sync or config save). A new pure shared module turns those sums into cards, curve and table (eligibility, weighting, payback), so the math is unit-tested without a database. The client adds a Daily | Offer economics switch and one new view component.

**Tech Stack:** TypeScript, Express, drizzle-orm + node-postgres (Supabase Postgres), drizzle-kit migrations, React 19 + Tailwind, recharts, vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-offer-economics-cohort-ltv-design.md`

**House rules for the executor:**
- Work in the worktree `/Users/macintosh/Leverage Consulting Dropbox/Projekte/Claude/Claude Code/dfy-platform-mockups/.claude/worktrees/performance-dashboard` (branch `performance-dashboard`). The branch already has uncommitted work from earlier sessions (Google Ads, chart dialog, sync timeout); leave it alone.
- **Commit only when Marcus asks.** The "Commit" steps below list what belongs together; skip them unless Marcus has said to commit.
- Never print tokens or secrets. The dev DB is shared; migrations here are additive only.
- The dev server runs on http://localhost:3000 (Vite) proxying `/api` to :3001 (`tsx watch`, restarts on file save). Marcus is signed in to Inana in Chrome, not in the built-in browser.
- Run DB checks with the read-only helper: `npx tsx --env-file=.env.local <scratchpad>/q.mts <file.sql>` (SELECT/WITH only).

## Changes to the spec made while planning

- The server returns raw sums for every cohort plus `nowMs`; **eligibility (is a cohort old enough for day N) and the cohort-range filter (3/6/12 months) are applied in the shared module**, not on the server. Same results, one place for the rule.
- The **NCPA reference row** is computed on the client from the already-loaded Daily dataset (`aggProduct`), so it matches the "By product line" table exactly.
- The curve uses 30-day steps up to day 360 (12 steps); the cards and table use the milestones 0, 30, 60, 90, 180, 365.

## File structure

| File | Status | Responsibility |
|---|---|---|
| `server/db/schema.ts` | modify | 3 new columns |
| `drizzle/0041_offer_economics.sql` (+ meta) | create via drizzle-kit | migration |
| `server/lib/performance/margins.ts` | create | `parseMargin` (pure) |
| `server/lib/performance/margins.test.ts` | create | tests |
| `server/lib/performance/refunds.ts` | create | `refundedNet(order)` (pure) |
| `server/lib/performance/refunds.test.ts` | create | tests |
| `server/lib/performance/config.ts` | modify | `fallbackMargin` per line, `otherFallbackMargin` |
| `server/lib/performance/shopify.ts` | modify | fetch refunds, store `refunded_net` and line `unit_cost` |
| `server/lib/performance/sync.ts` | modify | `history` option; clear cohort cache after a sync |
| `shared/performance/cohorts.ts` | create | types + pure cohort math |
| `shared/performance/cohorts.test.ts` | create | tests |
| `server/lib/performance/cohorts.ts` | create | SQL + cache → `CohortResponse` |
| `server/routes/performance.ts` | modify | `GET /cohorts`, `POST /sync?history=1`, cache clear on config save |
| `client/src/lib/api.ts` | modify | types + `getPerformanceCohorts`, `startPerformanceSync(…, history)` |
| `client/src/components/PerformanceSourcesPanel.tsx` | modify | `margin:` in product line text, Other margin field, "Pull full order history" button |
| `client/src/components/OfferEconomicsView.tsx` | create | the view (cards, reference row, curve, table, banners) |
| `client/src/pages/workspace/PerformancePage.tsx` | modify | Daily \| Offer economics switch |
| `docs/performance-dashboard.md` | modify | how it works, what to click |

---

### Task 1: Database columns and migration

**Files:**
- Modify: `server/db/schema.ts` (tables `performanceOrders` ~line 965, `performanceClientConfigs` ~line 925, `performanceOrderLines` ~line 1096)
- Create (generated): `drizzle/0041_offer_economics.sql`, `drizzle/meta/0041_snapshot.json`, entry in `drizzle/meta/_journal.json`

- [ ] **Step 1: Add the columns to the schema**

In `performanceOrders`, directly after the line `cogsComplete: boolean("cogs_complete").notNull().default(false),` add:

```ts
    /** net sales refunded (Σ refunds[].refund_line_items[].subtotal), without tax and shipping */
    refundedNet: numeric("refunded_net", { precision: 12, scale: 2 }).notNull().default("0"),
```

In `performanceOrderLines`, directly after `productLine: text("product_line").notNull().default("OTH"),` add:

```ts
    /** Shopify unit cost of the variant at sync time; null = no cost in Shopify (fallback margin applies) */
    unitCost: numeric("unit_cost", { precision: 12, scale: 4 }),
```

In `performanceClientConfigs`, directly after `productLines: jsonb("product_lines"),` add:

```ts
  /** fallback gross margin (0–0.99) for line items in no product line; null = not set */
  otherFallbackMargin: numeric("other_fallback_margin", { precision: 5, scale: 4 }),
```

- [ ] **Step 2: Generate the migration**

Run: `pnpm db:generate --name offer_economics`
Expected: a new file `drizzle/0041_offer_economics.sql` containing exactly these three statements (order may differ):

```sql
ALTER TABLE "performance_client_configs" ADD COLUMN "other_fallback_margin" numeric(5, 4);--> statement-breakpoint
ALTER TABLE "performance_order_lines" ADD COLUMN "unit_cost" numeric(12, 4);--> statement-breakpoint
ALTER TABLE "performance_orders" ADD COLUMN "refunded_net" numeric(12, 2) DEFAULT '0' NOT NULL;
```

If the generated file contains anything else (other tables or columns), stop: the snapshot is out of sync with another branch. Delete the generated files and ask Marcus before going on.

- [ ] **Step 3: Apply it to the dev database**

Run: `pnpm db:migrate`
Expected: exits 0. Then verify with the query helper, file `<scratchpad>/m1.sql`:

```sql
SELECT table_name, column_name, data_type FROM information_schema.columns
WHERE column_name IN ('refunded_net', 'unit_cost', 'other_fallback_margin') ORDER BY 1
```

Expected: 3 rows (performance_client_configs.other_fallback_margin, performance_order_lines.unit_cost, performance_orders.refunded_net).

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: exit 0.

- [ ] **Step 5: Commit** (only if Marcus asked)

```bash
git add server/db/schema.ts drizzle/0041_offer_economics.sql drizzle/meta/0041_snapshot.json drizzle/meta/_journal.json
git commit -m "feat(performance): columns for refunds, line unit cost and fallback margin"
```

---

### Task 2: `parseMargin` helper

**Files:**
- Create: `server/lib/performance/margins.ts`
- Test: `server/lib/performance/margins.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// server/lib/performance/margins.test.ts
import { describe, expect, it } from "vitest";
import { parseMargin } from "./margins";

describe("parseMargin", () => {
  it("returns null for empty values", () => {
    expect(parseMargin(null, "GGK")).toBeNull();
    expect(parseMargin(undefined, "GGK")).toBeNull();
    expect(parseMargin("", "GGK")).toBeNull();
  });
  it("accepts fractions between 0 and 0.99 and rounds to 4 decimals", () => {
    expect(parseMargin(0.75, "GGK")).toBe(0.75);
    expect(parseMargin("0.7", "GGK")).toBe(0.7);
    expect(parseMargin(0.123456, "GGK")).toBe(0.1235);
    expect(parseMargin(0, "GGK")).toBe(0);
  });
  it("rejects values outside 0–0.99 and non-numbers, naming the line", () => {
    expect(() => parseMargin(1, "GGK")).toThrow(/GGK/);
    expect(() => parseMargin(-0.1, "GGK")).toThrow(/between 0% and 99%/);
    expect(() => parseMargin("abc", "Laundry")).toThrow(/Laundry/);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run server/lib/performance/margins.test.ts`
Expected: FAIL, cannot resolve `./margins`.

- [ ] **Step 3: Implement**

```ts
// server/lib/performance/margins.ts
/**
 * Fallback gross margin of a product line, as a fraction (0.75 = 75 %). Used for line items
 * without a Shopify unit cost: cost of goods = line net × (1 − margin). The client converts
 * the percent the user types; the server only accepts fractions.
 */
export function parseMargin(v: unknown, what: string): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 0.99) throw new Error(`${what}: fallback margin must be between 0% and 99%`);
  return Math.round(n * 10000) / 10000;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm vitest run server/lib/performance/margins.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit** (only if Marcus asked)

```bash
git add server/lib/performance/margins.ts server/lib/performance/margins.test.ts
git commit -m "feat(performance): parseMargin for fallback gross margins"
```

---

### Task 3: Fallback margins in the client config

**Files:**
- Modify: `server/lib/performance/config.ts`

- [ ] **Step 1: Extend the types**

Replace the two interface lines (around line 35–36):

```ts
export interface ProductLineConfig extends ProductLineDef { include: string[]; exclude: string[]; campaigns: string[] }
export interface ProductLineInput { label: string; include?: string[]; exclude?: string[]; campaigns?: string[] }
```

with:

```ts
export interface ProductLineConfig extends ProductLineDef { include: string[]; exclude: string[]; campaigns: string[]; fallbackMargin: number | null }
export interface ProductLineInput { label: string; include?: string[]; exclude?: string[]; campaigns?: string[]; fallbackMargin?: number | null }
```

In `interface PerformanceClientConfig`, directly after `productLines: ProductLineConfig[];` add:

```ts
  /** fallback gross margin (0–0.99) for line items in no product line; null = not set */
  otherFallbackMargin: number | null;
```

Add the import at the top of the file next to the other local imports:

```ts
import { parseMargin } from "./margins.js";
```

- [ ] **Step 2: Parse and keep the margin per product line**

In `parseProductLines`, replace:

```ts
    out.push({ key, label, include, exclude, campaigns });
```

with:

```ts
    const fallbackMargin = parseMargin(x.fallbackMargin, `product line "${label}"`);
    out.push({ key, label, include, exclude, campaigns, fallbackMargin });
```

- [ ] **Step 3: Default, load, save and expose**

In `defaults(...)`, after `productLines: [],` add `otherFallbackMargin: null,`.

In `getClientConfig`, after `productLines: storedProductLines(row.productLines),` add:

```ts
    otherFallbackMargin: row.otherFallbackMargin == null ? null : Number(row.otherFallbackMargin),
```

In `interface ConfigPatch`, after `productLines?: ProductLineInput[] | null;` add:

```ts
  otherFallbackMargin?: number | null;
```

In `saveClientConfig`, replace:

```ts
    set.productLines = productLines.length ? productLines.map(({ label, include, exclude, campaigns }) => ({ label, include, exclude, campaigns })) : null;
```

with:

```ts
    set.productLines = productLines.length ? productLines.map(({ label, include, exclude, campaigns, fallbackMargin }) => ({ label, include, exclude, campaigns, fallbackMargin })) : null;
```

and directly after the closing `}` of that `if (patch.productLines !== undefined) { … }` block add:

```ts
  if (patch.otherFallbackMargin !== undefined) {
    const m = parseMargin(patch.otherFallbackMargin, "Other");
    set.otherFallbackMargin = m == null ? null : m.toFixed(4);
  }
```

In `publicConfig`, replace `regions: c.regions, productLines: c.productLines, syncEveryMinutes: c.syncEveryMinutes,` with:

```ts
    regions: c.regions, productLines: c.productLines, otherFallbackMargin: c.otherFallbackMargin, syncEveryMinutes: c.syncEveryMinutes,
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: exit 0. If `set` is typed so that `otherFallbackMargin` is rejected, it is the drizzle insert type of `performanceClientConfigs`; the column added in Task 1 makes it valid.

- [ ] **Step 5: Check the round trip against the dev server**

The API restarts on save. In Chrome (signed in), open http://localhost:3000/workspace/performance with Guests on Earth active, open the browser console and run:

```js
await fetch('/api/performance/config?brandId=ab822b37-f5ad-4d52-89ed-7b0f4f605918').then(r => r.json()).then(j => ({ lines: j.config.productLines.map(l => [l.label, l.fallbackMargin]), other: j.config.otherFallbackMargin }))
```

Expected: both lines with `fallbackMargin: null`, `other: null` (nothing set yet, existing lines still load).

- [ ] **Step 6: Commit** (only if Marcus asked)

```bash
git add server/lib/performance/config.ts
git commit -m "feat(performance): fallback margin per product line and for Other"
```

---

### Task 4: `refundedNet` helper

**Files:**
- Create: `server/lib/performance/refunds.ts`
- Test: `server/lib/performance/refunds.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// server/lib/performance/refunds.test.ts
import { describe, expect, it } from "vitest";
import { refundedNet } from "./refunds";

describe("refundedNet", () => {
  it("is 0 without refunds", () => {
    expect(refundedNet({})).toBe(0);
    expect(refundedNet({ refunds: [] })).toBe(0);
  });
  it("sums the subtotal of every refunded line across refunds (strings or numbers)", () => {
    expect(refundedNet({
      refunds: [
        { refund_line_items: [{ subtotal: "19.99" }, { subtotal: 5 }] },
        { refund_line_items: [{ subtotal: "10.015" }] },
      ],
    })).toBe(35.01);
  });
  it("ignores refunds without line items (shipping-only refunds) and bad numbers", () => {
    expect(refundedNet({ refunds: [{ refund_line_items: [] }, { refund_line_items: [{ subtotal: "x" }] }, {}] })).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run server/lib/performance/refunds.test.ts`
Expected: FAIL, cannot resolve `./refunds`.

- [ ] **Step 3: Implement**

```ts
// server/lib/performance/refunds.ts
/** The part of a Shopify REST order the refund total is read from. */
export interface RefundsPart {
  refunds?: Array<{ refund_line_items?: Array<{ subtotal?: string | number | null }> | null }> | null;
}

/**
 * Net sales refunded on an order: Σ refund_line_items[].subtotal over all refunds (after discounts,
 * without tax and shipping — the same basis as the order's subtotal_price). Shipping-only refunds
 * carry no line items and do not reduce net sales. Rounded to cents.
 */
export function refundedNet(order: RefundsPart): number {
  let sum = 0;
  for (const r of order.refunds ?? []) {
    for (const li of r.refund_line_items ?? []) {
      const v = Number(li.subtotal ?? 0);
      if (Number.isFinite(v)) sum += v;
    }
  }
  return Math.round(sum * 100) / 100;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm vitest run server/lib/performance/refunds.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit** (only if Marcus asked)

```bash
git add server/lib/performance/refunds.ts server/lib/performance/refunds.test.ts
git commit -m "feat(performance): refundedNet from Shopify refund line items"
```

---

### Task 5: Store refunds and line unit costs in the Shopify sync

**Files:**
- Modify: `server/lib/performance/shopify.ts`

- [ ] **Step 1: Fetch refunds**

Change `FIELDS` (line ~33) so the list ends with `"line_items", "refunds",`:

```ts
const FIELDS = [
  "id", "created_at", "updated_at", "processed_at", "cancelled_at", "test", "currency", "financial_status",
  "total_price", "subtotal_price", "email", "customer", "shipping_address", "billing_address", "line_items", "refunds",
].join(",");
```

Add the import next to the other local imports:

```ts
import { refundedNet, type RefundsPart } from "./refunds.js";
```

Change the interface head `interface ShopifyOrder {` to `interface ShopifyOrder extends RefundsPart {`.

- [ ] **Step 2: Expose a single variant's unit cost from the cache**

In `class VariantCostCache`, directly before `cogsFor(order: ShopifyOrder)`, add:

```ts
  /** Unit cost of one variant (null = unknown / no cost in Shopify). */
  unitCost(variantId: string | null): number | null {
    if (!variantId) return null;
    return this.costs.get(variantId) ?? null;
  }
```

- [ ] **Step 3: Store `refunded_net` on the order**

In `upsertOrders`, in the object returned by `orders.map(...)`, after `cogs, cogsComplete,` add:

```ts
      refundedNet: refundedNet(o).toFixed(2),
```

and in the `onConflictDoUpdate` `set`, after `cogs: sql\`excluded.cogs\`, cogsComplete: sql\`excluded.cogs_complete\`,` add:

```ts
        refundedNet: sql`excluded.refunded_net`,
```

- [ ] **Step 4: Store `unit_cost` on each line**

Change the call at the end of `upsertOrders` from:

```ts
  await upsertOrderLines(config, orders, new Map(saved.map((r) => [r.shopifyOrderId, r.id])));
```

to:

```ts
  await upsertOrderLines(config, orders, new Map(saved.map((r) => [r.shopifyOrderId, r.id])), costs);
```

Change the signature of `upsertOrderLines`:

```ts
async function upsertOrderLines(config: PerformanceClientConfig, orders: ShopifyOrder[], ids: Map<string, string>, costs: VariantCostCache): Promise<void> {
```

and inside it, in `values.push({ … })`, replace `productLine: productLineForTitle(li.title, config.productLines),` with:

```ts
        productLine: productLineForTitle(li.title, config.productLines),
        unitCost: (() => { const c = costs.unitCost(li.variant_id != null ? String(li.variant_id) : null); return c == null ? null : c.toFixed(4); })(),
```

`VariantCostCache` is declared above `upsertOrderLines` in the same file; no import needed.

- [ ] **Step 5: Typecheck and run all tests**

Run: `npx tsc --noEmit -p . && pnpm test`
Expected: tsc exit 0; vitest all green (the existing suite plus the 6 new tests).

- [ ] **Step 6: Watch one incremental sync write the new fields**

Wait for the next background sync (every 10 min) or click **Refresh** on the dashboard. Then run `<scratchpad>/m2.sql`:

```sql
-- new fields on orders updated since the change
SELECT count(*) AS orders, count(*) FILTER (WHERE refunded_net > 0) AS with_refund
FROM performance_orders WHERE brand_id = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918' AND updated_at > now() - interval '1 day';
SELECT count(*) AS lines, count(unit_cost) AS with_cost FROM performance_order_lines l JOIN performance_orders o ON o.id = l.order_id
WHERE o.brand_id = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918' AND o.updated_at > now() - interval '1 hour'
```

Expected: `lines` > 0 and `with_cost` > 0 (about a quarter of revenue has a Shopify cost). `with_refund` may be 0 on a quiet day; that is fine.

- [ ] **Step 7: Commit** (only if Marcus asked)

```bash
git add server/lib/performance/shopify.ts
git commit -m "feat(performance): store refunds per order and unit cost per line"
```

---

### Task 6: "Pull full order history" without wiping data

**Files:**
- Modify: `server/lib/performance/sync.ts`
- Modify: `server/routes/performance.ts`

- [ ] **Step 1: Add the `history` option to `runBrandSync`**

Change the signature:

```ts
export async function runBrandSync(brandId: string, brandName: string, opts: { full?: boolean; history?: boolean } = {}): Promise<void> {
```

Inside the per-source block, replace the two lines

```ts
        let cursor: string | null = prev?.cursor ?? null;
        const lastSynced = opts.full ? null : (prev?.lastSyncedAt ?? null);
        const limit = opts.full || !prev?.lastSyncedAt ? BACKFILL_TIMEOUT_MS : SOURCE_TIMEOUT_MS[source];
```

with:

```ts
        // history: re-pull Shopify from the backfill start on top of the stored rows (no wipe) — used once
        // after "Read all orders" is granted, so the cohort view sees every customer's first order.
        const repull = opts.full || (opts.history === true && source === "shopify");
        let cursor: string | null = repull ? null : (prev?.cursor ?? null);
        const lastSynced = opts.full ? null : (prev?.lastSyncedAt ?? null);
        const limit = repull || !prev?.lastSyncedAt ? BACKFILL_TIMEOUT_MS : SOURCE_TIMEOUT_MS[source];
```

and in the Shopify branch change `syncShopifyOrders(config, opts.full ? null : cursor)` to `syncShopifyOrders(config, cursor)` (cursor is already null when re-pulling). Leave the Amazon branch as it is.

In the `upsertState(... status: "ok" ...)` call, `rowsTotal` currently adds to the previous total unless `full`; keep it that way (a history pull adds the upserted rows, which is acceptable for a counter).

- [ ] **Step 2: Clear the cohort cache after every sync**

At the top of `sync.ts` add:

```ts
import { clearCohortCache } from "./cohorts.js";
```

and in `runBrandSync`, change the `finally` block to:

```ts
  } finally {
    running.delete(brandId);
    clearCohortCache(brandId);
  }
```

(`cohorts.ts` is created in Task 8. Until then this import fails to typecheck; do Task 8 before running tsc here, or create `server/lib/performance/cohorts.ts` now with only `export function clearCohortCache(_brandId: string): void {}` and fill it in Task 8.)

- [ ] **Step 3: Route option**

In `server/routes/performance.ts`, replace the body of `performanceRouter.post("/sync", …)` with:

```ts
performanceRouter.post("/sync", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    if (isSyncRunning(brand.id)) { res.status(202).json({ started: false, running: true }); return; }
    const full = req.query.full === "1";
    const history = !full && req.query.history === "1";
    if (full) await clearBrandData(brand.id);
    void runBrandSync(brand.id, brand.name, { full, history });
    res.status(202).json({ started: true, running: true, full, history });
  } catch (err) { fail(res, err); }
});
```

and update the doc line at the top of the file:

```ts
 *   POST /api/performance/sync?brandId=[&full=1|&history=1] → 202 { started }  run a sync now (full = wipe + backfill; history = re-pull Shopify orders from the backfill start without wiping)
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: exit 0 (with the `cohorts.ts` stub from Step 2 if Task 8 isn't done yet).

- [ ] **Step 5: Commit** (only if Marcus asked)

```bash
git add server/lib/performance/sync.ts server/routes/performance.ts server/lib/performance/cohorts.ts
git commit -m "feat(performance): history re-pull of Shopify orders without wiping"
```

---

### Task 7: Shared cohort math

**Files:**
- Create: `shared/performance/cohorts.ts`
- Test: `shared/performance/cohorts.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// shared/performance/cohorts.test.ts
import { describe, expect, it } from "vitest";
import {
  MULTI_GROUP, cohortEndMs, curve, eligible, groupSummary, selectCohorts, tableRow,
  type CohortGroupCell, type CohortResponse, type CohortRow,
} from "./cohorts";

const TZ = "UTC";
const NOW = Date.UTC(2026, 3, 1); // 1 Apr 2026

const cell = (customers: number, gp: number[], steps: number[], netSales = 0, estimatedNetSales = 0): CohortGroupCell => ({
  customers,
  gp: { "0": gp[0], "30": gp[1], "60": gp[2], "90": gp[3], "180": gp[4], "365": gp[5] },
  steps, netSales, estimatedNetSales,
});

const JAN: CohortRow = {
  month: "2025-01", spend: 1000, customers: 10,
  byGroup: {
    GGK: cell(6, [120, 120, 180, 240, 360, 600], [120, 180, 240, 300, 360, 420, 480, 540, 600, 600, 600, 600], 2000, 500),
    [MULTI_GROUP]: cell(4, [160, 240, 320, 400, 440, 520], [240, 320, 400, 400, 440, 460, 480, 500, 510, 515, 520, 520], 1500, 0),
  },
};
const FEB: CohortRow = {
  month: "2025-02", spend: 600, customers: 4,
  byGroup: { GGK: cell(4, [80, 80, 120, 160, 240, 400], [80, 120, 160, 200, 240, 280, 320, 360, 400, 400, 400, 400], 1000, 0) },
};
const RES: CohortResponse = {
  currency: "CAD", timezone: TZ, nowMs: NOW, history: { from: "2025-01-01T00:00:00.000Z", fullHistory: true },
  marginsSet: true, excludedNoCustomer: 0,
  groups: [{ key: "GGK", label: "GGK only" }, { key: MULTI_GROUP, label: "Both" }],
  cohorts: [JAN, FEB],
};

describe("eligibility", () => {
  it("a cohort month ends at the start of the next month", () => {
    expect(cohortEndMs("2025-12", TZ)).toBe(Date.UTC(2026, 0, 1));
    expect(cohortEndMs("2025-01", TZ)).toBe(Date.UTC(2025, 1, 1));
  });
  it("is eligible for day N once month end + N days has passed", () => {
    expect(eligible("2025-12", 90, NOW, TZ)).toBe(true);   // 1 Jan + 90 d = 1 Apr
    expect(eligible("2025-12", 180, NOW, TZ)).toBe(false);
    expect(eligible("2025-02", 365, NOW, TZ)).toBe(true);  // 1 Mar 2025 + 365 d = 1 Mar 2026
  });
});

describe("selectCohorts", () => {
  it("keeps the last N calendar months up to now, or all when null", () => {
    const rows = [{ ...JAN, month: "2025-10" }, { ...JAN, month: "2026-01" }, { ...JAN, month: "2026-03" }];
    expect(selectCohorts(rows, 4, NOW, TZ).map((r) => r.month)).toEqual(["2026-01", "2026-03"]); // Jan–Apr 2026
    expect(selectCohorts(rows, 3, NOW, TZ).map((r) => r.month)).toEqual(["2026-03"]);            // Feb–Apr 2026
    expect(selectCohorts(rows, null, NOW, TZ)).toHaveLength(3);
  });
});

describe("groupSummary", () => {
  it("weights LTV:CAC by cohort size against each cohort's country CAC", () => {
    const s = groupSummary([JAN, FEB], "GGK", 365, NOW, TZ);
    expect(s.customers).toBe(10);
    expect(s.gpPerCustomer["365"]).toBe(100);           // (600 + 400) / 10
    expect(s.ltvCac).toBeCloseTo(1000 / 1200, 6);        // CAC Jan 100, Feb 150 → 6×100 + 4×150
    expect(s.months).toEqual(["2025-01", "2025-02"]);
  });
  it("finds the payback step where GP per customer reaches CAC", () => {
    const s = groupSummary([JAN, FEB], MULTI_GROUP, 365, NOW, TZ);
    expect(s.payback).toBe(3);                           // Jan only: steps ÷ 4 customers = 60, 80, 100 → reaches CAC 100 at step 3
    expect(groupSummary([JAN, FEB], "GGK", 365, NOW, TZ).payback).toBeNull(); // never reaches 120
  });
  it("merges all groups when key is null and reports the estimated share", () => {
    const s = groupSummary([JAN, FEB], null, 365, NOW, TZ);
    expect(s.customers).toBe(14);
    expect(s.estimatedShare).toBeCloseTo(500 / 4500, 6);
    expect(s.ltvCac).toBeCloseTo((600 + 520 + 400) / 1600, 6); // all groups: Σ GP / Σ spend
  });
  it("leaves zero-spend cohorts out of LTV:CAC but not out of GP per customer", () => {
    const MAR: CohortRow = { month: "2025-03", spend: 0, customers: 2, byGroup: { GGK: cell(2, [0, 0, 0, 0, 0, 200], new Array(12).fill(0)) } };
    const s = groupSummary([JAN, FEB, MAR], "GGK", 365, NOW, TZ);
    expect(s.gpPerCustomer["365"]).toBeCloseTo(1200 / 12, 6);
    expect(s.ltvCac).toBeCloseTo(1000 / 1200, 6);
  });
  it("returns nulls for a milestone no cohort has reached", () => {
    const young: CohortRow = { ...FEB, month: "2026-03" };
    const s = groupSummary([young], "GGK", 90, NOW, TZ);
    expect(s.ltvCac).toBeNull();
    expect(s.gpPerCustomer["90"]).toBeNull();
    expect(s.months).toEqual([]);
  });
});

describe("curve and table", () => {
  it("curve gives GP per customer at day 0 and every 30 days, with the blended CAC", () => {
    const c = curve([JAN, FEB], "GGK", NOW, TZ);
    expect(c.points[0]).toEqual({ day: 0, value: 20 });          // (120 + 80) / 10
    expect(c.points[1]).toEqual({ day: 30, value: 20 });         // steps[0]: (120 + 80) / 10
    expect(c.points).toHaveLength(13);
    expect(c.cac).toBeCloseTo(1600 / 14, 6);
  });
  it("table row gives CAC and LTV:CAC per milestone for one cohort", () => {
    const r = tableRow(JAN, "GGK", NOW, TZ);
    expect(r.customers).toBe(6);
    expect(r.cac).toBe(100);
    expect(r.ratios["365"]).toBeCloseTo(600 / 600, 6);
    expect(r.ratios["0"]).toBeCloseTo(120 / 600, 6);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm vitest run shared/performance/cohorts.test.ts`
Expected: FAIL, cannot resolve `./cohorts`.

- [ ] **Step 3: Implement**

```ts
// shared/performance/cohorts.ts
/**
 * Offer economics — pure cohort math shared by server and client.
 *
 * The server (server/lib/performance/cohorts.ts) returns, per cohort month and front-end group,
 * raw sums: customers, gross profit up to day N, gross profit at every 30-day step, net sales.
 * Everything that depends on "now" or on a UI choice happens here:
 *   - eligibility: a cohort counts toward day N only once its month end + N days has passed
 *   - weighting: LTV:CAC = Σ GP ÷ Σ (customers × that cohort's country CAC); zero-spend cohorts are
 *     left out of the ratio (no CAC) but stay in GP per customer
 *   - payback: first 30-day step where GP per customer ≥ CAC over the cohorts eligible for it
 * Spec: docs/superpowers/specs/2026-11-26-offer-economics-cohort-ltv-design.md
 */
import { ymdOf, ymdStart } from "./engine";

export const MILESTONES = [0, 30, 60, 90, 180, 365] as const;
export type Milestone = (typeof MILESTONES)[number];
export const STEP_DAYS = 30;
export const STEPS = 12;
/** Group key for customers whose first order holds two or more product lines. */
export const MULTI_GROUP = "MULTI";
const DAY_MS = 86_400_000;

export interface CohortGroupCell {
  customers: number;
  /** Σ gross profit of the group's customers up to day N after their first order (keys "0", "30", …) */
  gp: Record<string, number>;
  /** Σ gross profit up to day 30·k, k = 1…12 */
  steps: number[];
  netSales: number;
  /** net sales whose cost of goods came from a fallback margin */
  estimatedNetSales: number;
}
export interface CohortRow {
  /** "YYYY-MM" in the shop's time zone */
  month: string;
  /** ad spend in the selected country (or all) during that month */
  spend: number;
  /** all cohort members of that month in the selection (all groups) */
  customers: number;
  byGroup: Record<string, CohortGroupCell>;
}
export interface CohortResponse {
  currency: string;
  timezone: string;
  nowMs: number;
  history: { from: string | null; fullHistory: boolean };
  marginsSet: boolean;
  excludedNoCustomer: number;
  groups: Array<{ key: string; label: string }>;
  cohorts: CohortRow[];
}

/** Start of the month after "YYYY-MM", in `tz`. */
export function cohortEndMs(month: string, tz: string | undefined): number {
  const [y, m] = month.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return ymdStart(`${ny}-${String(nm).padStart(2, "0")}-01`, tz) ?? Date.UTC(ny, nm - 1, 1);
}

export function eligible(month: string, days: number, nowMs: number, tz: string | undefined): boolean {
  return cohortEndMs(month, tz) + days * DAY_MS <= nowMs;
}

function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** The last `months` calendar months up to and including the current one; all rows when null. Sorted by month. */
export function selectCohorts(rows: CohortRow[], months: number | null, nowMs: number, tz: string | undefined): CohortRow[] {
  const sorted = [...rows].sort((a, b) => a.month.localeCompare(b.month));
  if (months == null) return sorted;
  const from = addMonths(ymdOf(nowMs, tz).slice(0, 7), -(months - 1));
  return sorted.filter((r) => r.month >= from);
}

/** Country CAC of a cohort; null when there was no spend or no customer. */
export function cohortCac(row: CohortRow): number | null {
  return row.spend > 0 && row.customers > 0 ? row.spend / row.customers : null;
}

/** The group's cell, or all groups merged when key is null; undefined when the group has no customers that month. */
function cellOf(row: CohortRow, key: string | null): CohortGroupCell | undefined {
  if (key != null) return row.byGroup[key];
  const cells = Object.values(row.byGroup);
  if (!cells.length) return undefined;
  const gp: Record<string, number> = {};
  for (const m of MILESTONES) gp[String(m)] = cells.reduce((s, c) => s + (c.gp[String(m)] ?? 0), 0);
  return {
    customers: cells.reduce((s, c) => s + c.customers, 0),
    gp,
    steps: Array.from({ length: STEPS }, (_, i) => cells.reduce((s, c) => s + (c.steps[i] ?? 0), 0)),
    netSales: cells.reduce((s, c) => s + c.netSales, 0),
    estimatedNetSales: cells.reduce((s, c) => s + c.estimatedNetSales, 0),
  };
}

export interface GroupSummary {
  key: string | null;
  customers: number;
  /** LTV:CAC at the chosen milestone over eligible cohorts with spend; null when none */
  ltvCac: number | null;
  /** GP per customer at each milestone over eligible cohorts; null when none */
  gpPerCustomer: Record<string, number | null>;
  /** first 30-day step (1…12) where GP per customer reaches CAC; null = not within the data */
  payback: number | null;
  estimatedShare: number | null;
  /** cohort months that feed the chosen milestone */
  months: string[];
}

export function groupSummary(rows: CohortRow[], key: string | null, milestone: Milestone, nowMs: number, tz: string | undefined): GroupSummary {
  let customers = 0, net = 0, est = 0;
  for (const r of rows) { const c = cellOf(r, key); if (c) { customers += c.customers; net += c.netSales; est += c.estimatedNetSales; } }

  const gpPerCustomer: Record<string, number | null> = {};
  for (const m of MILESTONES) {
    let gp = 0, n = 0;
    for (const r of rows) { const c = cellOf(r, key); if (c && eligible(r.month, m, nowMs, tz)) { gp += c.gp[String(m)] ?? 0; n += c.customers; } }
    gpPerCustomer[String(m)] = n > 0 ? gp / n : null;
  }

  let gpN = 0, costN = 0;
  const months: string[] = [];
  for (const r of rows) {
    const c = cellOf(r, key);
    if (!c || !eligible(r.month, milestone, nowMs, tz)) continue;
    months.push(r.month);
    const cac = cohortCac(r);
    if (cac == null) continue;
    gpN += c.gp[String(milestone)] ?? 0; costN += c.customers * cac;
  }

  let payback: number | null = null;
  for (let k = 1; k <= STEPS && payback == null; k++) {
    let gp = 0, n = 0, cost = 0;
    for (const r of rows) {
      const c = cellOf(r, key), cac = cohortCac(r);
      if (!c || cac == null || !eligible(r.month, k * STEP_DAYS, nowMs, tz)) continue;
      gp += c.steps[k - 1] ?? 0; n += c.customers; cost += c.customers * cac;
    }
    if (n > 0 && gp / n >= cost / n) payback = k;
  }

  return { key, customers, ltvCac: costN > 0 ? gpN / costN : null, gpPerCustomer, payback, estimatedShare: net > 0 ? est / net : null, months };
}

export interface CurvePoint { day: number; value: number | null }

/** GP per customer at day 0 and every 30 days (eligible cohorts only), plus the blended CAC of the rows. */
export function curve(rows: CohortRow[], key: string | null, nowMs: number, tz: string | undefined): { points: CurvePoint[]; cac: number | null } {
  const at = (day: number, pick: (c: CohortGroupCell) => number): CurvePoint => {
    let gp = 0, n = 0;
    for (const r of rows) { const c = cellOf(r, key); if (c && eligible(r.month, day, nowMs, tz)) { gp += pick(c); n += c.customers; } }
    return { day, value: n > 0 ? gp / n : null };
  };
  const points = [at(0, (c) => c.gp["0"] ?? 0)];
  for (let k = 1; k <= STEPS; k++) points.push(at(k * STEP_DAYS, (c) => c.steps[k - 1] ?? 0));
  let spend = 0, n = 0;
  for (const r of rows) if (r.spend > 0) { spend += r.spend; n += r.customers; }
  return { points, cac: n > 0 ? spend / n : null };
}

export interface TableRow { month: string; customers: number; cac: number | null; ratios: Record<string, number | null> }

/** One cohort month: customers of the group, the country CAC, LTV:CAC per milestone (null = not eligible / no CAC). */
export function tableRow(row: CohortRow, key: string | null, nowMs: number, tz: string | undefined): TableRow {
  const c = cellOf(row, key), cac = cohortCac(row);
  const ratios: Record<string, number | null> = {};
  for (const m of MILESTONES) {
    ratios[String(m)] = c && c.customers > 0 && cac != null && eligible(row.month, m, nowMs, tz) ? (c.gp[String(m)] ?? 0) / (c.customers * cac) : null;
  }
  return { month: row.month, customers: c?.customers ?? 0, cac, ratios };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm vitest run shared/performance/cohorts.test.ts`
Expected: PASS (10 tests). If `curve` day-0 or `ltvCac` numbers differ, re-derive by hand from the fixture before changing code; the fixture numbers in the test comments are the source of truth.

- [ ] **Step 5: Commit** (only if Marcus asked)

```bash
git add shared/performance/cohorts.ts shared/performance/cohorts.test.ts
git commit -m "feat(performance): shared cohort math for offer economics"
```

---

### Task 8: Server cohort report, cache and route

**Files:**
- Create (or fill the stub from Task 6): `server/lib/performance/cohorts.ts`
- Modify: `server/routes/performance.ts`

- [ ] **Step 1: Implement the report**

```ts
// server/lib/performance/cohorts.ts
/**
 * Offer economics: per cohort month × front-end group sums for the cohort view, in one SQL pass.
 *   member  = customer whose first Shopify order is in the synced history (no hidden earlier orders)
 *   group   = product lines in that first order: one → that line, two+ → MULTI, none → OTH
 *   GP      = (subtotal − refunded net) − cost of goods; cost = unit_cost × qty, else line net × (1 − fallback margin)
 * Shared math (eligibility, weighting, payback): shared/performance/cohorts.ts.
 * Cached per brand + region until the next sync or config save.
 */
import { sql } from "drizzle-orm";
import { db } from "../db.js";
import { OTHER_PRODUCT } from "../../../shared/performance/engine.js";
import { MILESTONES, MULTI_GROUP, STEPS, STEP_DAYS, type CohortResponse, type CohortRow } from "../../../shared/performance/cohorts.js";
import { backfillStart } from "./time.js";
import type { PerformanceClientConfig } from "./config.js";

const cache = new Map<string, { at: number; value: CohortResponse }>();
const TTL_MS = 30 * 60_000;

export function clearCohortCache(brandId: string): void {
  for (const k of Array.from(cache.keys())) if (k.startsWith(`${brandId}|`)) cache.delete(k);
}

export async function cohortReport(config: PerformanceClientConfig, region: string | null): Promise<CohortResponse> {
  const key = `${config.brandId}|${region ?? "all"}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const b = config.brandId;
  const tz = config.shopTimezone ?? "UTC";
  const other = config.otherFallbackMargin ?? 0;
  const regionFilter = region ? sql`AND f.region = ${region}` : sql``;
  const marginRows = config.productLines.length
    ? sql`VALUES ${sql.join(config.productLines.map((l) => sql`(${l.key}::text, ${l.fallbackMargin}::numeric)`), sql`, `)}`
    : sql`SELECT NULL::text, NULL::numeric WHERE FALSE`;
  const gpCols = sql.raw(MILESTONES.map((m) => `SUM(gp) FILTER (WHERE age <= ${m})::float8 AS d${m}`).join(", "));
  const stepCols = sql.raw(`ARRAY[${Array.from({ length: STEPS }, (_, i) => `COALESCE(SUM(gp) FILTER (WHERE age <= ${(i + 1) * STEP_DAYS}), 0)`).join(", ")}]::float8[] AS steps`);

  const rows = await db.execute<Record<string, unknown> & { cohort: string; grp: string; customers: number; steps: number[]; net_sales: number; est_sales: number }>(sql`
    WITH o AS (
      SELECT id, customer_key, created_at, region, COALESCE(subtotal_price, total_price) - refunded_net AS net_sales
      FROM performance_orders
      WHERE brand_id = ${b} AND channel = 'shopify' AND cancelled = FALSE AND test = FALSE AND customer_key IS NOT NULL
    ), first AS (
      SELECT DISTINCT ON (customer_key) customer_key, id AS first_id, created_at AS first_at, region
      FROM o ORDER BY customer_key, created_at, id
    ), members AS (
      SELECT f.* FROM first f
      LEFT JOIN performance_customers c ON c.brand_id = ${b} AND c.customer_key = f.customer_key
      WHERE COALESCE(c.hidden_orders, 0) = 0 ${regionFilter}
    ), grp AS (
      SELECT m.customer_key,
             COUNT(DISTINCT l.product_line) FILTER (WHERE l.product_line <> ${OTHER_PRODUCT.key}) AS n,
             MAX(l.product_line) FILTER (WHERE l.product_line <> ${OTHER_PRODUCT.key}) AS one
      FROM members m LEFT JOIN performance_order_lines l ON l.order_id = m.first_id
      GROUP BY m.customer_key
    ), margins(pl, m) AS (${marginRows}),
    order_cost AS (
      SELECT l.order_id,
             SUM(CASE WHEN l.unit_cost IS NOT NULL THEN l.unit_cost * l.quantity ELSE l.net * (1 - COALESCE(mg.m, ${other}::numeric)) END) AS cogs,
             COALESCE(SUM(l.net) FILTER (WHERE l.unit_cost IS NULL), 0) AS est_net,
             SUM(l.net) AS line_net
      FROM performance_order_lines l LEFT JOIN margins mg ON mg.pl = l.product_line
      WHERE l.brand_id = ${b}
      GROUP BY l.order_id
    ), per_order AS (
      SELECT m.customer_key,
             to_char(m.first_at AT TIME ZONE ${tz}, 'YYYY-MM') AS cohort,
             CASE WHEN g.n = 0 THEN ${OTHER_PRODUCT.key} WHEN g.n = 1 THEN g.one ELSE ${MULTI_GROUP} END AS grp,
             EXTRACT(EPOCH FROM (o.created_at - m.first_at)) / 86400.0 AS age,
             o.net_sales - COALESCE(oc.cogs, o.net_sales * (1 - ${other}::numeric)) AS gp,
             o.net_sales,
             CASE WHEN COALESCE(oc.line_net, 0) > 0 THEN o.net_sales * oc.est_net / oc.line_net ELSE o.net_sales END AS est_sales
      FROM members m
      JOIN grp g USING (customer_key)
      JOIN o ON o.customer_key = m.customer_key
      LEFT JOIN order_cost oc ON oc.order_id = o.id
    )
    SELECT cohort, grp, COUNT(DISTINCT customer_key)::int AS customers, ${gpCols}, ${stepCols},
           SUM(net_sales)::float8 AS net_sales, SUM(est_sales)::float8 AS est_sales
    FROM per_order GROUP BY 1, 2
  `);

  const spendRows = await db.execute<{ month: string; spend: number }>(sql`
    SELECT to_char(hour AT TIME ZONE ${tz}, 'YYYY-MM') AS month, SUM(spend)::float8 AS spend
    FROM performance_spend_hours
    WHERE brand_id = ${b} ${region ? sql`AND region = ${region}` : sql``}
    GROUP BY 1
  `);
  const [meta] = (await db.execute<{ first: string | null; no_customer: number }>(sql`
    SELECT MIN(created_at)::text AS first,
           (COUNT(*) FILTER (WHERE customer_key IS NULL AND cancelled = FALSE AND test = FALSE))::int AS no_customer
    FROM performance_orders WHERE brand_id = ${b} AND channel = 'shopify'
  `)).rows;

  const spendBy = new Map(spendRows.rows.map((r) => [r.month, Number(r.spend)]));
  const byMonth = new Map<string, CohortRow>();
  for (const r of rows.rows) {
    const row = byMonth.get(r.cohort) ?? { month: r.cohort, spend: spendBy.get(r.cohort) ?? 0, customers: 0, byGroup: {} };
    const gp: Record<string, number> = {};
    for (const m of MILESTONES) gp[String(m)] = Number(r[`d${m}`] ?? 0);
    row.byGroup[r.grp] = { customers: Number(r.customers), gp, steps: (r.steps ?? []).map(Number), netSales: Number(r.net_sales ?? 0), estimatedNetSales: Number(r.est_sales ?? 0) };
    row.customers += Number(r.customers);
    byMonth.set(r.cohort, row);
  }

  const groups = [
    ...config.productLines.map((l) => ({ key: l.key, label: `${l.label} only` })),
    { key: MULTI_GROUP, label: config.productLines.length === 2 ? "Both" : "Multiple" },
    { key: OTHER_PRODUCT.key, label: "Other" },
  ];
  const first = meta?.first ? new Date(meta.first) : null;
  const value: CohortResponse = {
    currency: config.shopCurrency ?? "EUR",
    timezone: tz,
    nowMs: Date.now(),
    history: { from: first ? first.toISOString() : null, fullHistory: first != null && first.getTime() <= backfillStart().getTime() + 3 * 86_400_000 },
    marginsSet: config.otherFallbackMargin != null && config.productLines.every((l) => l.fallbackMargin != null),
    excludedNoCustomer: Number(meta?.no_customer ?? 0),
    groups,
    cohorts: Array.from(byMonth.values()).sort((a, b2) => a.month.localeCompare(b2.month)),
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
```

- [ ] **Step 2: Add the route and clear the cache on config save**

In `server/routes/performance.ts` add the import:

```ts
import { clearCohortCache, cohortReport } from "../lib/performance/cohorts.js";
```

add the doc line at the top:

```ts
 *   GET  /api/performance/cohorts?brandId=&region=CA|US|OTH|all → CohortResponse  offer economics (cohort LTV vs CAC)
```

in the `PUT /config` handler, directly after `await saveClientConfig(brand.id, patch);` add:

```ts
    clearCohortCache(brand.id);
```

and after the `GET /hours` route add:

```ts
performanceRouter.get("/cohorts", async (req, res) => {
  try {
    const brand = await loadBrand(req, res); if (!brand) return;
    const config = await getClientConfig(brand.id, brand.name);
    if (config.dataSource !== "live") { res.status(400).json({ error: "Offer economics needs live data (connect Shopify first)" }); return; }
    const r = typeof req.query.region === "string" ? req.query.region : "all";
    const region = r === "all" ? null : r;
    const t = Date.now();
    const report = await cohortReport(config, region);
    if (Date.now() - t > 3000) console.warn(`[performance] cohorts for ${brand.name} took ${Date.now() - t} ms`);
    res.json(report);
  } catch (err) { fail(res, err); }
});
```

- [ ] **Step 3: Typecheck and tests**

Run: `npx tsc --noEmit -p . && pnpm test`
Expected: exit 0, all green.

- [ ] **Step 4: Call it against live data**

In the Chrome console on http://localhost:3000 (signed in):

```js
const t = performance.now(); const r = await fetch('/api/performance/cohorts?brandId=ab822b37-f5ad-4d52-89ed-7b0f4f605918&region=CA').then(x => x.json()); ({ ms: Math.round(performance.now() - t), months: r.cohorts.map(c => c.month), groups: r.groups, history: r.history, marginsSet: r.marginsSet, last: r.cohorts.at(-1) })
```

Expected (before the history pull in Task 12): cohorts from 2026-09 to 2026-11, `history.fullHistory: false`, `marginsSet: false`, group keys `GGKSINGLEBUN`, `LAUNDRY`, `MULTI`, `OTH`. Note the `ms` value; a second call should return in a few ms (cache).

- [ ] **Step 5: Commit** (only if Marcus asked)

```bash
git add server/lib/performance/cohorts.ts server/routes/performance.ts
git commit -m "feat(performance): cohort report endpoint for offer economics"
```

---

### Task 9: Client API and the margin fields in Data sources

**Files:**
- Modify: `client/src/lib/api.ts` (performance section, ~line 2530–2650)
- Modify: `client/src/components/PerformanceSourcesPanel.tsx`

- [ ] **Step 1: API types and calls**

In `client/src/lib/api.ts`:

Replace

```ts
export type PerformanceProductLineDef = { key: string; label: string; include: string[]; exclude: string[]; campaigns: string[] };
```

with

```ts
export type PerformanceProductLineDef = { key: string; label: string; include: string[]; exclude: string[]; campaigns: string[]; fallbackMargin: number | null };
```

In `PerformanceConfig`, after `productLines: PerformanceProductLineDef[];` add:

```ts
  /** fallback gross margin (fraction) for line items in no product line; null = not set */
  otherFallbackMargin: number | null;
```

In `PerformanceConfigPatch`, replace the `productLines` member with:

```ts
  productLines: Array<{ label: string; include: string[]; exclude: string[]; campaigns: string[]; fallbackMargin: number | null }> | null;
  otherFallbackMargin: number | null;
```

Replace `startPerformanceSync` with:

```ts
export function startPerformanceSync(brandId: string, full = false, history = false): Promise<{ started: boolean; running: boolean }> {
  const flag = full ? "&full=1" : history ? "&history=1" : "";
  return post(`/api/performance/sync?brandId=${encodeURIComponent(brandId)}${flag}`, {});
}
```

After `getPerformanceHours` add:

```ts
import type { CohortResponse as PerformanceCohorts } from "@shared/performance/cohorts";
export type { PerformanceCohorts };

/** Offer economics: cohort sums per month and front-end group (region null = all countries). */
export function getPerformanceCohorts(brandId: string, region: string | null): Promise<PerformanceCohorts> {
  const q = new URLSearchParams({ brandId, region: region ?? "all" });
  return get(`/api/performance/cohorts?${q.toString()}`);
}
```

(If the linter rejects an `import` in the middle of the file, move that `import type` line up next to `import type { Dataset as PerformanceDataset } from "@shared/performance/engine";`.)

- [ ] **Step 2: `margin:` in the product line text**

In `PerformanceSourcesPanel.tsx`, replace `parseProductLinesText` and `productLinesText` with:

```ts
/**
 * One product line per row: "Label = products: kw, -excluded kw | campaigns: kw | margin: 75%" ⇄ [{label, include, exclude, campaigns, fallbackMargin}].
 * A product keyword starting with "-" excludes; margin is the fallback gross margin for line items without a Shopify cost. The server validates.
 */
function parseProductLinesText(text: string): Array<{ label: string; include: string[]; exclude: string[]; campaigns: string[]; fallbackMargin: number | null }> {
  return text.split(/\n+/).map((s) => s.trim()).filter(Boolean).map((row) => {
    const eq = row.indexOf("=");
    const label = (eq >= 0 ? row.slice(0, eq) : row).trim();
    const include: string[] = [], exclude: string[] = [], campaigns: string[] = [];
    let fallbackMargin: number | null = null;
    for (const part of (eq >= 0 ? row.slice(eq + 1) : "").split("|")) {
      const m = part.trim().match(/^(products?|campaigns?|margin)\s*:\s*(.*)$/i);
      if (!m) continue;
      if (/^margin/i.test(m[1])) { const v = parseFloat(m[2]); fallbackMargin = Number.isFinite(v) ? v / 100 : null; continue; }
      const list = m[2].split(",").map((k) => k.trim()).filter(Boolean);
      if (/^campaign/i.test(m[1])) campaigns.push(...list);
      else for (const k of list) (k.startsWith("-") ? exclude : include).push(k.replace(/^-\s*/, ""));
    }
    return { label, include, exclude, campaigns, fallbackMargin };
  });
}
function productLinesText(list: PerformanceProductLineDef[]): string {
  return list.map((l) => {
    const products = [...l.include, ...l.exclude.map((k) => `-${k}`)];
    const parts = [];
    if (products.length) parts.push(`products: ${products.join(", ")}`);
    if (l.campaigns.length) parts.push(`campaigns: ${l.campaigns.join(", ")}`);
    if (l.fallbackMargin != null) parts.push(`margin: ${Math.round(l.fallbackMargin * 1000) / 10}%`);
    return `${l.label} = ${parts.join(" | ")}`;
  }).join("\n");
}
```

- [ ] **Step 3: The "Other" margin field**

In the `useState(() => ({ … }))` form initialiser, after `productLines: productLinesText(config.productLines),` add:

```ts
    otherMargin: config.otherFallbackMargin == null ? "" : String(Math.round(config.otherFallbackMargin * 1000) / 10),
```

In the `setForm((f) => ({ ...f, … }))` resync line (~line 130), after `productLines: productLinesText(config.productLines),` add:

```ts
 otherMargin: config.otherFallbackMargin == null ? "" : String(Math.round(config.otherFallbackMargin * 1000) / 10),
```

In the patch builder (~line 174), after the `productLines:` entry add:

```ts
      otherFallbackMargin: form.otherMargin.trim() === "" ? null : Number(form.otherMargin.replace("%", "").trim()) / 100,
```

Replace the product lines label and textarea placeholder (~line 360–361) and add the Other margin input after the textarea's help paragraph:

```tsx
              <label htmlFor="productLines" className={label}>Product lines = one per row: Label = products: keyword, -excluded | campaigns: keyword | margin: 75%</label>
              <textarea id="productLines" className={`${input} min-h-[64px]`} rows={3} value={form.productLines} onChange={set("productLines")} placeholder={"GGK & single bundle products = products: -laundry, -durga, -protection | campaigns: ggk | margin: 75%\nLaundry = products: laundry, durga | campaigns: laundry | margin: 70%"} />
```

and directly after that block's closing `</p>`:

```tsx
              <div className="mt-2 flex items-center gap-2">
                <label htmlFor="otherMargin" className={label}>Fallback margin for Other (%)</label>
                <input id="otherMargin" className={`${input} w-24`} inputMode="decimal" value={form.otherMargin} onChange={set("otherMargin")} placeholder="60" />
                <span className="text-[10px] text-white/30 font-mono">margin: = gross margin used for line items without a Shopify "Cost per item" (offer economics only)</span>
              </div>
```

- [ ] **Step 4: "Pull full order history" button**

Change `syncNow` to:

```ts
  const syncNow = async (full: boolean, history = false) => {
    if (!(await save())) return;
    await startPerformanceSync(brandId, full, history);
    onSyncStarted();
  };
```

and after the "Full re-sync" button add:

```tsx
        <button type="button" className={btnGhost} onClick={() => void syncNow(false, true)} disabled={running || saving} title="Re-pull every Shopify order since 1 Jan last year on top of the stored data (needs Read all orders). The dashboard stays usable.">Pull full order history</button>
```

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: exit 0.

- [ ] **Step 6: Check in the browser**

Open http://localhost:3000/workspace/performance → Data sources → Advanced. Expected: the product lines textarea shows the two lines without `margin:`, the "Fallback margin for Other (%)" field is empty, and a "Pull full order history" button sits next to "Full re-sync". Do not save yet (Marcus provides the margins in Task 12).

- [ ] **Step 7: Commit** (only if Marcus asked)

```bash
git add client/src/lib/api.ts client/src/components/PerformanceSourcesPanel.tsx
git commit -m "feat(performance): fallback margins and history pull in Data sources"
```

---

### Task 10: The Offer economics view

**Files:**
- Create: `client/src/components/OfferEconomicsView.tsx`

- [ ] **Step 1: Write the component**

```tsx
// client/src/components/OfferEconomicsView.tsx
/**
 * Offer economics — cohort gross-profit LTV vs the country CAC, per front-end group (layout "scorecards first").
 *   cards: LTV:CAC at the milestone, customers, GP per customer at 90 / 365 days, payback, estimated share
 *   reference row: NCPA per offer from the Daily dataset (same numbers as "By product line")
 *   curve: GP per customer by day since first order, one line per group, dashed CAC line
 *   table: cohort months × LTV:CAC per milestone, filterable by group
 * Math: shared/performance/cohorts.ts. Data: GET /api/performance/cohorts.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getPerformanceCohorts, type PerformanceCohorts } from "@/lib/api";
import { MILESTONES, cohortEndMs, curve, groupSummary, selectCohorts, tableRow, type Milestone } from "@shared/performance/cohorts";
import { aggProduct, money, num, ratio, pct, ymdStart, type Dataset, type RegionKey } from "@shared/performance/engine";

/** Fixed categorical order (validated on #0D0F12): colour follows the group's slot, never its rank. */
const GROUP_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300"];
const MONTH_CHOICES: Array<{ v: number | null; label: string }> = [{ v: 3, label: "3 months" }, { v: 6, label: "6 months" }, { v: 12, label: "12 months" }, { v: null, label: "All" }];
const PICKABLE: Milestone[] = [90, 180, 365];

export default function OfferEconomicsView({ brandId, region, currency, tz, data, productLines }: {
  brandId: string;
  region: RegionKey | null;
  currency: string;
  tz: string | undefined;
  /** the Daily dataset (for the NCPA reference row); null while loading */
  data: Dataset | null;
  productLines: Array<{ key: string; label: string }>;
}) {
  const [res, setRes] = useState<PerformanceCohorts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [months, setMonths] = useState<number | null>(12);
  const [milestone, setMilestone] = useState<Milestone>(365);
  const [tableGroup, setTableGroup] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    getPerformanceCohorts(brandId, region)
      .then((r) => { if (!cancelled) setRes(r); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [brandId, region]);

  const rows = useMemo(() => (res ? selectCohorts(res.cohorts, months, res.nowMs, tz) : []), [res, months, tz]);
  // Default milestone = the largest one some selected cohort has reached.
  const reachable = useMemo(() => new Set(PICKABLE.filter((m) => res && rows.some((r) => groupSummary([r], null, m, res.nowMs, tz).months.length > 0))), [rows, res, tz]);
  useEffect(() => { if (res && !reachable.has(milestone)) { const best = [...PICKABLE].reverse().find((m) => reachable.has(m)); if (best) setMilestone(best); } }, [reachable, milestone, res]);

  if (error) return <div className="flex items-center gap-2 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs font-mono text-rose-300"><AlertTriangle size={13} /> {error}</div>;
  if (!res) return <div className="flex items-center gap-2 text-white/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading cohorts…</div>;

  const totalCustomers = rows.reduce((s, r) => s + r.customers, 0);
  const visibleGroups = res.groups
    .map((g, i) => ({ ...g, color: GROUP_COLORS[i] ?? "#7d858f", summary: groupSummary(rows, g.key, milestone, res.nowMs, tz) }))
    .filter((g) => g.summary.customers > 0 && (g.key !== "OTH" || g.summary.customers / Math.max(1, totalCustomers) >= 0.03));
  const all = groupSummary(rows, null, milestone, res.nowMs, tz);
  const curves = visibleGroups.map((g) => ({ ...g, c: curve(rows, g.key, res.nowMs, tz) }));
  const cac = curve(rows, null, res.nowMs, tz).cac;
  const chartData = curves[0]?.c.points.map((p, i) => {
    const o: Record<string, number | null> = { day: p.day };
    for (const g of curves) o[g.key] = g.c.points[i]?.value ?? null;
    return o;
  }) ?? [];

  // NCPA per offer for the same months, from the Daily dataset (matches "By product line").
  const reference = (() => {
    if (!data || !rows.length) return [];
    const t0 = ymdStart(`${rows[0].month}-01`, tz) ?? 0;
    const t1 = Math.min(cohortEndMs(rows[rows.length - 1].month, tz), data.now);
    return productLines.map((p) => { const s = aggProduct(data, t0, t1, region, p.key); return { ...p, ncpa: s.ncO > 0 ? s.spend / s.ncO : null }; });
  })();

  const gp = (v: number | null | undefined) => (v == null ? "—" : money(v, 0, currency));
  const seg = (active: boolean) => `px-3 py-1.5 rounded-md text-[11px] font-mono ${active ? "bg-cyan-500/15 text-cyan-300 border border-cyan-400/30" : "text-white/45 hover:text-white/75 border border-transparent"}`;

  return (
    <div className="space-y-6">
      {!res.history.fullHistory && (
        <p className="text-[11px] font-mono text-amber-300 inline-flex items-center gap-1.5"><AlertTriangle size={12} /> Only orders since {res.history.from?.slice(0, 10) ?? "—"} are synced: cohorts before that are missing and older customers can look new. Grant "Read all orders", then Data sources → Pull full order history.</p>
      )}
      {!res.marginsSet && (
        <p className="text-[11px] font-mono text-amber-300 inline-flex items-center gap-1.5"><AlertTriangle size={12} /> Set a fallback margin per product line and for Other (Data sources → Advanced) to see gross profit, LTV:CAC and payback.</p>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#0D0F12] p-1">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-white/35">Cohorts</span>
          {MONTH_CHOICES.map((c) => <button key={c.label} type="button" className={seg(months === c.v)} onClick={() => setMonths(c.v)}>{c.label}</button>)}
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#0D0F12] p-1">
          <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-white/35">LTV after</span>
          {PICKABLE.map((m) => <button key={m} type="button" disabled={!reachable.has(m)} className={`${seg(milestone === m)} disabled:opacity-30`} onClick={() => setMilestone(m)}>{m} days</button>)}
        </div>
        {loading && <Loader2 size={12} className="animate-spin text-white/40" />}
        <span className="text-[10px] font-mono text-white/30">{num(totalCustomers)} new customers · CAC {cac == null ? "—" : money(cac, 0, currency)} · {res.excludedNoCustomer ? `${num(res.excludedNoCustomer)} orders without a customer left out · ` : ""}Shopify only</span>
      </div>

      <section className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-4">
        {visibleGroups.map((g) => (
          <div key={g.key} className="rounded-xl border border-white/[0.07] bg-[#0D0F12] p-4">
            <div className="flex items-center gap-2 text-[12px] text-white/80"><span className="w-2 h-2 rounded-full" style={{ background: g.color }} />{g.label}</div>
            <div className="mt-2 text-2xl font-semibold text-white tabular-nums">{res.marginsSet ? ratio(g.summary.ltvCac) : "—"}<span className="ml-2 text-[10px] font-mono font-normal text-white/40">LTV:CAC {milestone} d</span></div>
            <dl className="mt-3 space-y-1 text-[11px] font-mono">
              <div className="flex justify-between"><dt className="text-white/45">New customers</dt><dd className="text-white/80">{num(g.summary.customers)} ({pct(g.summary.customers / Math.max(1, totalCustomers))})</dd></div>
              <div className="flex justify-between"><dt className="text-white/45">GP per customer 90 d</dt><dd className="text-white/80">{res.marginsSet ? gp(g.summary.gpPerCustomer["90"]) : "—"}</dd></div>
              <div className="flex justify-between"><dt className="text-white/45">GP per customer 365 d</dt><dd className="text-white/80">{res.marginsSet ? gp(g.summary.gpPerCustomer["365"]) : "—"}</dd></div>
              <div className="flex justify-between"><dt className="text-white/45">Payback</dt><dd className="text-white/80">{!res.marginsSet ? "—" : g.summary.payback == null ? "not yet" : `month ${g.summary.payback}`}</dd></div>
              <div className="flex justify-between"><dt className="text-white/45">Estimated cost</dt><dd className="text-white/60">{pct(g.summary.estimatedShare)} of net sales</dd></div>
            </dl>
            <p className="mt-2 text-[10px] font-mono text-white/30">{g.summary.months.length ? `cohorts ${g.summary.months[0]} – ${g.summary.months[g.summary.months.length - 1]}` : `no cohort is ${milestone} days old yet`}</p>
          </div>
        ))}
      </section>

      {reference.length > 0 && (
        <p className="text-[11px] font-mono text-white/45">
          Reference, NCPA per offer (Daily view, same months): {reference.map((r, i) => <span key={r.key}>{i > 0 && " · "}{r.label} <span className="text-white/80">{r.ncpa == null ? "—" : money(r.ncpa, 2, currency)}</span></span>)} · country CAC <span className="text-white/80">{cac == null ? "—" : money(cac, 2, currency)}</span>
        </p>
      )}

      {res.marginsSet && chartData.length > 0 && (
        <section className="rounded-xl border border-white/[0.07] bg-[#0D0F12] p-4">
          <div className="flex items-center gap-4 flex-wrap mb-2">
            <h2 className="text-[11px] font-mono uppercase tracking-wide text-cyan-300/70">Gross profit per customer since first order</h2>
            {curves.map((g) => { const last = [...g.c.points].reverse().find((p) => p.value != null); return <span key={g.key} className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/60"><span className="w-3 h-0.5" style={{ background: g.color }} />{g.label} <span className="text-white/85">{last ? `${gp(last.value)} @ ${last.day} d` : "—"}</span></span>; })}
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/60"><span className="w-3 border-t border-dashed border-white/60" />CAC <span className="text-white/85">{cac == null ? "—" : money(cac, 0, currency)}</span></span>
          </div>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 48, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(d) => `${d} d`} stroke="rgba(255,255,255,0.1)" />
                <YAxis tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }} tickFormatter={(v) => money(Number(v), 0, currency)} stroke="rgba(255,255,255,0.1)" width={70} />
                <Tooltip
                  contentStyle={{ background: "#12151a", border: "1px solid rgba(255,255,255,0.1)", fontSize: 11, fontFamily: "ui-monospace, monospace" }}
                  labelFormatter={(d) => `Day ${d} after first order`}
                  formatter={(v: unknown, name: unknown) => [typeof v === "number" ? money(v, 0, currency) : "—", visibleGroups.find((g) => g.key === name)?.label ?? String(name)]}
                />
                {cac != null && <ReferenceLine y={cac} stroke="rgba(255,255,255,0.6)" strokeDasharray="4 4" />}
                {curves.map((g) => <Line key={g.key} dataKey={g.key} stroke={g.color} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <section>
        <div className="flex items-center gap-3 mb-2 flex-wrap">
          <h2 className="text-[11px] font-mono uppercase tracking-wide text-cyan-300/70">Cohorts · LTV:CAC by days since first order</h2>
          <div className="inline-flex items-center gap-1">
            <button type="button" className={seg(tableGroup === null)} onClick={() => setTableGroup(null)}>All groups</button>
            {visibleGroups.map((g) => <button key={g.key} type="button" className={seg(tableGroup === g.key)} onClick={() => setTableGroup(g.key)}>{g.label}</button>)}
          </div>
        </div>
        <div className="rounded-xl border border-white/[0.07] bg-[#0D0F12] overflow-x-auto scrollbar-thin">
          <table className="w-full text-[12px] tabular-nums">
            <thead>
              <tr className="text-[10px] font-mono uppercase tracking-wider text-white/35">
                <th className="text-left font-normal px-4 py-3">Cohort</th>
                <th className="text-right font-normal px-3 py-3">New</th>
                <th className="text-right font-normal px-3 py-3">CAC</th>
                {MILESTONES.map((m) => <th key={m} className="text-right font-normal px-3 py-3">{m} d</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {[...rows].reverse().map((r) => {
                const t = tableRow(r, tableGroup, res.nowMs, tz);
                return (
                  <tr key={r.month}>
                    <td className="px-4 py-2 text-white/80 font-mono">{r.month}</td>
                    <td className="px-3 py-2 text-right text-white/60">{num(t.customers)}</td>
                    <td className="px-3 py-2 text-right text-white/60">{t.cac == null ? "—" : money(t.cac, 0, currency)}</td>
                    {MILESTONES.map((m) => {
                      const v = res.marginsSet ? t.ratios[String(m)] : null;
                      const tone = v == null ? "text-white/20" : v >= 1 ? "text-emerald-300" : "text-white/75";
                      return <td key={m} className={`px-3 py-2 text-right ${tone}`}>{v == null ? "" : ratio(v)}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[10px] font-mono text-white/25">
          Cohort = month of a customer's first order ({res.timezone}). Group = product lines in that first order. GP = net sales after discounts and refunds − cost of goods (Shopify cost, else the fallback margin). CAC = all ad spend in the country that month ÷ its new customers, the same for every group. Empty cells: the cohort is not that old yet. Overall LTV:CAC {milestone} d: {res.marginsSet ? ratio(all.ltvCac) : "—"}.
        </p>
      </section>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: exit 0. If recharts' `formatter` typing complains, type the arguments as in `PerformanceChartDialog.tsx` (it uses a loosened `TipProps`); keep the behaviour.

- [ ] **Step 3: Commit** (only if Marcus asked)

```bash
git add client/src/components/OfferEconomicsView.tsx
git commit -m "feat(performance): offer economics view (cards, curve, cohort table)"
```

---

### Task 11: Daily | Offer economics switch on the page

**Files:**
- Modify: `client/src/pages/workspace/PerformancePage.tsx`

- [ ] **Step 1: State and import**

Add the import after the `PerformanceChartDialog` import:

```ts
import OfferEconomicsView from "@/components/OfferEconomicsView";
```

Next to `const [country, setCountry] = useState<RegionKey | "">("");` add:

```ts
  const [mode, setMode] = useState<"daily" | "offers">("daily");
```

- [ ] **Step 2: The switch, and hide Daily-only controls in Offer economics**

At the start of the control bar (`{/* Control bar */}` → first child of the `div`), before the Refresh button, insert:

```tsx
        <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.07] bg-[#0D0F12] p-1">
          <SegButton active={mode === "daily"} onClick={() => setMode("daily")} title="Daily performance by date range">Daily</SegButton>
          <SegButton active={mode === "offers"} onClick={() => setMode("offers")} title="Cohort LTV vs CAC per country and front-end offer" >Offer economics</SegButton>
        </div>
```

Wrap the Charts button, the range `SegButton` group (the `div` with `RANGE_KEYS`), the `spanLabel` span and the Compare `label` each in `{mode === "daily" && ( … )}`. Leave Refresh, Data sources and Country visible in both modes.

- [ ] **Step 3: Render the view instead of the Daily body**

Replace

```tsx
      {!view ? (
        <div className="flex items-center gap-2 text-white/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading performance data…</div>
      ) : (
```

with

```tsx
      {mode === "offers" && activeBrandId ? (
        source === "live" ? (
          <OfferEconomicsView
            brandId={activeBrandId}
            region={country || null}
            currency={currency}
            tz={tz}
            data={data}
            productLines={(config?.productLines ?? []).map(({ key, label }) => ({ key, label }))}
          />
        ) : (
          <p className="text-xs font-mono text-white/45">Offer economics needs live data: connect Shopify under Data sources.</p>
        )
      ) : !view ? (
        <div className="flex items-center gap-2 text-white/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading performance data…</div>
      ) : (
```

(The rest of the ternary, the Daily `<>…</>` body, stays as it is.)

- [ ] **Step 4: Typecheck and tests**

Run: `npx tsc --noEmit -p . && pnpm test`
Expected: exit 0, all green.

- [ ] **Step 5: Look at it**

In Chrome on http://localhost:3000/workspace/performance (Guests on Earth): click **Offer economics**. Expected before Task 12: both amber banners (history and margins), cards with customer counts and "—" ratios, cohorts 2026-09 to 2026-11 in the table, Country switch reloads the numbers. Switch back to **Daily**: the dashboard is unchanged. Take a screenshot for Marcus.

- [ ] **Step 6: Commit** (only if Marcus asked)

```bash
git add client/src/pages/workspace/PerformancePage.tsx
git commit -m "feat(performance): Daily | Offer economics switch"
```

---

### Task 12: Margins, history pull, tie-outs and docs

**Files:**
- Modify: `docs/performance-dashboard.md`

- [ ] **Step 1: Get the margins from Marcus**

Ask Marcus for the fallback gross margin of: GGK & single bundle products, Laundry, Other. Enter them (Data sources → Advanced → append `| margin: NN%` to each product line row, fill "Fallback margin for Other (%)") → Save. Do not invent numbers.

- [ ] **Step 2: Pull the full order history**

Data sources → **Pull full order history**. Watch the API log (`[performance] Guests on Earth: shopify synced N rows in Xs`). Expected: N ≈ 110,000 (about 92,000 older orders plus the stored ones), within the 3-hour first-pull limit; the dashboard stays usable meanwhile. Then run `<scratchpad>/m3.sql`:

```sql
SELECT min(created_at), count(*) FROM performance_orders WHERE brand_id = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918' AND channel = 'shopify'
```

Expected: min in the first days of January 2025.

- [ ] **Step 3: Tie-out 1, cohort sizes vs new-customer orders**

`<scratchpad>/m4.sql` (October 2026, Canada):

```sql
-- new-customer orders in the Daily sense
SELECT count(*) AS nc_orders FROM performance_orders
WHERE brand_id = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918' AND channel = 'shopify' AND region = 'CA' AND is_new_customer AND NOT cancelled AND NOT test
  AND created_at >= timestamp '2026-10-01' AT TIME ZONE 'America/Toronto' AND created_at < timestamp '2026-11-01' AT TIME ZONE 'America/Toronto'
```

Compare with the October 2026 row's "New" (All groups, Country = CA) in the cohort table. Expected: equal, or off only by orders without a customer key (shown in the header line). Any other gap → investigate before going on (likely a customer whose first order is cancelled, or the NC rule using a different floor).

- [ ] **Step 4: Tie-out 2, spend**

October 2026 CA: cohort CAC × New should equal Daily view → Custom range 1–31 Oct 2026, Country CA → Ad spend card. Expected: equal within rounding.

- [ ] **Step 5: Tie-out 3, three customers by hand**

`<scratchpad>/m5.sql`: pick three CA customers with 2+ orders from an early 2025 cohort and list their orders with lines, refunds and unit costs:

```sql
WITH f AS (
  SELECT customer_key, min(created_at) AS first_at FROM performance_orders
  WHERE brand_id = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918' AND channel = 'shopify' AND region = 'CA' AND NOT cancelled AND NOT test AND customer_key IS NOT NULL
  GROUP BY 1 HAVING count(*) >= 2 AND min(created_at) < '2025-03-01' LIMIT 3)
SELECT f.customer_key, o.created_at, o.subtotal_price, o.refunded_net, l.product_line, l.quantity, l.net, l.unit_cost
FROM f JOIN performance_orders o ON o.customer_key = f.customer_key AND o.brand_id = 'ab822b37-f5ad-4d52-89ed-7b0f4f605918'
JOIN performance_order_lines l ON l.order_id = o.id
WHERE o.created_at <= f.first_at + interval '90 days' ORDER BY 1, 2
```

Compute each customer's 90-day GP by hand with the definitions (subtotal − refunded − Σ cost; cost = unit_cost × qty, else net × (1 − margin)). Then temporarily verify the server sum for their cohort/group moves by exactly those amounts: easiest is to compare against a one-off SQL that runs the `per_order` CTE of `cohorts.ts` filtered to these three `customer_key`s. Expected: identical to the cent.

- [ ] **Step 6: Speed**

Call the endpoint once after a config save (cold cache) as in Task 8 Step 4. Expected: under 3,000 ms. If slower, note the number for Marcus; the fallback is the summary-table approach (spec, option 2), not part of this plan.

- [ ] **Step 7: Docs**

In `docs/performance-dashboard.md`, under "What to click", add:

```markdown
- **Offer economics** (switch next to Refresh): customers grouped by the month of their first order and by what that order contained (GGK only, Laundry only, Both, Other). Cards show LTV:CAC after 90/180/365 days, gross profit per customer, payback month and how much cost of goods is estimated. CAC = all ad spend in the country that month ÷ its new customers, the same for every group; the NCPA per offer from the Daily view is shown as a reference. Gross profit = net sales after discounts and refunds − cost of goods (Shopify "Cost per item", else the fallback margin set per product line: `| margin: 75%`, and "Fallback margin for Other"). Needs the full order history: Shopify "Read all orders" + Data sources → **Pull full order history** (re-pulls orders since 1 Jan last year without deleting anything).
```

and add `refunds` / `unit_cost` to the "What each sync pulls" table row for Shopify orders.

- [ ] **Step 8: Final verification**

Run: `npx tsc --noEmit -p . && pnpm test`
Expected: exit 0, all green. Take a screenshot of Offer economics (Canada, 12 months, 365 days) and one for the US, send both to Marcus with the three tie-out results.

- [ ] **Step 9: Commit** (only if Marcus asked)

```bash
git add docs/performance-dashboard.md
git commit -m "docs(performance): offer economics"
```
