// shared/performance/retention.ts
/**
 * Retention — pure math shared by server and client (Retention page, sections A–G).
 *
 * The server (server/lib/performance/retention.ts) loads a brand's Shopify orders and calls
 * buildRetention once per country selection. It returns counts per first-order month and segment,
 * small enough to ship; everything that depends on a UI choice (segment, month range, plan)
 * is derived from those counts by the view functions below.
 *
 * Terms
 *   member          customer whose first order ever is in the synced history (no hidden earlier orders)
 *   segment         ALL = every member; a product line = members whose first order contained that line.
 *                   Every later order counts as a repeat, whatever it contains.
 *   one-time buyer  member whose first order is not a subscription order
 *   subscriber      member with at least one subscription order; "from day one" when it is the first order
 *   repeat          an order the customer placed at least one day after their previous purchase; orders
 *                   within 24 hours count as one purchase; renewals made by the subscription app never count
 *   month k         days 30·(k−1)+1 … 30·k after the first order
 *   old enough      a first-order month counts toward day N once the month's end + N days has passed
 *                   (same rule as Offer economics)
 * Spec: docs/superpowers/specs/2026-12-04-retention-page-design.md
 */
import { DAY, ymdOf } from "./engine.js";
import { addMonths, cohortEndMs, eligible, selectCohorts } from "./cohorts.js";

export const ALL_SEGMENT = "ALL";
/** gaps between purchases are counted up to this many days */
export const GAP_MAX = 365;
export const PERIOD_DAYS = 30;
export const PERIODS = 12;
export const RENEWALS = 12;
/** a subscriber counts for renewal k once k plan intervals + this many days have passed since the start */
export const RENEWAL_GRACE_DAYS = 15;
/** "still receiving orders after 12 months" = a subscription order on or after this day */
export const KEPT_12M_FROM_DAY = 350;
/** active = last subscription order not older than this many plan intervals */
export const ACTIVE_FACTOR = 1.5;
/** interval assumed for "active" when a subscriber's plan interval is unknown */
export const UNKNOWN_PLAN_DAYS = 90;
export const REPEAT_MARKS = [90, 180, 365] as const;
export const HISTOGRAM_BIN = 15;

/** One stored Shopify order, as the builder needs it. */
export interface RetOrder {
  /** customer key */
  c: string;
  /** order time, epoch ms */
  t: number;
  /** region of the order */
  r: string;
  /** net sales: after discounts and refunds, without tax and shipping */
  net: number;
  /** gross profit */
  gp: number;
  /** 0 = one-time order, 1 = subscription started by the customer, 2 = renewal made by the subscription app */
  k: 0 | 1 | 2;
  /** days between deliveries of the order's plan; null = one-time or unknown */
  iv: number | null;
  /** configured product lines found in the order */
  pl: string[];
  /** the order is a new-customer order on the Daily view */
  nc: boolean;
  /** per product line [net sales, net sales bought on a plan]; only needed for the last 30 days */
  ln?: Record<string, [number, number]>;
}

export interface BuildOptions {
  /** country selection; null = all */
  region: string | null;
  /** shop time zone (IANA) */
  tz: string;
  nowMs: number;
  /** configured product lines */
  lines: Array<{ key: string; label: string }>;
  /** customers with orders before the synced history: never members */
  hidden: Set<string>;
  /** ad spend per month ("YYYY-MM") in the selection */
  spendByMonth: Record<string, number>;
}

export interface GpSums {
  /** Σ gross profit of the first order */
  d0: number;
  /** Σ gross profit up to day 30·k, k = 1…12 */
  steps: number[];
}

/** Members of one segment whose first order fell in `month`. */
export interface RetCohort {
  month: string;
  /** one-time buyers */
  otp: number;
  /** subscribers from day one */
  sub: number;
  /** one-time buyers who placed a subscription order later */
  otpLaterSub: number;
  /** gap12[d] = one-time buyers whose 2nd purchase came d days after the 1st (d = 1…365; index 0 unused) */
  gap12: number[];
  /** the same from the 2nd to the 3rd purchase */
  gap23: number[];
  /** [k−1] = one-time buyers with a repeat in month k */
  actOtp: number[];
  /** [k−1] = subscribers from day one with any order in month k (renewals included) */
  actSub: number[];
  /** [k−1] = members with any order in month k (renewals included) */
  actAny: number[];
  gpOtp: GpSums;
  gpSub: GpSums;
}

