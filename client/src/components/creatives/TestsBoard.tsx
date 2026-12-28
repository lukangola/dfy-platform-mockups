// client/src/components/creatives/TestsBoard.tsx
/** Overview: recent tests by launch batch, with a line that sums the period and the hit rate per launch week. */
import { useMemo, useState } from "react";
import { SegButton } from "@/components/PerformanceUi";
import { cardCls, pc, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import type { TaggedCreative } from "@shared/performance/creativeTags";
import { hitsByWeek, testBatches, testSummary, testsIn } from "@shared/performance/pulse";
import { StatusTag, Thumb, VS_TITLE, adTitle, vs, vsTone } from "./ui";

const WINDOWS = [7, 14, 30];
const BATCHES = 5;
const th = "px-2 py-1.5 text-[9.5px] font-mono uppercase tracking-wider text-foreground/30 font-normal whitespace-nowrap text-right";
const td = "px-2 py-2 text-[12px] whitespace-nowrap text-right text-foreground/70";
/** "2026-12-18" → "18 Dec" */
const shortDay = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Count({ n, label, tone = "text-foreground/90" }: { n: number; label: string; tone?: string }) {
  return <span className="inline-flex items-baseline gap-1.5"><span className={`text-[20px] font-semibold ${tone}`}>{num(n)}</span><span className="text-[12px] text-foreground/50">{label}</span></span>;
}

export function TestsBoard({ list, from, to, levels, currency, onOpen }: { list: TaggedCreative[]; /** the selected range */ from: string; to: string; levels: number[]; currency: string; onOpen: (t: TaggedCreative) => void }) {
  const [days, setDays] = useState(14);
  const [all, setAll] = useState(false);
  const tests = useMemo(() => testsIn(list, to, days), [list, to, days]);
  const sum = useMemo(() => testSummary(tests, levels), [tests, levels]);
  const batches = useMemo(() => testBatches(tests, levels), [tests, levels]);
  const level = levels[1] ?? levels[0] ?? 1000;
  const weeks = useMemo(() => hitsByWeek(list, from, level).slice(0, 6), [list, from, level]);
  const shown = all ? batches : batches.slice(0, BATCHES);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-x-6 gap-y-2 flex-wrap">
        <div className="inline-flex items-center gap-1">
          {WINDOWS.map((d) => <SegButton key={d} active={days === d} onClick={() => { setDays(d); setAll(false); }}>Last {d} days</SegButton>)}
        </div>
        {sum.launched > 0 && (
          <div className="flex items-baseline gap-x-5 gap-y-1 flex-wrap">
            <Count n={sum.launched} label="launched" />
            <Count n={sum.beat} label="beat their campaign" tone={sum.beat ? "text-ok" : "text-foreground/90"} />
            <Count n={sum.byStatus["Not picked up"]} label="not picked up" tone={sum.byStatus["Not picked up"] ? "text-warning" : "text-foreground/90"} />
            <Count n={sum.byStatus.Stopped} label="stopped" tone="text-foreground/60" />
            <span className="text-[12px] text-foreground/45">{money(sum.spend, 0, currency)} spent · {x2(sum.roas)} ROAS</span>
          </div>
        )}
      </div>

      {!batches.length && <p className="text-[12px] text-foreground/45">No creative had its first spend in the last {days} days (with these filters and inside the selected date range).</p>}

      <div className="space-y-3">
        {shown.map((b) => (
          <div key={b.adset} className={`${cardCls} overflow-hidden`}>
            <div className="flex items-baseline gap-x-3 gap-y-0.5 flex-wrap px-4 py-2.5 border-b border-foreground/[0.06] bg-foreground/[0.015]">
              <span className="text-[13px] font-semibold text-foreground/85">{b.adset || "(no ad set name)"}</span>
              <span className="text-[13px] text-foreground/45">launched {shortDay(b.firstDay)} · {num(b.ads.length)} {b.ads.length === 1 ? "ad" : "ads"} · {money(b.totals.spend, 0, currency)} · {x2(b.roas)} ROAS</span>
              <span className={`ml-auto text-[13px] ${b.beat ? "text-ok" : "text-foreground/35"}`}>{b.beat ? `${num(b.beat)} of ${num(b.ads.length)} beat their campaign` : "none beats its campaign yet"}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-foreground/[0.05]">
                    <th className={`${th} !text-left pl-4`}>Ad</th><th className={`${th} !text-left`}>Status</th><th className={th}>Age</th><th className={th}>Spend</th>
                    <th className={th}>ROAS</th><th className={th} title={VS_TITLE}>vs. camp.</th><th className={`${th} pr-4`}>Purchases</th>
                  </tr>
                </thead>
                <tbody>
                  {b.ads.map(({ t, status }) => (
                    <tr key={t.c.key} tabIndex={0} role="button" aria-label={`Open ${adTitle(t)}`} onClick={() => onOpen(t)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(t); } }}
                      className="border-b border-foreground/[0.04] last:border-b-0 cursor-pointer hover:bg-foreground/[0.03] focus:outline-none focus-visible:bg-foreground/[0.05]">
                      <td className="pl-4 pr-2 py-2 w-full max-w-0 min-w-[200px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Thumb url={t.c.thumbnailUrl} size="h-9 w-9" />
                          <div className="min-w-0 flex-1 text-[12.5px] text-foreground/85 truncate" title={t.c.name}>{t.code && <span className=" text-foreground/45">{t.code} </span>}{t.c.name}</div>
                        </div>
                      </td>
                      <td className="px-2 py-2"><StatusTag status={status} /></td>
                      <td className={td}>{t.c.ageDays == null ? "—" : `${t.c.ageDays} d`}</td>
                      <td className={`${td} text-foreground/90`}>{money(t.c.totals.spend, 0, currency)}</td>
                      <td className={td}>{x2(t.c.rates.roas)}</td>
                      <td className={`${td} ${vsTone(t.c.rates.vsCampaign)}`}>{vs(t.c.rates.vsCampaign)}</td>
                      <td className={`${td} pr-4`}>{num(t.c.totals.purchases)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        {batches.length > BATCHES && (
          <button type="button" onClick={() => setAll((v) => !v)} className="text-xs text-primary/80 hover:text-primary">
            {all ? `Show the newest ${BATCHES} batches` : `Show all ${num(batches.length)} batches`}
          </button>
        )}
      </div>

      {weeks.length > 0 && (
        <div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-foreground/35 mb-2">Hit rate by launch week</div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {weeks.map((w) => (
              <div key={w.week} className={`${cardCls} px-3.5 py-3`}>
                <div className="text-[13px] text-foreground/45">Week of {shortDay(w.week)}</div>
                <div className="mt-1 flex items-baseline gap-1.5"><span className="text-[20px] font-semibold text-foreground/90">{num(w.launched)}</span><span className="text-[11px] text-foreground/45">launched</span></div>
                <div className="mt-2 h-1.5 rounded-full bg-foreground/[0.06] overflow-hidden" aria-hidden><div className="h-full rounded-full bg-ok" style={{ width: `${w.launched ? (w.beat / w.launched) * 100 : 0}%` }} /></div>
                <div className="mt-1.5 text-[13px] text-foreground/55"><span className={w.beat ? "text-ok" : ""}>{num(w.beat)} beat their campaign</span> ({pc(w.launched ? w.beat / w.launched : 0)})</div>
                <div className="text-[13px] text-foreground/40">{num(w.passed)} passed {money(level, 0, currency)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
