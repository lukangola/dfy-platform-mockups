// client/src/components/CreativesView.tsx
/**
 * Creatives — Meta's ad-level numbers for one brand and date range, in three tabs under one set of filters.
 *   filters    country, product line, campaign, offer, active only, minimum spend
 *   Overview   the account in a few seconds (creatives/OverviewTab)
 *   Explore    account numbers, all creatives, test ladder, landing pages (here), and the tables on the ad records (CreativeTagsView)
 *   Records    analysis, review, names (CreativeTagsView)
 * Math: shared/performance/creatives.ts. Data: GET /api/performance/creatives.
 * Specs: docs/superpowers/specs/2026-12-23-creatives-overview-design.md, 2026-12-10-creative-reporting-dashboard-design.md, 2026-12-19-ad-record-teardown-iterations-design.md
 */
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { getPerformanceCreatives, saveCreativesTaxonomy, type PerformanceCreatives } from "@/lib/api";
import CreativeTagsView, { EXPLORE_TAG_SECTIONS, RECORD_SECTIONS } from "@/components/CreativeTagsView";
import { OVERVIEW_SECTIONS, OverviewTab } from "@/components/creatives/OverviewTab";
import { bodyCls, cardCls, pc, tdCls, thCls, x2 } from "@/components/creativesUi";
import { FREQ_TITLE, OutcomeTag, StatusTag, Thumb, VS_TITLE, adTone, freq, inputCls, vs, vsTone } from "@/components/creatives/ui";
import { SegButton, selectCls } from "@/components/PerformanceUi";
import { money, num } from "@shared/performance/engine";
import {
  DEFAULT_MAX_FREQUENCY, DEFAULT_WINNER_SHARE, LABEL_GROUPS, NO_FILTER, buildCreatives, groupOf, ladderBy, ladderCounts, landingPages, overview, recentTests, testStatus,
  type CreativeFilter, type CreativeSummary, type LabelGroup, type LabelRules, type Ladder, type PageRow, type Rates,
} from "@shared/performance/creatives";

import { labelOf, pastCreatives, readTaxonomyState, reviewStatus, tagCreatives, valuesIn, withProducts, type StoredCreativeTags, type TaxonomyState } from "@shared/performance/creativeTags";

type TabId = "overview" | "explore" | "records";
/** The tabs and the jump links inside each. */
const TABS: ReadonlyArray<{ id: TabId; label: string; sections: Array<{ id: string; label: string }> }> = [
  { id: "overview", label: "Overview", sections: OVERVIEW_SECTIONS },
  { id: "explore", label: "Explore", sections: [{ id: "cr-overview", label: "Account numbers" }, { id: "cr-top", label: "All creatives" }, { id: "cr-tests", label: "Test ladder" }, { id: "cr-pages", label: "Landing pages" }, ...EXPLORE_TAG_SECTIONS] },
  { id: "records", label: "Records", sections: RECORD_SECTIONS },
];

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={`${cardCls} px-4 py-3`}>
      <div className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">{label}</div>
      <div className="mt-1 text-xl font-display font-medium tracking-tight text-foreground/90">{value}</div>
      {note && <div className="mt-0.5 text-[13px] text-foreground/40">{note}</div>}
    </div>
  );
}

/** Age in days; "180+ d" when the first stored day is the first spend (the creative may be older than the stored history). */
function ageText(c: CreativeSummary, histFrom: string): string {
  if (c.ageDays == null) return "—";
  return c.firstDay && c.firstDay <= histFrom ? `${c.ageDays}+ d` : `${c.ageDays} d`;
}

/** Green when clearly better than the account, red when clearly worse. `lowerIsBetter` for costs. */
function tone(v: number | null, base: number | null, lowerIsBetter = false): string {
  if (v == null || base == null || base <= 0) return "";
  const r = lowerIsBetter ? base / v : v / base;
  return r >= 1.15 ? "text-ok" : r <= 0.85 ? "text-destructive" : "";
}

