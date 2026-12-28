// client/src/components/creatives/OverviewTab.tsx
/**
 * Creatives → Overview: how the account is doing, in a few seconds.
 *   Right now             three sentences from fixed rules, four numbers, spend by label
 *   Top ads               four lists by label
 *   Recent tests          by launch batch
 *   Suggested iterations  what to brief next
 *   Angles                angle → sub-angle → ads
 * Any ad opens the side panel (AdPanel). Rules: shared/performance/pulse.ts.
 * Spec: docs/superpowers/specs/2026-12-23-creatives-overview-design.md
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Lightbulb, Scissors, TrendingUp, type LucideIcon } from "lucide-react";
import { getCreativeBriefs, writeCreativeBrief } from "@/lib/api";
import { cardCls, pc, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { DEFAULT_MAX_FREQUENCY, LABEL_GROUPS, type CreativesBuild, type Overview } from "@shared/performance/creatives";
import { dimLabel, labelOf, tail, type PastCreative, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import type { BriefEntry, BriefRequest } from "@shared/performance/iterationBrief";
import { angleTree, byLabel, suggestedIterations, toCut, type ProductAngles } from "@shared/performance/pulse";
import { AdPanel } from "./AdPanel";
import { AngleTree } from "./AngleTree";
import { IterationsList } from "./IterationsList";
import { LabelLists } from "./LabelLists";
import { TestsBoard } from "./TestsBoard";
import { LABEL_COLOR, Section, adTitle, freq, vs } from "./ui";

export const OVERVIEW_SECTIONS = [
  { id: "ov-now", label: "Right now" },
  { id: "ov-top", label: "Top ads" },
  { id: "ov-tests", label: "Recent tests" },
  { id: "ov-iterations", label: "Suggested iterations" },
  { id: "ov-angles", label: "Angles" },
];

type Products = Array<{ key: string; label: string }>;
const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

function Insight({ icon: Icon, title, color, to, more, children }: { icon: LucideIcon; title: string; color: string; to: string; more: string; children: ReactNode }) {
  return (
    <div className={`${cardCls} relative overflow-hidden p-4 pl-5 flex flex-col`}>
      <div className="absolute left-0 top-0 h-full w-[3px]" style={{ background: color }} aria-hidden />
      <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider" style={{ color }}><Icon size={13} /> {title}</div>
      <p className="mt-2 text-[13.5px] leading-relaxed text-foreground/65 flex-1">{children}</p>
      <button type="button" onClick={() => jump(to)} className="mt-3 self-start text-xs text-foreground/40 hover:text-primary">{more} ↓</button>
    </div>
  );
}
const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-foreground/90">{children}</b>;
function AdLink({ t, onOpen }: { t: TaggedCreative; onOpen: (t: TaggedCreative) => void }) {
  return <button type="button" onClick={() => onOpen(t)} className="font-medium text-foreground/90 underline decoration-foreground/20 underline-offset-2 hover:decoration-primary hover:text-foreground text-left">{adTitle(t)}</button>;
}

/** The angle with the most breakthroughs, across product lines; null when there is no breakthrough with an angle. */
function topAngle(tree: ProductAngles[]): { product: string; value: string; breakthroughs: number } | null {
  let best: { product: string; value: string; breakthroughs: number; spend: number } | null = null;
  for (const p of tree) for (const a of p.angles) {
    if (tail(a.value) > 0 || a.value === "none" || !a.row.breakthroughs) continue;
    if (!best || a.row.breakthroughs > best.breakthroughs || (a.row.breakthroughs === best.breakthroughs && a.row.totals.spend > best.spend)) best = { product: p.product, value: a.value, breakthroughs: a.row.breakthroughs, spend: a.row.totals.spend };
  }
  return best;
}

