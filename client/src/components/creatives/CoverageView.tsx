// client/src/components/creatives/CoverageView.tsx
/** Awareness: the 12 levels and what each holds. Opportunities: what to scale, and which gaps to test next. Rules: shared/performance/coverage.ts. */
import { Fragment, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
import { bodyCls, cardCls, pc, tdCls, thCls, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { valueLabel } from "@shared/performance/adRecord";
import { OPPORTUNITY_RULES, awareness, closeTheGaps, scaleWhatWorks, type GapEntry, type LevelPriority } from "@shared/performance/coverage";
import { rates } from "@shared/performance/creatives";
import { dimLabel, labelOf, type MixDim, type PastCreative, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { AdList, FREQ_TITLE, OutcomeTag, Thumb, VS_TITLE, freq, vs, vsTone } from "./ui";

type Products = Array<{ key: string; label: string }>;
const EMPTY_NOTE: Record<LevelPriority, string> = { first: "Test this first", second: "Test after levels 7–10", third: "Comes last", always: "Should always be on" };
const list3 = (x: string[]): string => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x[x.length - 1]}`);

export function AwarenessView({ list, past, tax, currency }: { past: PastCreative[]; list: TaggedCreative[]; tax: Taxonomy; currency: string }) {
  const rows = useMemo(() => awareness(list, past), [list, past]);
  const [open, setOpen] = useState<string | null>(null);
  const max = Math.max(0.0001, ...rows.map((r) => r.row?.share ?? 0));
  const right = `${tdCls} text-right`, headR = `${thCls} text-right`;
  if (!rows.some((r) => r.row)) return <p className="text-[13px] text-foreground/45">No analysed ads in this selection yet.</p>;
  return (
    <div className={`${cardCls} overflow-x-auto`}>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-foreground/[0.06]">
            <th className={thCls}>Level</th><th className={thCls}>Stage</th><th className={`${thCls} w-40`}>Share of spend</th><th className={headR}>Spend</th><th className={headR}>Creatives</th>
            <th className={headR}>Meta ROAS</th><th className={headR} title={VS_TITLE}>vs. campaign</th><th className={headR} title={FREQ_TITLE}>Freq. 7d</th><th className={headR}>Breakthroughs</th><th className={thCls}>Structures that usually fit</th>
          </tr>
        </thead>
        <tbody className={bodyCls}>
          {rows.map(({ level, stage, priority, row, ranBefore, structures }, i) => (
            <Fragment key={level}>
              <tr onClick={row ? () => setOpen(open === level ? null : level) : undefined}
                className={`border-b border-foreground/[0.04] ${row ? "hover:bg-foreground/[0.02] cursor-pointer" : ""} ${i > 0 && rows[i - 1].stage !== stage ? "border-t border-t-foreground/[0.12]" : ""}`}>
                <td className={`${tdCls} ${row ? "text-foreground/85" : "text-foreground/45"}`}>
                  {row ? (
                    <button type="button" aria-expanded={open === level} onClick={(e) => { e.stopPropagation(); setOpen(open === level ? null : level); }} className="inline-flex items-center gap-2">
                      {open === level ? <ChevronDown size={12} className="text-foreground/35" /> : <ChevronRight size={12} className="text-foreground/35" />}{labelOf(tax, "level", level)}
                    </button>
                  ) : <span className="pl-5">{labelOf(tax, "level", level)}</span>}
                </td>
                <td className={`${tdCls} text-foreground/50`}>{i === 0 || rows[i - 1].stage !== stage ? valueLabel("stage", stage) : ""}</td>
                {row ? (
                  <>
                    <td className={tdCls}><div className="flex items-center gap-2"><div className="h-1.5 w-24 rounded bg-foreground/[0.06]"><div className="h-full rounded bg-[#3987e5]" style={{ width: `${(100 * row.share) / max}%` }} /></div><span>{pc(row.share)}</span></div></td>
                    <td className={`${right} text-foreground/90`}>{money(row.totals.spend, 0, currency)}</td>
                    <td className={right}>{num(row.creatives)}</td>
                    <td className={right}>{x2(row.rates.roas)}</td>
                    <td className={`${right} ${row.creatives < 3 ? "" : vsTone(row.rates.vsCampaign)}`}>{vs(row.rates.vsCampaign)}</td>
                    <td className={right}>{freq(row.rates.frequency)}</td>
                    <td className={right}>{row.breakthroughs ? num(row.breakthroughs) : "—"}</td>
                  </>
                ) : <td colSpan={7} className={`${tdCls} ${priority === "first" || priority === "always" ? "text-warning/90" : "text-foreground/40"}`}>{ranBefore ? "Ran before, not in this selection" : `Never run. ${EMPTY_NOTE[priority]}`}</td>}
                <td className="px-3 py-2 text-[13px] text-foreground/45 min-w-[260px]">{structures.map((s) => valueLabel("structure", s)).join(", ")}</td>
              </tr>
              {open === level && row && (
                <tr className="border-b border-foreground/[0.04] bg-foreground/[0.015]"><td colSpan={10} className="py-3 pl-10 pr-4"><AdList ads={list.filter((t) => t.tags.values.level?.[0] === level)} currency={currency} /></td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Below this many purchases a difference can easily be chance. */
const THIN_PURCHASES = 50;

/** Why a gap is worth a test, in one sentence. */
export function GapWhy({ g, label, productLabel, currency }: { g: GapEntry; label: (d: MixDim, v: string) => string; productLabel: string; currency: string }) {
  const levels = [g.to, ...g.alsoEmpty].sort((a, b) => Number(a) - Number(b));
  return !g.anchor ? <>{levels.length > 1 ? `Levels ${list3(levels)} have` : `Level ${levels[0]} has`} never been run{productLabel ? ` for ${productLabel}` : ""}. The playbook starts every angle on levels 7–10.</>
    : !g.works ? <>“{label(g.anchor.field, g.anchor.value)}” has never been run at level {g.to}, one step colder than this ad.</>
      : <>“{label(g.field, g.to)}” works in {num(g.works.videos)} other ads ({money(g.works.spend, 0, currency)} of spend, <span className={vsTone(g.works.vsCampaign)}>{vs(g.works.vsCampaign)}</span> vs. campaign{g.works.breakthroughs ? `, ${g.works.breakthroughs === 1 ? "one breakthrough" : `${num(g.works.breakthroughs)} breakthroughs`}` : ""}), but never ran with “{label(g.anchor.field, g.anchor.value)}”.</>;
}

function GapRow({ g, n, label, productLabel, currency }: { g: GapEntry; n: number; label: (d: MixDim, v: string) => string; productLabel: string; currency: string }) {
  const t = g.proven;
  const why = <GapWhy g={g} label={label} productLabel={productLabel} currency={currency} />;
  return (
    <div className="flex items-start gap-3 px-3 py-3 border-b border-foreground/[0.05] last:border-b-0">
      <span className="text-[13px] text-foreground/30 w-4 shrink-0 text-right pt-0.5">{n}</span>
      <Thumb url={t.c.thumbnailUrl} size="h-11 w-11" />
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap text-[12px] text-foreground/85">
          <span className="text-foreground/50">{dimLabel(g.field)}:</span>
          <span className="text-foreground/60">{g.from ? label(g.field, g.from) : "nothing specific"}</span><ArrowRight size={12} className="text-primary" /><span className="text-primary">{label(g.field, g.to)}</span>
          {productLabel && <span className="rounded border border-foreground/[0.1] px-1.5 py-0.5 text-[10px] text-foreground/50">{productLabel}</span>}
        </div>
        <div className="text-[13px] text-foreground/55">{why}</div>
        <div className="flex items-center gap-2 flex-wrap text-[13px] text-foreground/45">
          <span>Start from {t.code} · {t.c.name}</span><OutcomeTag c={t.c} /><span>{money(t.c.totals.spend, 0, currency)}, {vs(t.c.rates.vsCampaign)} vs. campaign, frequency {freq(t.c.rates.frequency)}</span>
        </div>
      </div>
    </div>
  );
}

export function OpportunitiesView({ list, past, tax, products, currency }: { past: PastCreative[]; list: TaggedCreative[]; tax: Taxonomy; products: Products; currency: string }) {
  const scale = useMemo(() => scaleWhatWorks(list, tax.maxFrequency), [list, tax.maxFrequency]);
  const gaps = useMemo(() => closeTheGaps(list, tax, past), [list, tax, past]);
  const [open, setOpen] = useState<number | null>(null);
  const label = (d: MixDim, v: string) => labelOf(tax, d, v, products);
  const productLabel = (p: string) => (products.length > 1 ? products.find((x) => x.key === p)?.label ?? "" : "");
  const R = OPPORTUNITY_RULES;
  const right = `${tdCls} text-right`, headR = `${thCls} text-right`;
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-foreground/75">Scale what works</h3>
        <p className="text-[13px] text-foreground/40">At least {R.minVideos} different ads and {money(R.minSpend, 0, currency)} of spend, {Math.round((R.good - 1) * 100)}% or more above their campaigns, but under {pc(R.maxShare)} of the product's spend. What still reaches new people comes first, then the biggest gain.</p>
        {!scale.length ? <p className="text-[13px] text-foreground/45">Nothing meets these rules in this selection. Try a longer date range.</p> : (
          <div className={`${cardCls} overflow-x-auto`}>
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-foreground/[0.06]">
                  <th className={thCls}>What</th><th className={thCls}>Product line</th><th className={headR}>Ads</th><th className={headR}>Spend</th><th className={headR}>Share</th><th className={headR}>Meta ROAS</th><th className={headR} title={VS_TITLE}>vs. campaign</th><th className={headR} title={FREQ_TITLE}>Freq. 7d</th><th className={headR}>Purchases</th>
                </tr>
              </thead>
              <tbody className={bodyCls}>
                {scale.map((e, i) => (
                  <Fragment key={`${e.product}|${e.values.map((v) => v.value).join("|")}`}>
                    <tr className="border-b border-foreground/[0.04] hover:bg-foreground/[0.02] cursor-pointer" onClick={() => setOpen(open === i ? null : i)}>
                      <td className={`${tdCls} text-foreground/85`}>
                        <button type="button" aria-expanded={open === i} onClick={(ev) => { ev.stopPropagation(); setOpen(open === i ? null : i); }} className="inline-flex items-center gap-2 text-left">
                          {open === i ? <ChevronDown size={12} className="text-foreground/35" /> : <ChevronRight size={12} className="text-foreground/35" />}
                          <span>{e.values.map((v, k) => <Fragment key={v.field}>{k > 0 && <span className="text-foreground/35"> + </span>}<span className="text-foreground/40">{dimLabel(v.field)} </span>{label(v.field, v.value)}</Fragment>)}</span>
                        </button>
                      </td>
                      <td className={`${tdCls} text-foreground/55`}>{productLabel(e.product) || "—"}</td>
                      <td className={right}>{num(e.videos)}</td><td className={`${right} text-foreground/90`}>{money(e.totals.spend, 0, currency)}</td><td className={right}>{pc(e.share)}</td>
                      <td className={right}>{x2(e.totals.value / e.totals.spend)}</td><td className={`${right} ${vsTone(e.vsCampaign)}`}>{vs(e.vsCampaign)}</td>
                      <td className={right}>{freq(rates(e.totals).frequency)}{e.warm && <span className="ml-1.5 text-[10px] text-warning/90" title="Mostly shown to the same people again, so its ROAS says little about new customers">warm</span>}</td>
                      <td className={right}>{num(e.totals.purchases)}{e.totals.purchases < THIN_PURCHASES && <span className="ml-1.5 text-[10px] text-warning/80" title={`Under ${THIN_PURCHASES} purchases: the difference can easily be chance`}>thin</span>}</td>
                    </tr>
                    {open === i && <tr className="border-b border-foreground/[0.04] bg-foreground/[0.015]"><td colSpan={9} className="py-3 pl-10 pr-4"><AdList ads={e.ads} currency={currency} /></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-foreground/75">Close the gaps</h3>
        <p className="text-[13px] text-foreground/40">Combinations that never ran at any time in the stored history, one change away from an ad that works. Breakthroughs are used first; spend winners above the frequency limit are not used as a model. Empty warm levels first, then the playbook's order: visual format, profile, sub-angle, structure, angle, one level colder.</p>
        {!gaps.length ? <p className="text-[13px] text-foreground/45">No gaps next to a proven ad in this selection.</p>
          : <div className={cardCls}>{gaps.map((g, i) => <GapRow key={`${g.product}|${g.field}|${g.to}|${g.proven.c.key}`} g={g} n={i + 1} label={label} productLabel={productLabel(g.product)} currency={currency} />)}</div>}
      </div>
    </div>
  );
}