/** Spend and ROAS of the last 7 days against the 7 before. */
function Trend({ c }: { c: CreativeSummary }) {
  if (c.spendPrev7 <= 0 && c.spend7 <= 0) return <span className="text-foreground/25">—</span>;
  const spend = c.spendPrev7 > 0 ? c.spend7 / c.spendPrev7 - 1 : null;
  const roas = c.roas7 != null && c.roasPrev7 != null && c.roasPrev7 > 0 ? c.roas7 / c.roasPrev7 - 1 : null;
  const fmt = (d: number | null) => (d == null ? "new" : `${d >= 0 ? "+" : ""}${Math.round(d * 100)}%`);
  const col = (d: number | null) => (d == null ? "text-foreground/45" : d >= 0.1 ? "text-ok" : d <= -0.1 ? "text-destructive" : "text-foreground/55");
  return (
    <span title="Last 7 days against the 7 days before">
      <span className={col(spend)}>spend {fmt(spend)}</span>
      <span className="text-foreground/25"> · </span>
      <span className={col(roas)}>ROAS {roas == null ? "—" : fmt(roas)}</span>
    </span>
  );
}

const PAGE = 25;

function TopCreatives({ creatives, base, currency, histFrom, formatOf, idOf, winnerInput }: { winnerInput: ReactNode; idOf: (c: CreativeSummary) => string | null; formatOf: (c: CreativeSummary) => string; creatives: CreativeSummary[]; base: Rates; currency: string; histFrom: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [only, setOnly] = useState<LabelGroup | null>(null);
  const spend = creatives.reduce((s, c) => s + c.totals.spend, 0);
  const matching = only ? creatives.filter((c) => groupOf(c.outcome) === only) : creatives;
  const list = matching.slice(0, shown);
  return (
    <div className="space-y-3">
    <div className="flex items-center gap-2 flex-wrap">
      <SegButton active={only === null} onClick={() => setOnly(null)}>All</SegButton>
      {LABEL_GROUPS.map((g) => {
        const mine = creatives.filter((c) => groupOf(c.outcome) === g.id);
        return <SegButton key={g.id} active={only === g.id} onClick={() => { setOnly(only === g.id ? null : g.id); setShown(PAGE); }}>{g.label} {num(mine.length)} <span className="text-foreground/40">· {pc(spend > 0 ? mine.reduce((s, c) => s + c.totals.spend, 0) / spend : 0)} of spend</span></SegButton>;
      })}
      {winnerInput}
    </div>
    <div className={`${cardCls} overflow-x-auto`}>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-foreground/[0.06]">
            <th className={thCls}>Creative</th><th className={thCls}>Outcome</th><th className={thCls}>Visual format</th>
            <th className={`${thCls} text-right`}>Spend</th><th className={`${thCls} text-right`}>Share</th>
            <th className={`${thCls} text-right`}>ROAS</th><th className={`${thCls} text-right`} title={VS_TITLE}>vs. campaign</th><th className={`${thCls} text-right`} title={FREQ_TITLE}>Freq. 7d</th><th className={`${thCls} text-right`}>CPA</th><th className={`${thCls} text-right`}>AOV</th>
            <th className={`${thCls} text-right`}>CPM</th><th className={`${thCls} text-right`}>Hook</th><th className={`${thCls} text-right`}>Hold</th>
            <th className={`${thCls} text-right`}>CTR</th><th className={`${thCls} text-right`}>Purch / LPV</th>
            <th className={`${thCls} text-right`}>Age</th><th className={thCls}>Last 7 days</th>
          </tr>
        </thead>
        <tbody className={bodyCls}>
          {list.map((c) => (
            <Fragment key={c.key}>
              <tr className="border-b border-foreground/[0.04] hover:bg-foreground/[0.02] cursor-pointer" onClick={() => setOpen(open === c.key ? null : c.key)}>
                <td className={tdCls}>
                  <div className="flex items-center gap-2.5">
                    {open === c.key ? <ChevronDown size={12} className="text-foreground/35 shrink-0" /> : <ChevronRight size={12} className="text-foreground/35 shrink-0" />}
                    <Thumb url={c.thumbnailUrl} />
                    <div className="min-w-0">
                      <div className="text-foreground/85 truncate max-w-[200px]" title={c.name}>{c.name}</div>
                      <div className="text-[10px] text-foreground/35">
                        {idOf(c) && <span className="text-foreground/60">{idOf(c)} · </span>}{c.ads.length} {c.ads.length === 1 ? "ad" : "ads"}{c.nameCount > 1 ? ` · ${c.nameCount} names` : ""}{c.promo ? " · promo" : ""}{c.active ? "" : " · not active"}
                      </div>
                    </div>
                  </div>
                </td>
                <td className={tdCls}><OutcomeTag c={c} /></td>
                <td className={tdCls}>{formatOf(c)}</td>
                <td className={`${tdCls} text-right text-foreground/90`}>{money(c.totals.spend, 0, currency)}</td>
                <td className={`${tdCls} text-right`}>{pc(c.share)}</td>
                <td className={`${tdCls} text-right`}>{x2(c.rates.roas)}</td>
                <td className={`${tdCls} text-right ${adTone(c)}`}>{vs(c.rates.vsCampaign)}</td>
                <td className={`${tdCls} text-right`}>{freq(c.rates.frequency)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.cpa, base.cpa, true)}`}>{money(c.rates.cpa, 0, currency)}</td>
                <td className={`${tdCls} text-right`}>{money(c.rates.aov, 0, currency)}</td>
                <td className={`${tdCls} text-right`}>{money(c.rates.cpm, 2, currency)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.hookRate, base.hookRate)}`}>{pc(c.rates.hookRate)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.holdRate, base.holdRate)}`}>{pc(c.rates.holdRate)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.ctr, base.ctr)}`}>{pc(c.rates.ctr)}</td>
                <td className={`${tdCls} text-right ${tone(c.rates.cvr, base.cvr)}`}>{pc(c.rates.cvr)}</td>
                <td className={`${tdCls} text-right`}>{ageText(c, histFrom)}</td>
                <td className={tdCls}><Trend c={c} /></td>
              </tr>
              {open === c.key && (
                <tr className="border-b border-foreground/[0.04] bg-foreground/[0.015]">
                  <td colSpan={17} className="px-6 py-3">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-foreground/35 mb-1.5">Ads that show this creative</div>
                    <div className="space-y-1">
                      {c.ads.map((a) => (
                        <div key={a.adId} className="text-[13px] text-foreground/60 flex gap-3 flex-wrap">
                          <span className="text-foreground/80">{a.adName}</span>
                          <span>{a.campaignName}</span>
                          <span className="text-foreground/40">{a.adsetName}</span>
                          <span className={a.status === "ACTIVE" ? "text-ok/80" : "text-foreground/35"}>{a.status ?? "gone"}</span>
                        </div>
                      ))}
                    </div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-foreground/35 mt-3 mb-1">Landing pages</div>
                    <div className="text-[13px] text-foreground/60">{c.pages.length ? c.pages.join(" · ") : "no link on these ads"}</div>
                    <div className="text-[13px] text-foreground/40 mt-2">First spend {c.firstDay ?? "—"} · spend since then {money(c.lifeSpend, 0, currency)}</div>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {list.length === 0 && <tr><td colSpan={17} className={`${tdCls} text-foreground/40`}>No creative matches these filters.</td></tr>}
        </tbody>
      </table>
      {matching.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="w-full py-2 text-xs text-primary/80 hover:text-primary border-t border-foreground/[0.06]">
          Show {Math.min(PAGE, matching.length - shown)} more of {matching.length}
        </button>
      )}
    </div>
    </div>
  );
}

/** One number of the label rules; saved when the field is left. */
function RuleField({ value, min, max, label, width, onSave }: { value: number; min: number; max: number; label: string; width: string; onSave: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(String(value)); }, [value]);
  const save = () => {
    const n = Number(text.replace(",", "."));
    const ok = n >= min && n <= max;
    setBad(!ok);
    if (ok && n !== value) onSave(n);
  };
  return (
    <>
      <input className={`${inputCls} ${width} text-right`} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} aria-label={label} aria-invalid={bad} />
      {bad && <span className="text-destructive">{min} to {max}</span>}
    </>
  );
}