export function OverviewTab({ list, past, built, over, tax, products, from, to, levels, currency, brandId }: {
  /** every creative with spend in the range, after the filters */
  list: TaggedCreative[]; past: PastCreative[]; built: CreativesBuild; over: Overview; tax: Taxonomy; products: Products;
  from: string; to: string; levels: number[]; currency: string; brandId: string;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const onOpen = useCallback((t: TaggedCreative) => setOpenKey(t.c.key), []);
  const onClose = useCallback(() => setOpenKey(null), []);
  const groups = useMemo(() => byLabel(list), [list]);
  const [bt, spendW, kpi, losers] = groups;
  const cut = useMemo(() => toCut(losers.ads), [losers]);
  const iterations = useMemo(() => suggestedIterations(list, tax, past), [list, tax, past]);
  const tree = useMemo(() => angleTree(list, products), [list, products]);
  const angle = useMemo(() => topAngle(tree), [tree]);
  const opened = openKey ? list.find((t) => t.c.key === openKey) ?? null : null;
  // briefs already written for this brand, by suggestion key; a failed load only hides them (the button then finds the card again)
  const [briefs, setBriefs] = useState<Record<string, BriefEntry>>({});
  useEffect(() => {
    let cancelled = false;
    setBriefs({});
    getCreativeBriefs(brandId).then((r) => { if (!cancelled) setBriefs(Object.fromEntries(r.briefs.map((b) => [b.iteration.key, b]))); }).catch(() => {});
    return () => { cancelled = true; };
  }, [brandId]);
  const onWrite = useCallback(async (request: BriefRequest) => {
    const { entry } = await writeCreativeBrief(brandId, request, from, to);
    setBriefs((m) => ({ ...m, [entry.iteration.key]: entry }));
  }, [brandId, from, to]);
  const label = (d: Parameters<typeof labelOf>[1], v: string) => labelOf(tax, d, v, products);
  const first = iterations[0];
  const labelled = groups.filter((g) => g.id !== "early").some((g) => g.ads.length > 0);

  return (
    <>
      <Section id="ov-now" title="Right now" note="Written by fixed rules from Meta's numbers in this selection, not by AI. Purchases include returning customers.">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <Insight icon={TrendingUp} title="What works" color={LABEL_COLOR.breakthrough} to="ov-top" more="The four lists">
            {bt.ads.length > 0 ? (
              <>
                <B>{num(bt.ads.length)} {bt.ads.length === 1 ? "breakthrough carries" : "breakthroughs carry"} {pc(bt.share)}</B> of spend. The biggest is <AdLink t={bt.ads[0]} onOpen={onOpen} />: {pc(bt.ads[0].c.campaign.share)} of its campaign at a frequency of {freq(bt.ads[0].c.campaign.frequency)}.
                {angle && <> {angle.breakthroughs === bt.ads.length && bt.ads.length > 1 ? "All of them run" : `${num(angle.breakthroughs)} of them ${angle.breakthroughs === 1 ? "runs" : "run"}`} on <B>{products.length > 1 ? `${label("product", angle.product)} · ` : ""}{label("angle", angle.value)}</B>.</>}
              </>
            ) : spendW.ads.length + kpi.ads.length > 0 ? (
              <>
                <B>No breakthrough</B> in this selection: no ad carries its campaign while still reaching new people.
                {spendW.ads.length > 0 && <> <B>{num(spendW.ads.length)} spend {spendW.ads.length === 1 ? "winner carries" : "winners carry"} {pc(spendW.share)}</B> of spend, mostly with the same people; the biggest is <AdLink t={spendW.ads[0]} onOpen={onOpen} />.</>}
                {kpi.ads.length > 0 && <> <B>{num(kpi.ads.length)} KPI {kpi.ads.length === 1 ? "winner holds" : "winners hold"} {pc(kpi.share)}</B>{spendW.ads.length === 0 && <>; the biggest is <AdLink t={kpi.ads[0]} onOpen={onOpen} /> at {vs(kpi.ads[0].c.rates.vsCampaign)} against its campaign</>}.</>}
              </>
            ) : <>No ad has a label yet. A label needs 7 days and {num(1000)} of spend; try a longer date range.</>}
          </Insight>

          <Insight icon={Lightbulb} title="Opportunity" color={LABEL_COLOR.kpi} to="ov-iterations" more={iterations.length > 1 ? `All ${num(iterations.length)} suggestions` : "Suggested iterations"}>
            {!first ? <>No suggestion yet. It needs a proven ad with a record: analyse more ads under Records, or pick a longer date range.</>
              : first.kind === "gap" ? (
                <>
                  Brief <AdLink t={first.ad} onOpen={onOpen} /> again with one change: <B>{dimLabel(first.gap.field).toLowerCase()} {first.gap.from ? `${label(first.gap.field, first.gap.from)} → ` : "→ "}{label(first.gap.field, first.gap.to)}</B>.
                  {first.gap.anchor ? " That combination has never run." : ` That level has never run${products.length > 1 ? ` for ${label("product", first.gap.product)}` : ""}.`}
                </>
              ) : (
                <>Give <AdLink t={first.ad} onOpen={onOpen} /> <B>new hooks</B>: it carries {pc(first.ad.c.campaign.share)} of its campaign at a frequency of {freq(first.frequency)} (limit {tax.maxFrequency ?? DEFAULT_MAX_FREQUENCY}), so the same people see it again.</>
              )}
          </Insight>

          <Insight icon={Scissors} title="To cut" color={LABEL_COLOR.loser} to="ov-list-loser" more="The losers list">
            {cut.active.length > 0 ? (
              <>
                <B>{num(cut.active.length)} {cut.active.length === 1 ? "loser still runs" : "losers still run"}</B> and spent <B>{money(cut.spend7, 0, currency)}</B> in the last 7 days. The biggest right now is <AdLink t={cut.active[0]} onOpen={onOpen} />: {money(cut.active[0].c.spend7, 0, currency)} in 7 days at {vs(cut.active[0].c.rates.vsCampaign)} against its campaign.
              </>
            ) : losers.ads.length > 0 ? <>No loser is running. {num(losers.ads.length)} {losers.ads.length === 1 ? "loser" : "losers"} in this date range {losers.ads.length === 1 ? "is" : "are"} already off.</>
              : <>No loser in this selection.</>}
          </Insight>
        </div>

        <div className={`${cardCls} px-4 py-3.5`}>
          <div className="flex items-end gap-x-8 gap-y-2 flex-wrap">
            {[["Spend", money(over.spend, 0, currency)], ["Meta ROAS", x2(over.roas)], ["Cost per purchase", money(over.cpa, 0, currency)], ["Running creatives", `${num(over.activeCreatives)} of ${num(over.creatives)}`]].map(([k, v]) => (
              <div key={k}><div className="text-[10px] font-mono uppercase tracking-wider text-foreground/35">{k}</div><div className="text-[19px] font-semibold text-foreground/90">{v}</div></div>
            ))}
          </div>
          <div className="mt-3.5 text-[10px] font-mono uppercase tracking-wider text-foreground/35">Spend by label</div>
          <div className="mt-1.5 flex h-3 gap-[2px]" role="img" aria-label={groups.map((g) => `${LABEL_GROUPS.find((x) => x.id === g.id)!.plural} ${pc(g.share)}`).join(", ")}>
            {groups.filter((g) => g.share > 0).map((g) => <div key={g.id} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${g.share * 100}%`, minWidth: 3, background: LABEL_COLOR[g.id] }} title={`${LABEL_GROUPS.find((x) => x.id === g.id)!.plural}: ${pc(g.share)} of spend`} />)}
          </div>
          <div className="mt-2 flex items-center gap-x-5 gap-y-1 flex-wrap">
            {groups.map((g) => (
              <span key={g.id} className="inline-flex items-center gap-1.5 text-[11.5px] text-foreground/60">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: LABEL_COLOR[g.id] }} aria-hidden />
                {LABEL_GROUPS.find((x) => x.id === g.id)!.plural} <span className=" text-foreground/85">{pc(g.share)}</span> <span className=" text-foreground/35">{num(g.ads.length)} {g.ads.length === 1 ? "ad" : "ads"}</span>
              </span>
            ))}
          </div>
          {!labelled && <p className="mt-2 text-[11px] text-foreground/40">Too early = live for less than 7 days, under {num(1000)} of spend, or in a campaign without purchases.</p>}
        </div>
      </Section>

      <Section id="ov-top" title="Top ads" note="One list per label, biggest spend first. Share = the ad's share of its campaign's spend. Freq. = how often a person saw it in 7 days. vs. camp. = its ROAS against its campaign's average (1.00 is average). Click an ad for the reasons.">
        <LabelLists groups={groups} cut={cut} currency={currency} onOpen={onOpen} />
      </Section>

      <Section id="ov-tests" title="Recent tests" note="Creatives whose first spend falls in the chosen days, grouped by the ad set they launched in, newest first. Promising = beats its own campaign with 3 or more purchases. Scaling = the same after passing the top spend level. Not picked up = live 5+ days under 100 of spend.">
        <TestsBoard list={list} from={from} to={to} levels={levels} currency={currency} onOpen={onOpen} />
      </Section>

      <Section id="ov-iterations" title="Suggested iterations" note="What to brief next, each built on one ad. From breakthroughs and other proven ads: one field changed to a value that never ran with it. From spend winners above the frequency limit: new hooks. Losers get no suggestion until a teardown names what is wrong. These point at where to test; they are not proof. “Write brief” has Claude write the hooks and the script and creates an Ad Pipeline card; it runs only when you click.">
        <IterationsList items={iterations} briefs={briefs} onWrite={onWrite} tax={tax} products={products} currency={currency} onOpen={onOpen} />
      </Section>

      <Section id="ov-angles" title="Angles" note="The main reason to buy, then the sub-angle below it, then the ads. Share is of the product line's spend. Open a row for the level below.">
        <AngleTree tree={tree} tax={tax} products={products} currency={currency} onOpen={onOpen} />
      </Section>

      {opened && <AdPanel t={opened} base={built.rates} brandId={brandId} tax={tax} products={products} currency={currency} onClose={onClose} />}
    </>
  );
}