/** Subscribers of one segment whose subscription started in `month`, on one plan. */
export interface RetSubCohort {
  month: string;
  /** plan interval in days; 0 = unknown */
  plan: number;
  n: number;
  fromDayOne: number;
  /** [k−1] = subscribers old enough for renewal k */
  elig: number[];
  /** [k−1] = of those, with at least k renewal orders */
  reached: number[];
  /** subscribers whose start is more than 12 months + one interval back */
  elig12: number;
  /** of those, with a subscription order on or after day 350 */
  kept12: number;
}

/** One calendar month of all orders in the selection (members or not). */
export interface RetMonth {
  month: string;
  orders: number;
  /** net sales of new-customer orders */
  newRev: number;
  /** net sales of renewals */
  renewRev: number;
  /** net sales of every other order by a returning customer */
  otherRev: number;
  subOrders: number;
  /** net sales of all subscription orders (first orders and renewals) */
  subRev: number;
  /** subscriptions started (subscription orders placed by the customer) */
  newSubs: number;
  /** customers with a running subscription at the end of the month (now, for the current month) */
  activeSubs: number;
}

export interface RetentionCore {
  nowMs: number;
  timezone: string;
  segments: Array<{ key: string; label: string }>;
  cohorts: Record<string, RetCohort[]>;
  subs: Record<string, RetSubCohort[]>;
  /** per first-order month: ad spend and all members of the selection (CAC = spend ÷ customers) */
  cac: Record<string, { spend: number; customers: number }>;
  months: RetMonth[];
  last30: { rev: number; subRev: number; lines: Record<string, { rev: number; subRev: number }> };
  activeNow: number;
  /** plan intervals in use, ascending (0 = unknown) */
  plans: number[];
  hasSubscriptions: boolean;
}

/** What GET /api/performance/retention returns. */
export interface RetentionResponse extends RetentionCore {
  currency: string;
  history: { from: string | null; fullHistory: boolean };
  /** when the order history was last read with subscription markers; null = never */
  markersAt: string | null;
  marginsSet: boolean;
  excludedNoCustomer: number;
}

const zeros = (n: number): number[] => Array.from({ length: n }, () => 0);
const emptyGp = (): GpSums => ({ d0: 0, steps: zeros(PERIODS) });
const emptyCohort = (month: string): RetCohort => ({
  month, otp: 0, sub: 0, otpLaterSub: 0, gap12: zeros(GAP_MAX + 1), gap23: zeros(GAP_MAX + 1),
  actOtp: zeros(PERIODS), actSub: zeros(PERIODS), actAny: zeros(PERIODS), gpOtp: emptyGp(), gpSub: emptyGp(),
});

/** Month k (1…) of a whole-day gap ≥ 1. */
function periodOf(days: number): number {
  return Math.floor((days - 1) / PERIOD_DAYS) + 1;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Month ("YYYY-MM" in `tz`) of an instant, via the month boundaries from `first` on (no Intl call per order). */
function monthIndex(firstMs: number, nowMs: number, tz: string): { months: string[]; of: (t: number) => string; ends: number[] } {
  const months: string[] = [];
  const ends: number[] = [];
  let m = ymdOf(firstMs, tz).slice(0, 7);
  const last = ymdOf(nowMs, tz).slice(0, 7);
  for (let guard = 0; guard < 600; guard++) {
    months.push(m); ends.push(cohortEndMs(m, tz));
    if (m >= last) break;
    m = addMonths(m, 1);
  }
  const of = (t: number): string => {
    let lo = 0, hi = ends.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (t < ends[mid]) hi = mid; else lo = mid + 1; }
    return months[lo];
  };
  return { months, of, ends };
}

/**
 * All counts for one country selection. `orders` may come in any order; cancelled and test orders
 * and orders without a customer must already be left out.
 */
