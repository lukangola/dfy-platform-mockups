// client/src/components/creatives/MatrixView.tsx
/** Any two fields against each other; a click on a cell lists its ads. */
import { useMemo, useState } from "react";
import { SegButton } from "@/components/PerformanceUi";
import { bodyCls, cardCls, tdCls, thCls } from "@/components/creativesUi";
import { money } from "@shared/performance/engine";
import type { FieldId } from "@shared/performance/adRecord";
import { dimLabel, labelOf, matrix, valuesIn, type MixDim, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { FieldSelect } from "./FieldSelect";
import { AdList, vs, vsTone } from "./ui";

const PRESETS: Array<[FieldId, FieldId]> = [["valence", "intensity"], ["level", "angle"], ["structure", "format"], ["profile", "angle"]];

export function MatrixView({ list, tax, currency }: { list: TaggedCreative[]; tax: Taxonomy; currency: string }) {
  const [[rowDim, colDim], setPair] = useState<[FieldId, FieldId]>(PRESETS[0]);
  const m = useMemo(() => matrix(list, rowDim, colDim, tax), [list, rowDim, colDim, tax]);
  const [open, setOpen] = useState<string | null>(null);
  const max = Math.max(1, ...Object.values(m.cells).map((c) => c.spend));
  const choose = (p: [FieldId, FieldId]) => { setPair(p); setOpen(null); };
  const inCell = (r: string, c: string) => list.filter((t) => valuesIn(t, rowDim).includes(r) && valuesIn(t, colDim).includes(c));
  const pick = (v: MixDim, i: 0 | 1) => { if (v !== "product") choose(i === 0 ? [v, colDim] : [rowDim, v]); };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {PRESETS.map(([a, b]) => <SegButton key={`${a}${b}`} active={rowDim === a && colDim === b} onClick={() => choose([a, b])}>{dimLabel(a)} × {dimLabel(b)}</SegButton>)}
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/55"><FieldSelect value={rowDim} onChange={(v) => pick(v, 0)} label="Rows" /> × <FieldSelect value={colDim} onChange={(v) => pick(v, 1)} label="Columns" /></span>
      </div>
      {!Object.keys(m.cells).length ? <p className="text-xs font-mono text-white/45">No ad in this selection has a value for both fields yet.</p> : (
        <div className={`${cardCls} overflow-x-auto`}>
          <table className="text-left">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className={thCls}>{dimLabel(rowDim)} \ {dimLabel(colDim)}</th>
                {m.cols.map((c) => <th key={c} className={`${thCls} text-center`}>{labelOf(tax, colDim, c)}</th>)}
              </tr>
            </thead>
            <tbody className={bodyCls}>
              {m.rows.map((r) => (
                <tr key={r} className="border-b border-white/[0.04]">
                  <td className={`${tdCls} text-white/80`}>{labelOf(tax, rowDim, r)}</td>
                  {m.cols.map((c) => {
                    const cell = m.cells[`${r}|${c}`];
                    return (
                      <td key={c} className="px-1.5 py-1.5 text-center">
                        {cell ? (
                          <button type="button" aria-expanded={open === `${r}|${c}`} onClick={() => setOpen(open === `${r}|${c}` ? null : `${r}|${c}`)} title="Show the ads" className={`w-full rounded px-2 py-1.5 text-[11px] font-mono text-white/90 ${open === `${r}|${c}` ? "ring-1 ring-cyan-300/70" : "hover:ring-1 hover:ring-white/30"}`} style={{ background: `rgba(57,135,229,${0.12 + 0.5 * (cell.spend / max)})` }}>
                            {money(cell.spend, 0, currency)}<div className="text-[10px] text-white/65"><span className={vsTone(cell.vsCampaign)}>{vs(cell.vsCampaign)}</span> · {cell.creatives} {cell.creatives === 1 ? "ad" : "ads"}</div>
                          </button>
                        ) : <div className="rounded border border-dashed border-white/[0.08] px-2 py-3 text-[10px] font-mono text-white/25">not run</div>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (() => { const [r, c] = open.split("|"); return (
        <div className={`${cardCls} p-3 space-y-2`}>
          <div className="text-[11px] font-mono text-white/70">{labelOf(tax, rowDim, r)} × {labelOf(tax, colDim, c)}</div>
          <AdList ads={inCell(r, c)} currency={currency} />
        </div>
      ); })()}
      <p className="text-[11px] font-mono text-white/40">Cells show spend, ROAS vs. campaign (1.00 is average) and number of creatives; more spend is a stronger blue. {m.leftOut > 0 && `${money(m.leftOut, 0, currency)} of spend is not shown: those ads have no value for one of the two fields.`}</p>
    </div>
  );
}
