// client/src/components/creatives/LabelLists.tsx
/** Overview: the ads that matter, one list per label, biggest spend first. A row opens the ad. */
import { useState } from "react";
import { cardCls, pc, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { LABEL_GROUPS, type LabelGroup } from "@shared/performance/creatives";
import type { TaggedCreative } from "@shared/performance/creativeTags";
import type { CutList, LabelShare } from "@shared/performance/pulse";
import { FREQ_TITLE, LABEL_COLOR, Thumb, VS_TITLE, adTone, adTitle, freq, vs } from "./ui";

const SHOWN = 5;
const NOTE: Record<Exclude<LabelGroup, "early">, string> = {
  breakthrough: "Carry their campaign and still reach new people",
  spend: "Carry their campaign, mostly with the same people",
  kpi: "Beat their campaign on a smaller share of spend",
  loser: "Under their campaign's ROAS",
};
const EMPTY: Record<Exclude<LabelGroup, "early">, string> = {
  breakthrough: "No breakthrough in this selection.",
  spend: "No spend winner in this selection.",
  kpi: "No KPI winner in this selection.",
  loser: "No loser in this selection.",
};
const th = "px-1.5 py-1.5 text-[9.5px] font-mono uppercase tracking-wider text-foreground/30 font-normal whitespace-nowrap text-right";
const td = "px-1.5 py-2 text-[12px] whitespace-nowrap text-right text-foreground/70";

function List({ g, cut, currency, onOpen }: { g: LabelShare; cut: CutList | null; currency: string; onOpen: (t: TaggedCreative) => void }) {
  const [all, setAll] = useState(false);
  const def = LABEL_GROUPS.find((x) => x.id === g.id)!, id = g.id as Exclude<LabelGroup, "early">;
  const rows = all ? g.ads : g.ads.slice(0, SHOWN);
  return (
    <div className={`${cardCls} overflow-hidden flex flex-col`} id={`ov-list-${g.id}`}>
      <div className="px-4 pt-3.5 pb-3 border-b border-foreground/[0.06]" style={{ boxShadow: `inset 0 2px 0 ${LABEL_COLOR[g.id]}` }}>
        <div className="flex items-baseline gap-2 flex-wrap">
          <h3 className="text-[14px] font-medium text-foreground/90">{def.plural}</h3>
          <span className="text-[12px] text-foreground/50">{num(g.ads.length)} {g.ads.length === 1 ? "ad" : "ads"} · {pc(g.share)} of spend</span>
        </div>
        <div className="mt-0.5 text-[11px] text-foreground/40">
          {NOTE[id]}{cut && cut.active.length > 0 && <> · <span className="text-destructive/90">{num(cut.active.length)} still running, {money(cut.spend7, 0, currency)} in the last 7 days</span></>}
        </div>
      </div>
      {!g.ads.length ? <p className="px-4 py-4 text-[12px] text-foreground/40">{EMPTY[id]}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-foreground/[0.05]">
                <th className={`${th} !text-left pl-4`}>Ad</th><th className={th}>Spend</th><th className={th} title="Share of its campaign's spend">Share</th>
                <th className={th} title={FREQ_TITLE}>Freq.</th><th className={th}>ROAS</th><th className={`${th} pr-4`} title={VS_TITLE}>vs. camp.</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.c.key} tabIndex={0} role="button" aria-label={`Open ${adTitle(t)}`} onClick={() => onOpen(t)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(t); } }}
                  className="border-b border-foreground/[0.04] last:border-b-0 cursor-pointer hover:bg-foreground/[0.03] focus:outline-none focus-visible:bg-foreground/[0.05]">
                  <td className="pl-4 pr-2 py-2 w-full max-w-0 min-w-[190px]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Thumb url={t.c.thumbnailUrl} size="h-9 w-9" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] text-foreground/85 truncate" title={t.c.name}>{t.code && <span className=" text-foreground/45">{t.code} </span>}{t.c.name}</div>
                        <div className="text-[10.5px] text-foreground/40 truncate">
                          {g.id === "loser" && <span className={t.c.active ? "text-destructive/90" : "text-foreground/35"}>{t.c.active ? "running" : "off"}</span>}
                          {g.id !== "loser" && !t.c.active && <span className="text-foreground/35">off</span>}
                          {t.hookLine && <span className="italic">{g.id === "loser" || !t.c.active ? " · " : ""}“{t.hookLine}”</span>}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className={`${td} text-foreground/90`}>{money(t.c.totals.spend, 0, currency)}</td>
                  <td className={td}>{pc(t.c.campaign.share)}</td>
                  <td className={td}>{freq(t.c.rates.frequency)}</td>
                  <td className={td}>{x2(t.c.rates.roas)}</td>
                  <td className={`${td} pr-4 ${adTone(t.c)}`}>{vs(t.c.rates.vsCampaign)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {g.ads.length > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-auto w-full py-2 text-xs text-primary/80 hover:text-primary border-t border-foreground/[0.06]">
          {all ? `Show the top ${SHOWN}` : `Show all ${num(g.ads.length)}`}
        </button>
      )}
    </div>
  );
}

export function LabelLists({ groups, cut, currency, onOpen }: { groups: LabelShare[]; cut: CutList; currency: string; onOpen: (t: TaggedCreative) => void }) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {groups.filter((g) => g.id !== "early").map((g) => <List key={g.id} g={g} cut={g.id === "loser" ? cut : null} currency={currency} onOpen={onOpen} />)}
    </div>
  );
}