export function buildRetention(orders: RetOrder[], o: BuildOptions): RetentionCore {
  const { region, tz, nowMs } = o;
  const lineKeys = new Set(o.lines.map((l) => l.key));
  const segments = [{ key: ALL_SEGMENT, label: "All products" }, ...o.lines];
  const cohorts: Record<string, Map<string, RetCohort>> = {};
  const subs: Record<string, Map<string, RetSubCohort>> = {};
  for (const s of segments) { cohorts[s.key] = new Map(); subs[s.key] = new Map(); }
  const core: RetentionCore = {
    nowMs, timezone: tz, segments, cohorts: {}, subs: {}, cac: {}, months: [],
    last30: { rev: 0, subRev: 0, lines: {} }, activeNow: 0, plans: [], hasSubscriptions: false,
  };
  const sorted = orders.filter((x) => x.t <= nowMs).sort((a, b) => a.t - b.t);
  if (!sorted.length) {
    for (const s of segments) { core.cohorts[s.key] = []; core.subs[s.key] = []; }
    return core;
  }
  const idx = monthIndex(sorted[0].t, nowMs, tz);
  const inRegion = (x: RetOrder) => region == null || x.r === region;

  // ── calendar months and the last 30 days: every order of the selection ──
  const byMonth = new Map<string, RetMonth>(idx.months.map((m) => [m, { month: m, orders: 0, newRev: 0, renewRev: 0, otherRev: 0, subOrders: 0, subRev: 0, newSubs: 0, activeSubs: 0 }]));
  const since30 = nowMs - 30 * DAY;
  for (const x of sorted) {
    if (!inRegion(x)) continue;
    const row = byMonth.get(idx.of(x.t))!;
    row.orders++;
    if (x.nc) row.newRev += x.net; else if (x.k === 2) row.renewRev += x.net; else row.otherRev += x.net;
    if (x.k !== 0) { row.subOrders++; row.subRev += x.net; core.hasSubscriptions = true; }
    if (x.k === 1) row.newSubs++;
    if (x.t >= since30) {
      core.last30.rev += x.net;
      if (x.k !== 0) core.last30.subRev += x.net;
      for (const [key, [net, planNet]] of Object.entries(x.ln ?? {})) {
        const l = (core.last30.lines[key] ??= { rev: 0, subRev: 0 });
        l.rev += net; l.subRev += x.k === 2 ? net : planNet; // a renewal is a subscription order line by line
      }
    }
  }

  // ── per customer ──
  const byCustomer = new Map<string, RetOrder[]>();
  for (const x of sorted) { const l = byCustomer.get(x.c); if (l) l.push(x); else byCustomer.set(x.c, [x]); }
  const plans = new Set<number>();
  // month ends at which "active" is read: the end of each month, now for the current one
  const readAt = idx.ends.map((e) => Math.min(e, nowMs));

  for (const [key, list] of Array.from(byCustomer)) {
    const first = list[0];
    const subOrders = list.filter((x) => x.k !== 0);
    // plan interval of the customer: the start order's, else any later one, else the median gap between renewals
    const knownIv = subOrders.find((x) => x.iv != null)?.iv ?? null;
    const renewalGaps = subOrders.slice(1).map((x, i) => (x.t - subOrders[i].t) / DAY);
    const fallbackIv = knownIv ?? (renewalGaps.length ? Math.round(median(renewalGaps)!) : null);

    // active subscribers per month end (members or not), by the region of the subscription order
    if (subOrders.length) {
      const hit = new Set<number>();
      let activeNow = false;
      for (const x of subOrders) {
        if (!inRegion(x)) continue;
        const until = x.t + ACTIVE_FACTOR * (x.iv ?? fallbackIv ?? UNKNOWN_PLAN_DAYS) * DAY;
        readAt.forEach((at, i) => { if (x.t <= at && at < until) hit.add(i); });
        if (nowMs < until) activeNow = true;
      }
      for (const i of Array.from(hit)) byMonth.get(idx.months[i])!.activeSubs++;
      if (activeNow) core.activeNow++;
    }

    if (o.hidden.has(key) || (region != null && first.r !== region)) continue;
    const month = idx.of(first.t);
    const segs = [ALL_SEGMENT, ...first.pl.filter((p) => lineKeys.has(p))];
    const fromDayOne = first.k !== 0;
    (core.cac[month] ??= { spend: o.spendByMonth[month] ?? 0, customers: 0 }).customers++;

    // gross profit: first order, and cumulative up to day 30·k
    const gp = emptyGp();
    for (const x of list) {
      const age = (x.t - first.t) / DAY;
      if (age <= 0) gp.d0 += x.gp;
      for (let k = age <= 0 ? 1 : Math.ceil(age / PERIOD_DAYS); k <= PERIODS; k++) gp.steps[k - 1] += x.gp;
    }

    // months with any later order (at least one day after the first)
    const anyMonths = new Set<number>();
    for (const x of list) {
      const d = Math.floor((x.t - first.t) / DAY);
      if (d >= 1 && periodOf(d) <= PERIODS) anyMonths.add(periodOf(d));
    }

    // one-time buyers: the purchases they placed themselves, same-day orders merged
    let gap12: number | null = null, gap23: number | null = null;
    const repeatMonths = new Set<number>();
    if (!fromDayOne) {
      const purchases: number[] = [];
      for (const x of list) {
        if (x.k === 2) continue;
        if (purchases.length && x.t - purchases[purchases.length - 1] < DAY) continue;
        purchases.push(x.t);
      }
      for (let i = 1; i < purchases.length; i++) {
        const d = Math.floor((purchases[i] - purchases[0]) / DAY);
        if (periodOf(d) <= PERIODS) repeatMonths.add(periodOf(d));
      }
      if (purchases.length > 1) gap12 = Math.floor((purchases[1] - purchases[0]) / DAY);
      if (purchases.length > 2) gap23 = Math.floor((purchases[2] - purchases[1]) / DAY);
    }

    for (const s of segs) {
      const map = cohorts[s];
      let c = map.get(month);
      if (!c) { c = emptyCohort(month); map.set(month, c); }
      const sums = fromDayOne ? c.gpSub : c.gpOtp;
      sums.d0 += gp.d0;
      for (let k = 0; k < PERIODS; k++) sums.steps[k] += gp.steps[k];
      for (const k of Array.from(anyMonths)) c.actAny[k - 1]++;
      if (fromDayOne) {
        c.sub++;
        for (const k of Array.from(anyMonths)) c.actSub[k - 1]++;
      } else {
        c.otp++;
        if (subOrders.length) c.otpLaterSub++;
        if (gap12 != null && gap12 <= GAP_MAX) c.gap12[gap12]++;
        if (gap23 != null && gap23 <= GAP_MAX) c.gap23[gap23]++;
        for (const k of Array.from(repeatMonths)) c.actOtp[k - 1]++;
      }
    }

    // subscribers: from the first subscription order on
    if (subOrders.length) {
      const start = subOrders[0];
      const iv = start.iv ?? fallbackIv;
      const plan = iv ?? 0;
      plans.add(plan);
      const renewals = subOrders.filter((x) => x !== start && x.k === 2).length;
      const kept12 = subOrders.some((x) => x.t - start.t >= KEPT_12M_FROM_DAY * DAY);
      const subMonth = idx.of(start.t);
      for (const s of segs) {
        const map = subs[s];
        const mk = `${subMonth}|${plan}`;
        let c = map.get(mk);
        if (!c) { c = { month: subMonth, plan, n: 0, fromDayOne: 0, elig: zeros(RENEWALS), reached: zeros(RENEWALS), elig12: 0, kept12: 0 }; map.set(mk, c); }
        c.n++;
        if (fromDayOne) c.fromDayOne++;
        if (iv == null) continue; // unknown plan: counted, but there is no due date to judge renewals by
        for (let k = 1; k <= RENEWALS; k++) {
          if (start.t + (k * iv + RENEWAL_GRACE_DAYS) * DAY > nowMs) break;
          c.elig[k - 1]++;
          if (renewals >= k) c.reached[k - 1]++;
        }
        if (start.t + (365 + iv + RENEWAL_GRACE_DAYS) * DAY <= nowMs) { c.elig12++; if (kept12) c.kept12++; }
      }
    }
  }

  for (const s of segments) {
    core.cohorts[s.key] = Array.from(cohorts[s.key].values()).sort((a, b) => a.month.localeCompare(b.month));
    core.subs[s.key] = Array.from(subs[s.key].values()).sort((a, b) => a.month.localeCompare(b.month) || a.plan - b.plan);
  }
  core.months = idx.months.map((m) => byMonth.get(m)!);
  core.plans = Array.from(plans).sort((a, b) => a - b);
  return core;
}