/** What makes a breakthrough: share of campaign spend and highest 7-day frequency, saved per brand with the lists. */
function LabelRulesInput({ brandId, state, onSaved }: { brandId: string; state: TaxonomyState; onSaved: (s: TaxonomyState) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const save = (patch: LabelRules) => {
    setErr(null);
    saveCreativesTaxonomy(brandId, { ...state.taxonomy, ...patch }, false)
      .then((r) => { onSaved(r.taxonomy); window.dispatchEvent(new CustomEvent("creatives:reload")); })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  };
  if (state.status === "none") return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground/45 ml-auto">
      Breakthrough: from
      <RuleField value={Math.round((state.taxonomy.winnerShare ?? DEFAULT_WINNER_SHARE) * 100)} min={5} max={90} width="w-12" label="Share of campaign spend in percent" onSave={(n) => save({ winnerShare: n / 100 })} />
      % of its campaign's spend, 7-day frequency up to
      <RuleField value={state.taxonomy.maxFrequency ?? DEFAULT_MAX_FREQUENCY} min={1} max={10} width="w-12" label="Highest 7-day frequency" onSave={(n) => save({ maxFrequency: n })} />
      {err && <span className="text-destructive">{err}</span>}
    </span>
  );
}

const TEST_WINDOWS = [7, 14, 30];

