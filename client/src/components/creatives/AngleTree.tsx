// client/src/components/creatives/AngleTree.tsx
/** Overview: where the spend is by message. Product line → angle → sub-angle → ads; a row opens the level below. */
import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Star } from "lucide-react";
import { SegButton } from "@/components/PerformanceUi";
import { cardCls, pc } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { labelOf, tail, type MixRow, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import type { ProductAngles } from "@shared/performance/pulse";
import { OutcomeTag, Thumb, VS_TITLE, adTone, adTitle, colorOf, freq, vs, vsTone } from "./ui";

type Products = Array<{ key: string; label: string }>;
/** fewer creatives than this are not compared */
const FEW = 3;
const th = "px-2 py-1.5 text-[9.5px] font-mono uppercase tracking-wider text-foreground/30 font-normal whitespace-nowrap text-right";
const td = "px-2 py-2 text-[12px] whitespace-nowrap text-right text-foreground/70";

function Numbers({ row, currency }: { row: MixRow; currency: string }) {
  return (
    <>
      <td className={`${td} text-foreground/90`}>{money(row.totals.spend, 0, currency)}</td>
      <td className={td}>{pc(row.share)}</td>
      <td className={td}>{num(row.creatives)}</td>
      <td className={`${td} ${row.creatives < FEW ? "" : vsTone(row.rates.vsCampaign)}`} title={row.creatives < FEW ? `Fewer than ${FEW} ads: too few to compare` : undefined}>{vs(row.rates.vsCampaign)}</td>
      <td className={`${td} pr-4`}>{row.breakthroughs ? <span className="inline-flex items-center gap-1 text-ok"><Star size={11} fill="currentColor" />{num(row.breakthroughs)}</span> : <span className="text-foreground/25">—</span>}</td>
    </>
  );
}

export function AngleTree({ tree, tax, products, currency, onOpen }: { tree: ProductAngles[]; tax: Taxonomy; products: Products; currency: string; onOpen: (t: TaggedCreative) => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const p = tree.find((x) => x.product === pick) ?? tree[0];
  if (!p || !p.angles.some((a) => tail(a.value) === 0)) return <p className="text-[12px] text-foreground/45">No analysed ads in this selection yet. Angles fill in once the ads have records (Records → Analysis).</p>;
  // bars compare the analysed angles; "Not analysed" can be bigger than all of them and is cut at full width
  const max = Math.max(0.0001, ...p.angles.filter((a) => tail(a.value) === 0).map((a) => a.row.share));
  const product = (key: string) => labelOf(tax, "product", key, products);

  return (
    <div className="space-y-3">
      {tree.length > 1 && (
        <div className="flex items-center gap-1 flex-wrap">
          {tree.map((x) => <SegButton key={x.product} active={x.product === p.product} onClick={() => { setPick(x.product); setOpen(new Set()); }}>{product(x.product)} <span className="text-foreground/40">· {money(x.spend, 0, currency)}</span></SegButton>)}
        </div>
      )}
      <div className={`${cardCls} overflow-x-auto`}>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-foreground/[0.06]">
              <th className={`${th} !text-left pl-4`}>Angle, then sub-angle</th><th className={th}>Spend</th><th className={th} title={`Of the spend of ${product(p.product)} in this selection`}>Share</th><th className={th}>Ads</th>
              <th className={th} title={VS_TITLE}>vs. camp.</th><th className={`${th} pr-4`} title="Ads that carry their campaign's spend and still reach new people">Breakthroughs</th>
            </tr>
          </thead>
          <tbody>
            {p.angles.map((a) => {
              const ak = `${p.product}/${a.value}`, aOpen = open.has(ak), muted = tail(a.value) > 0;
              return (
                <Fragment key={ak}>
                  <tr className="border-b border-foreground/[0.05] cursor-pointer hover:bg-foreground/[0.03]" onClick={() => toggle(ak)}>
                    <td className="pl-4 pr-2 py-2.5 min-w-[280px]">
                      <button type="button" aria-expanded={aOpen} onClick={(e) => { e.stopPropagation(); toggle(ak); }} className="flex items-center gap-2 text-left w-full">
                        {aOpen ? <ChevronDown size={13} className="text-foreground/40 shrink-0" /> : <ChevronRight size={13} className="text-foreground/40 shrink-0" />}
                        <span className={`text-[13px] font-medium ${muted ? "text-foreground/45" : "text-foreground/90"}`}>{labelOf(tax, "angle", a.value, products)}</span>
                      </button>
                      <div className="mt-1.5 ml-[21px] h-1.5 rounded-full bg-foreground/[0.05] overflow-hidden" aria-hidden>
                        <div className="h-full rounded-full" style={{ width: `${Math.min(1, a.row.share / max) * 100}%`, background: muted ? "rgba(255,255,255,0.18)" : colorOf(tax, "angle", a.value, products) }} />
                      </div>
                    </td>
                    <Numbers row={a.row} currency={currency} />
                  </tr>
                  {aOpen && a.subs.map((s) => {
                    const sk = `${ak}/${s.value}`, sOpen = open.has(sk);
                    return (
                      <Fragment key={sk}>
                        <tr className="border-b border-foreground/[0.04] bg-foreground/[0.015] cursor-pointer hover:bg-foreground/[0.035]" onClick={() => toggle(sk)}>
                          <td className="pl-10 pr-2 py-2">
                            <button type="button" aria-expanded={sOpen} onClick={(e) => { e.stopPropagation(); toggle(sk); }} className="flex items-center gap-2 text-left">
                              {sOpen ? <ChevronDown size={12} className="text-foreground/35 shrink-0" /> : <ChevronRight size={12} className="text-foreground/35 shrink-0" />}
                              <span className={`text-[12.5px] ${tail(s.value) > 0 || s.value === "none" ? "text-foreground/45" : "text-foreground/75"}`}>{labelOf(tax, "subAngle", s.value, products)}</span>
                            </button>
                          </td>
                          <Numbers row={s.row} currency={currency} />
                        </tr>
                        {sOpen && s.ads.map((t) => (
                          <tr key={`${sk}/${t.c.key}`} tabIndex={0} role="button" aria-label={`Open ${adTitle(t)}`} onClick={() => onOpen(t)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(t); } }}
                            className="border-b border-foreground/[0.03] bg-foreground/[0.03] cursor-pointer hover:bg-foreground/[0.055] focus:outline-none focus-visible:bg-foreground/[0.07]">
                            <td className="pl-[68px] pr-2 py-1.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Thumb url={t.c.thumbnailUrl} size="h-8 w-8" />
                                <span className="text-[12px] text-foreground/80 truncate max-w-[260px]" title={t.c.name}>{t.code && <span className=" text-foreground/45">{t.code} </span>}{t.c.name}</span>
                                <OutcomeTag c={t.c} />
                              </div>
                            </td>
                            <td className={`${td} text-foreground/85`}>{money(t.c.totals.spend, 0, currency)}</td>
                            <td className={td}>{pc(p.spend > 0 ? t.c.totals.spend / p.spend : 0)}</td>
                            <td className={`${td} text-foreground/40`} title="7-day frequency">f {freq(t.c.rates.frequency)}</td>
                            <td className={`${td} ${adTone(t.c)}`}>{vs(t.c.rates.vsCampaign)}</td>
                            <td className={`${td} pr-4`} />
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