// ─────────────────────────────────────────────────────────────────────────────
// Views: what the page shows for one segment and month range
// ─────────────────────────────────────────────────────────────────────────────

/** Selection shared by the views: segment key, last N months (null = all), and the clock. */
export interface Pick { segment: string; months: number | null; tz: string | undefined }

function cohortsOf(data: RetentionCore, p: Pick): RetCohort[] {
  return selectCohorts(data.cohorts[p.segment] ?? [], p.months, data.nowMs, p.tz);
}
function subsOf(data: RetentionCore, p: Pick, plan: number | null): RetSubCohort[] {
  return selectCohorts(data.subs[p.segment] ?? [], p.months, data.nowMs, p.tz).filter((s) => plan == null || s.plan === plan);
}

/** Median of a day histogram (h[d] = how many at day d); null when empty. Even counts: the mean of the two middle days. */
export function histogramMedian(h: number[]): number | null {
  const n = h.reduce((s, v) => s + v, 0);
  if (!n) return null;
  const at = (rank: number): number => { let seen = 0; for (let d = 0; d < h.length; d++) { seen += h[d]; if (seen >= rank) return d; } return h.length - 1; };
  return n % 2 ? at((n + 1) / 2) : (at(n / 2) + at(n / 2 + 1)) / 2;
}