function LadderRow({ label, ladder }: { label: string; ladder: Ladder }) {
  return (
    <tr className="border-b border-foreground/[0.04]">
      <td className={`${tdCls} text-foreground/85`}>{label}</td>
      <td className={`${tdCls} text-right`}>{num(ladder.launched)}</td>
      {ladder.steps.map((s) => (
        <td key={s.level} className={`${tdCls} text-right`}>{num(s.count)} <span className="text-foreground/35">({pc(s.share)})</span></td>
      ))}
    </tr>
  );
}

function RecentTests({ creatives, to, levels, currency, histFrom, formatOf }: { formatOf: (c: CreativeSummary) => string; creatives: CreativeSummary[]; to: string; levels: number[]; currency: string; histFrom: string }) {
  const [days, setDays] = useState(14);
  const tests = useMemo(() => recentTests(creatives, to, days), [creatives, to, days]);
  const all = useMemo(() => ladderCounts(tests, levels), [tests, levels]);
  const byFormat = useMemo(() => ladderBy(tests, levels, formatOf), [tests, levels, formatOf]);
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
            <tr className="border-b border-foreground/[0.06]">
              <th className={thCls}>Ascension ladder</th><th className={`${thCls} text-right`}>Launched</th>
              {levels.map((l) => <th key={l} className={`${thCls} text-right`}>Passed {money(l, 0, currency)}</th>)}
            </tr>
          </thead>
          <tbody className={bodyCls}>
            <LadderRow label="All tests" ladder={all} />
            {byFormat.map((f) => <LadderRow key={f.label} label={f.label} ladder={f.ladder} />)}
          </tbody>
        </table>
      </div>

      {batches.length === 0 && <p className="text-[13px] text-foreground/45">No creative had its first spend in the last {days} days (with these filters).</p>}
      {batches.map(([adset, list]) => (
        <div key={adset} className={`${cardCls} overflow-x-auto`}>
          <div className="px-3 py-2 border-b border-foreground/[0.06] text-[13px] text-foreground/55">
            <span className="text-foreground/85">{adset || "(no ad set name)"}</span> · first spend {list[0].firstDay} · {list.length} {list.length === 1 ? "creative" : "creatives"}
          </div>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-foreground/[0.06]">
                <th className={thCls}>Creative</th><th className={thCls}>Status</th><th className={thCls}>Visual format</th>
                <th className={`${thCls} text-right`}>Spend since launch</th><th className={`${thCls} text-right`}>ROAS</th><th className={`${thCls} text-right`} title={VS_TITLE}>vs. campaign</th><th className={`${thCls} text-right`}>CPA</th>
                <th className={`${thCls} text-right`}>Purchases</th><th className={`${thCls} text-right`}>Hook</th><th className={`${thCls} text-right`}>CTR</th><th className={`${thCls} text-right`}>Age</th>
              </tr>
            </thead>
            <tbody className={bodyCls}>
              {list.map((c) => {
                const st = testStatus(c, levels);
                return (
                  <tr key={c.key} className="border-b border-foreground/[0.04]">
                    <td className={tdCls}><div className="flex items-center gap-2.5"><Thumb url={c.thumbnailUrl} /><span className="text-foreground/85 truncate max-w-[240px]" title={c.name}>{c.name}</span></div></td>
                    <td className={tdCls}><StatusTag status={st} /></td>
                    <td className={tdCls}>{formatOf(c)}</td>
                    <td className={`${tdCls} text-right text-foreground/90`}>{money(c.lifeSpend, 0, currency)}</td>
                    <td className={`${tdCls} text-right`}>{x2(c.rates.roas)}</td><td className={`${tdCls} text-right ${adTone(c)}`}>{vs(c.rates.vsCampaign)}</td>
                    <td className={`${tdCls} text-right`}>{money(c.rates.cpa, 0, currency)}</td>
                    <td className={`${tdCls} text-right`}>{num(c.totals.purchases)}</td>
                    <td className={`${tdCls} text-right`}>{pc(c.rates.hookRate)}</td>
                    <td className={`${tdCls} text-right`}>{pc(c.rates.ctr)}</td>
                    <td className={`${tdCls} text-right`}>{ageText(c, histFrom)}</td>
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

function LandingPages({ pages, base, currency }: { pages: PageRow[]; base: Rates; currency: string }) {
  return (
    <div className={`${cardCls} overflow-x-auto`}>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-foreground/[0.06]">
            <th className={thCls}>Landing page</th><th className={thCls}>Type</th>
            <th className={`${thCls} text-right`}>Ads</th><th className={`${thCls} text-right`}>Creatives</th>
            <th className={`${thCls} text-right`}>Spend</th><th className={`${thCls} text-right`}>Share</th>
            <th className={`${thCls} text-right`}>ROAS</th><th className={`${thCls} text-right`} title={VS_TITLE}>vs. campaign</th><th className={`${thCls} text-right`}>CPA</th><th className={`${thCls} text-right`}>AOV</th>
            <th className={`${thCls} text-right`}>LPV / click</th><th className={`${thCls} text-right`}>Purch / LPV</th>
          </tr>
        </thead>
        <tbody className={bodyCls}>
          {pages.map((p) => (
            <tr key={p.page} className="border-b border-foreground/[0.04]">
              <td className={`${tdCls} text-foreground/85`}><span className="truncate inline-block max-w-[380px] align-bottom" title={p.page}>{p.page}</span></td>
              <td className={tdCls}>{p.type}</td>
              <td className={`${tdCls} text-right`}>{num(p.ads)}</td>
              <td className={`${tdCls} text-right`}>{num(p.creatives)}</td>
              <td className={`${tdCls} text-right text-foreground/90`}>{money(p.totals.spend, 0, currency)}</td>
              <td className={`${tdCls} text-right`}>{pc(p.share)}</td>
              <td className={`${tdCls} text-right`}>{x2(p.rates.roas)}</td><td className={`${tdCls} text-right ${vsTone(p.rates.vsCampaign)}`}>{vs(p.rates.vsCampaign)}</td>
              <td className={`${tdCls} text-right ${tone(p.rates.cpa, base.cpa, true)}`}>{money(p.rates.cpa, 0, currency)}</td>
              <td className={`${tdCls} text-right`}>{money(p.rates.aov, 0, currency)}</td>
              <td className={`${tdCls} text-right`}>{pc(p.rates.lpvRate)}</td>
              <td className={`${tdCls} text-right ${tone(p.rates.cvr, base.cvr)}`}>{pc(p.rates.cvr)}</td>
            </tr>
          ))}
          {pages.length === 0 && <tr><td colSpan={12} className={`${tdCls} text-foreground/40`}>No ad matches these filters.</td></tr>}
        </tbody>
      </table>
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
  const [bump, setBump] = useState(0);
  const [tab, setTab] = useState<TabId>("overview");
  const tag = `${brandId}|${from}|${to}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    getPerformanceCreatives(brandId, from, to)
      .then((r) => { if (!cancelled) setLoaded({ tag: `${brandId}|${from}|${to}`, value: r }); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [brandId, from, to, reloadKey, bump]);

  // a tagging job finished (CreativeTagsView): reload tags and list
  useEffect(() => {
    const on = () => setBump((n) => n + 1);
    window.addEventListener("creatives:reload", on);
    return () => window.removeEventListener("creatives:reload", on);
  }, []);

  // another brand's filter values mean nothing here
  useEffect(() => { setFilter(NO_FILTER); }, [brandId]);

  const raw = loaded?.tag === tag ? loaded.value : null;
  // records and lists: what the server sent, plus what a person changed on this page since
  const [stored, setStored] = useState<Record<string, StoredCreativeTags>>({});
  const [taxState, setTaxState] = useState<TaxonomyState>(readTaxonomyState(null));
  useEffect(() => { if (raw) { setStored(raw.tags); setTaxState(raw.taxonomy); } }, [raw]);
  const onAccepted = useCallback((t: Record<string, StoredCreativeTags>) => setStored(t), []);
  const onSaved = useCallback((key: string, s: StoredCreativeTags | null) => setStored((m) => (s ? { ...m, [key]: s } : m)), []);
  // promo campaigns name no product: those ads take the product they sell, so the product filter and tables include them
  const res = useMemo(() => (raw ? { ...raw, ads: withProducts(raw.ads, stored, raw.products) } : null), [raw, stored]);
  const built = useMemo(() => (res ? buildCreatives(res, filter, taxState.taxonomy) : null), [res, filter, taxState.taxonomy]);
  const over = useMemo(() => (res && built ? overview(built, res) : null), [res, built]);
  const pages = useMemo(() => (res ? landingPages(res, filter) : []), [res, filter]);
  // every creative with spend in the range (the min-spend filter only shortens the Top creatives table)
  const tagged = useMemo(() => tagCreatives(built?.all ?? [], stored, taxState.taxonomy), [built, stored, taxState]);
  // what ever ran, for "never run"; the product filter applies, the date range does not
  const past = useMemo(() => (res ? pastCreatives({ rows: res.rows, ads: res.ads.filter((a) => !filter.productLine || a.productLine === filter.productLine) }, stored, taxState.taxonomy) : []), [res, filter.productLine, stored, taxState]);
  const review = useMemo(() => reviewStatus(tagged), [tagged]);
  const formats = useMemo(() => new Map(tagged.map((t) => [t.c.key, t.tags.values.format ? labelOf(taxState.taxonomy, "format", valuesIn(t, "format")[0]) : "Not analysed"])), [tagged, taxState]);
  const formatOf = useCallback((c: CreativeSummary) => formats.get(c.key) ?? "Not analysed", [formats]);
  const campaigns = useMemo(() => {
    if (!res) return [];
    const by = new Map<string, string>();
    for (const a of res.ads) if (a.campaignId) by.set(a.campaignId, a.campaignName);
    return Array.from(by.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [res]);

  if (error) {
    return <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"><AlertTriangle size={13} /> {error}</div>;
  }
  if (!res || !built || !over) {
    return <div className="flex items-center gap-2 text-foreground/40 text-sm"><Loader2 size={14} className="animate-spin" /> {loading ? "Loading…" : "No data"}</div>;
  }
  if (!res.coverage) {
    return <p className="text-[13px] text-foreground/45">No ad data yet. It arrives with the next Meta sync (Performance → Refresh) and fills 180 days of history over the following syncs.</p>;
  }

  const cur = res.currency;
  const set = (patch: Partial<CreativeFilter>) => setFilter((f) => ({ ...f, ...patch }));
  // the backfill fills history oldest first: warn while the stored days do not cover the range
  const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const partial = res.coverage.from > res.from || res.coverage.to < dayBefore(res.to);

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const sections = TABS.find((t) => t.id === tab)!.sections;

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <div role="tablist" aria-label="Creatives" className="flex items-center gap-1 border-b border-foreground/[0.07]">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`-mb-px px-4 py-2.5 text-[13px] font-medium border-b-2 transition-colors ${tab === t.id ? "border-primary text-foreground/95" : "border-transparent text-foreground/45 hover:text-foreground/80"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <nav aria-label="Sections" className="flex items-center gap-1 overflow-x-auto">
          {sections.map((l) => (
            <button key={l.id} type="button" onClick={() => jump(l.id)} className="shrink-0 px-2.5 py-1 rounded-full text-xs text-foreground/45 hover:text-primary hover:bg-foreground/[0.04] transition-colors">{l.label}</button>
          ))}
        </nav>
      </div>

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
        <label className="inline-flex items-center gap-1.5 text-[13px] text-foreground/55">
          <input type="checkbox" checked={filter.activeOnly} onChange={(e) => set({ activeOnly: e.target.checked })} /> Active ads only
        </label>
        <label className="inline-flex items-center gap-1.5 text-[13px] text-foreground/55">
          Min spend
          <select className={selectCls} value={filter.minSpend} onChange={(e) => set({ minSpend: Number(e.target.value) })}>
            {[0, 100, 500, 1000].map((v) => <option key={v} value={v}>{v === 0 ? "none" : money(v, 0, cur)}</option>)}
          </select>
        </label>
      </div>

      {partial && (
        <p className="text-[13px] text-warning/80">Ad history is still loading: stored days run from {res.coverage.from} to {res.coverage.to}, the selected range is {res.from} to {res.to}. Numbers fill in over the next Meta syncs.</p>
      )}

      {tab === "overview" && (
        <OverviewTab list={tagged} past={past} built={built} over={over} tax={taxState.taxonomy} products={res.products} from={res.from} to={res.to} levels={res.ladder} currency={cur} brandId={brandId} />
      )}

      {tab === "explore" && (
        <>
          <section id="cr-overview" className="scroll-mt-16 space-y-3">
            <div>
              <h2 className="text-sm font-medium text-foreground/85">Account numbers</h2>
              <p className="text-[13px] text-foreground/40 mt-0.5">Meta's own numbers. Purchases include returning customers, so this ROAS is not the NC ROAS on Performance.</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Stat label="Spend" value={money(over.spend, 0, cur)} />
              <Stat label="Meta ROAS" value={x2(over.roas)} />
              <Stat label="CPA" value={money(over.cpa, 0, cur)} note="spend per Meta purchase" />
              <Stat label="Creatives" value={num(over.creatives)} note={`${num(over.activeCreatives)} with an active ad`} />
              <Stat label="Launched in range" value={num(over.launched)} note="first spend inside the range" />
              <Stat label="Top 5 share" value={pc(over.top5Share)} note="of spend in the 5 biggest creatives" />
              <Stat label="Analysed" value={pc(review.recordedShare)} note={`of spend, ${pc(review.checkedShare)} checked by a person`} />
              <Stat label="No tracking tags" value={pc(over.noUrlTagsShare)} note="of spend on ads without URL tags" />
            </div>
          </section>

          <section id="cr-top" className="scroll-mt-16 space-y-3">
            <div>
              <h2 className="text-sm font-medium text-foreground/85">All creatives</h2>
              <p className="text-[13px] text-foreground/40 mt-0.5">One row per video or image, with every ad that shows it. “vs. campaign” compares with the average of the ad's own campaigns: 1.00 is average. Breakthrough = carries its campaign's spend and still reaches new people (low 7-day frequency). Spend winner = carries it mostly with the same people (frequency above the limit, or not known). Below that share, ROAS against the campaign decides. Not confirmed on new customers; hover for the numbers. Other colours compare with the account average. Hook = 3-second views ÷ impressions. Hold = ThruPlays ÷ 3-second views.</p>
            </div>
            <TopCreatives winnerInput={<LabelRulesInput brandId={brandId} state={taxState} onSaved={setTaxState} />} idOf={(c) => stored[c.key]?.code ?? null} formatOf={formatOf} creatives={built.creatives} base={built.rates} currency={cur} histFrom={res.coverage.from} />
          </section>

          <section id="cr-tests" className="scroll-mt-16 space-y-3">
            <div>
              <h2 className="text-sm font-medium text-foreground/85">Test ladder</h2>
              <p className="text-[13px] text-foreground/40 mt-0.5">
                Creatives whose first spend falls in the chosen days, grouped by ad set. The ladder counts how many passed each spend level since launch.
                Scaling = passed the top level while beating its own campaign. Promising = beats its own campaign with 3+ purchases. Not picked up = live 5+ days under {money(100, 0, cur)}.
                A test only shows here when its first spend lies inside the selected date range.
              </p>
            </div>
            <RecentTests formatOf={formatOf} creatives={built.all} to={res.to} levels={res.ladder} currency={cur} histFrom={res.coverage.from} />
          </section>

          <section id="cr-pages" className="scroll-mt-16 space-y-3">
            <div>
              <h2 className="text-sm font-medium text-foreground/85">Landing pages</h2>
              <p className="text-[13px] text-foreground/40 mt-0.5">The page each ad links to, read from the ad itself. Purchases are Meta-attributed. Use "Evergreen only" to compare pages without promo traffic.</p>
            </div>
            <LandingPages pages={pages} base={built.rates} currency={cur} />
          </section>

          <CreativeTagsView part="explore" brandId={brandId} res={res} built={built} list={tagged} past={past} stored={stored} taxState={taxState} onAccepted={onAccepted} onSaved={onSaved} onTaxonomy={setTaxState} currency={cur} />
        </>
      )}

      {tab === "records" && <CreativeTagsView part="records" brandId={brandId} res={res} built={built} list={tagged} past={past} stored={stored} taxState={taxState} onAccepted={onAccepted} onSaved={onSaved} onTaxonomy={setTaxState} currency={cur} />}
    </div>
  );
}