function sumHist(rows: RetCohort[], which: "gap12" | "gap23"): number[] {
  const h = zeros(GAP_MAX + 1);
  for (const r of rows) for (let d = 1; d <= GAP_MAX; d++) h[d] += r[which][d] ?? 0;
  return h;
}

/** Share of one-time buyers with a 2nd purchase within `days`, over months old enough; null when none is. */
function repeatWithin(rows: RetCohort[], days: number, nowMs: number, tz: string | undefined): number | null {
  let hit = 0, n = 0;
  for (const r of rows) {
    if (!eligible(r.month, days, nowMs, tz)) continue;
    n += r.otp;
    for (let d = 1; d <= Math.min(days, GAP_MAX); d++) hit += r.gap12[d] ?? 0;
  }
  return n > 0 ? hit / n : null;
}

/** Share of `who` with an order in month k, over months old enough; null when none is. */
function monthShare(rows: RetCohort[], k: number, who: "otp" | "sub" | "any", nowMs: number, tz: string | undefined): number | null {
  let hit = 0, n = 0;
  for (const r of rows) {
    if (!eligible(r.month, k * PERIOD_DAYS, nowMs, tz)) continue;
    n += who === "otp" ? r.otp : who === "sub" ? r.sub : r.otp + r.sub;
    hit += (who === "otp" ? r.actOtp : who === "sub" ? r.actSub : r.actAny)[k - 1] ?? 0;
  }
  return n > 0 ? hit / n : null;
}

export interface RetentionSummary {
  customers: number;
  /** one-time buyers */
  otp: number;
  /** subscribers from day one */
  sub: number;
  /** sub ÷ customers */
  takeRate: number | null;
  otpLaterSub: number;
  /** natural repeat rate within 90 / 180 / 365 days (keys "90", "180", "365") */
  repeatBy: Record<string, number | null>;
  /** monthly repeat rate of one-time buyers averaged over months 1…12 that have data */
  monthlyRepeat: number | null;
  /** median days from the 1st to the 2nd purchase, and how many 2nd purchases it is based on */
  median12: number | null; n12: number;
  median23: number | null; n23: number;
  /** subscribers whose subscription started in the range (from day one or later) */
  subscribers: number;
  firstRenewal: number | null; firstRenewalOf: number;
  retention12: number | null; retention12Of: number;
}

export function retentionSummary(data: RetentionCore, p: Pick): RetentionSummary {
  const rows = cohortsOf(data, p), subs = subsOf(data, p, null);
  const otp = rows.reduce((s, r) => s + r.otp, 0), sub = rows.reduce((s, r) => s + r.sub, 0);
  const h12 = sumHist(rows, "gap12"), h23 = sumHist(rows, "gap23");
  const monthly = Array.from({ length: PERIODS }, (_, i) => monthShare(rows, i + 1, "otp", data.nowMs, p.tz)).filter((v): v is number => v != null);
  const e1 = subs.reduce((s, r) => s + r.elig[0], 0), r1 = subs.reduce((s, r) => s + r.reached[0], 0);
  const e12 = subs.reduce((s, r) => s + r.elig12, 0), k12 = subs.reduce((s, r) => s + r.kept12, 0);
  return {
    customers: otp + sub, otp, sub, takeRate: otp + sub > 0 ? sub / (otp + sub) : null,
    otpLaterSub: rows.reduce((s, r) => s + r.otpLaterSub, 0),
    repeatBy: Object.fromEntries(REPEAT_MARKS.map((d) => [String(d), repeatWithin(rows, d, data.nowMs, p.tz)])),
    monthlyRepeat: monthly.length ? monthly.reduce((s, v) => s + v, 0) / monthly.length : null,
    median12: histogramMedian(h12), n12: h12.reduce((s, v) => s + v, 0),
    median23: histogramMedian(h23), n23: h23.reduce((s, v) => s + v, 0),
    subscribers: subs.reduce((s, r) => s + r.n, 0),
    firstRenewal: e1 > 0 ? r1 / e1 : null, firstRenewalOf: e1,
    retention12: e12 > 0 ? k12 / e12 : null, retention12Of: e12,
  };
}

export interface GapBin { from: number; to: number; count: number }

/** Days between two purchases in 15-day bars (1–15, 16–30, … 361–365), with the median. */
export function gapHistogram(data: RetentionCore, p: Pick, which: "gap12" | "gap23"): { bins: GapBin[]; median: number | null; total: number } {
  const h = sumHist(cohortsOf(data, p), which);
  const bins: GapBin[] = [];
  for (let from = 1; from <= GAP_MAX; from += HISTOGRAM_BIN) {
    const to = Math.min(from + HISTOGRAM_BIN - 1, GAP_MAX);
    let count = 0;
    for (let d = from; d <= to; d++) count += h[d];
    bins.push({ from, to, count });
  }
  return { bins, median: histogramMedian(h), total: h.reduce((s, v) => s + v, 0) };
}

/** Share of one-time buyers who have bought again by day 30, 60 … 360 and 365 (null = no month old enough). */
export function repeatCurve(data: RetentionCore, p: Pick): Array<{ day: number; share: number | null }> {
  const rows = cohortsOf(data, p);
  const days = [...Array.from({ length: PERIODS }, (_, i) => (i + 1) * PERIOD_DAYS), GAP_MAX];
  return days.map((day) => ({ day, share: repeatWithin(rows, day, data.nowMs, p.tz) }));
}

/** Month by month: share of one-time buyers / subscribers from day one / all members with an order in month k. */
export function monthlyActivity(data: RetentionCore, p: Pick): Array<{ k: number; otp: number | null; sub: number | null; any: number | null }> {
  const rows = cohortsOf(data, p);
  return Array.from({ length: PERIODS }, (_, i) => ({
    k: i + 1,
    otp: monthShare(rows, i + 1, "otp", data.nowMs, p.tz),
    sub: monthShare(rows, i + 1, "sub", data.nowMs, p.tz),
    any: monthShare(rows, i + 1, "any", data.nowMs, p.tz),
  }));
}

export interface RenewalPoint {
  /** 0 = the start (always 100%), then renewal 1…12 */
  k: number;
  /** share of subscribers old enough who reached renewal k; null = none is old enough */
  share: number | null;
  /** subscribers old enough for renewal k */
  of: number;
  /** share lost since the step before (share[k−1] − share[k]); null when either is missing */
  lost: number | null;
}

/**
 * How long subscribers stay: share who reached renewal 1…12, for one plan or all plans (plan = null).
 * A step with fewer than `minOf` subscribers old enough gets no share (three people are not a retention rate).
 */
export function renewalCurve(data: RetentionCore, p: Pick, plan: number | null, minOf = 1): { points: RenewalPoint[]; subscribers: number; biggestDrop: number | null } {
  const subs = subsOf(data, p, plan);
  const points: RenewalPoint[] = [{ k: 0, share: subs.some((s) => s.n > 0) ? 1 : null, of: subs.reduce((s, r) => s + r.n, 0), lost: null }];
  for (let k = 1; k <= RENEWALS; k++) {
    const of = subs.reduce((s, r) => s + r.elig[k - 1], 0), hit = subs.reduce((s, r) => s + r.reached[k - 1], 0);
    const share = of >= Math.max(1, minOf) ? hit / of : null, prev = points[k - 1].share;
    points.push({ k, share, of, lost: share != null && prev != null ? prev - share : null });
  }
  let biggestDrop: number | null = null;
  for (const pt of points) if (pt.lost != null && (biggestDrop == null || pt.lost > (points[biggestDrop].lost ?? -Infinity))) biggestDrop = pt.k;
  return { points, subscribers: points[0].of, biggestDrop };
}

export interface ValueLine {
  customers: number;
  /** gross profit per customer at day 0, 30, … 360 (null = no month old enough) */
  points: Array<{ day: number; value: number | null }>;
  /** first month k (1…12) in which gross profit per customer reaches CAC; null = not within the data */
  payback: number | null;
  /** last month k with data to judge payback by; null = none */
  paybackHorizon: number | null;
  /** share of the gross profit of the first 360 days that came in the first 90; null = no month is 360 days old */
  first90Share: number | null;
}

/** Gross profit per customer since the first order, one-time buyers vs subscribers from day one, and the blended CAC. */
export function valueLines(data: RetentionCore, p: Pick): { otp: ValueLine; sub: ValueLine; cac: number | null } {
  const rows = cohortsOf(data, p);
  const cacOf = (month: string): number | null => { const c = data.cac[month]; return c && c.spend > 0 && c.customers > 0 ? c.spend / c.customers : null; };
  const line = (n: (r: RetCohort) => number, gp: (r: RetCohort) => GpSums): ValueLine => {
    const at = (day: number, pick: (g: GpSums) => number) => {
      let sum = 0, cnt = 0;
      for (const r of rows) if (eligible(r.month, day, data.nowMs, p.tz)) { sum += pick(gp(r)); cnt += n(r); }
      return { day, value: cnt > 0 ? sum / cnt : null };
    };
    const points = [at(0, (g) => g.d0), ...Array.from({ length: PERIODS }, (_, i) => at((i + 1) * PERIOD_DAYS, (g) => g.steps[i]))];
    let payback: number | null = null, paybackHorizon: number | null = null;
    for (let k = 1; k <= PERIODS; k++) {
      let sum = 0, cost = 0, cnt = 0;
      for (const r of rows) {
        const cac = cacOf(r.month);
        if (cac == null || n(r) <= 0 || !eligible(r.month, k * PERIOD_DAYS, data.nowMs, p.tz)) continue;
        sum += gp(r).steps[k - 1]; cost += n(r) * cac; cnt += n(r);
      }
      if (cnt > 0) { paybackHorizon = k; if (payback == null && sum >= cost) payback = k; }
    }
    let g90 = 0, g360 = 0;
    for (const r of rows) if (n(r) > 0 && eligible(r.month, PERIODS * PERIOD_DAYS, data.nowMs, p.tz)) { g90 += gp(r).steps[2]; g360 += gp(r).steps[PERIODS - 1]; }
    return { customers: rows.reduce((s, r) => s + n(r), 0), points, payback, paybackHorizon, first90Share: g360 > 0 ? g90 / g360 : null };
  };
  let spend = 0, customers = 0;
  for (const r of rows) { const c = data.cac[r.month]; if (c && c.spend > 0 && c.customers > 0) { spend += c.spend; customers += c.customers; } }
  return { otp: line((r) => r.otp, (r) => r.gpOtp), sub: line((r) => r.sub, (r) => r.gpSub), cac: customers > 0 ? spend / customers : null };
}

export type Who = "any" | "sub" | "otp";

/** First-order months (newest first) × month 1…12: share of the month's customers with an order in that month; null = not old enough. */
export function cohortTable(data: RetentionCore, p: Pick, who: Who): Array<{ month: string; customers: number; cells: Array<number | null> }> {
  return [...cohortsOf(data, p)].reverse().map((r) => {
    const n = who === "otp" ? r.otp : who === "sub" ? r.sub : r.otp + r.sub;
    const hits = who === "otp" ? r.actOtp : who === "sub" ? r.actSub : r.actAny;
    return {
      month: r.month, customers: n,
      cells: Array.from({ length: PERIODS }, (_, i) => (n > 0 && eligible(r.month, (i + 1) * PERIOD_DAYS, data.nowMs, p.tz) ? hits[i] / n : null)),
    };
  });
}

/** Calendar months of the range (oldest first), for the recurring-base chart and table. */
export function baseMonths(data: RetentionCore, months: number | null, tz: string | undefined): RetMonth[] {
  return selectCohorts(data.months, months, data.nowMs, tz);
}
