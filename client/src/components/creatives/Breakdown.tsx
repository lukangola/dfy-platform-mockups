// client/src/components/creatives/Breakdown.tsx
/** Spend and Meta's numbers per value of any field. Columns sort; a row opens to a second field, and that to its ads. */
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { SegButton } from "@/components/PerformanceUi";
import { bodyCls, cardCls, pc, tdCls, thCls, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { fieldDef, isBrandField } from "@shared/performance/adRecord";
import { concentration, dimLabel, labelOf, mixTable, shownValues, tail, type MixDim, type MixRow, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { FieldSelect } from "./FieldSelect";
import { AdList, FREQ_TITLE, VS_TITLE, colorOf, freq, vs, vsTone } from "./ui";

const QUICK: MixDim[] = ["angle", "subAngle", "profile", "stage", "structure", "format", "creator", "product"];
/** fewer creatives than this are not compared */
const FEW = 3;

interface Col { id: string; label: string; title?: string; of: (r: MixRow) => number | null; show: (r: MixRow, currency: string) => string; tone?: (r: MixRow) => string }
const COLS: Col[] = [
  { id: "creatives", label: "Creatives", of: (r) => r.creatives, show: (r) => num(r.creatives) },
  { id: "spend", label: "Spend", of: (r) => r.totals.spend, show: (r, c) => money(r.totals.spend, 0, c), tone: () => "text-white/90" },
  { id: "share", label: "Share", of: (r) => r.share, show: (r) => pc(r.share) },
  { id: "roas", label: "Meta ROAS", of: (r) => r.rates.roas, show: (r) => x2(r.rates.roas) },
  { id: "vs", label: "vs. campaign", title: VS_TITLE, of: (r) => r.rates.vsCampaign, show: (r) => vs(r.rates.vsCampaign), tone: (r) => (r.creatives < FEW ? "" : vsTone(r.rates.vsCampaign)) },
  { id: "freq", label: "Freq. 7d", title: FREQ_TITLE, of: (r) => r.rates.frequency, show: (r) => freq(r.rates.frequency) },
  { id: "breakthroughs", label: "Breakthroughs", title: "Ads that carry their campaign's spend and still reach new people", of: (r) => r.breakthroughs, show: (r) => (r.breakthroughs ? num(r.breakthroughs) : "—") },
  { id: "cpa", label: "CPA", of: (r) => r.rates.cpa, show: (r, c) => money(r.rates.cpa, 0, c) },
  { id: "aov", label: "AOV", of: (r) => r.rates.aov, show: (r, c) => money(r.rates.aov, 0, c) },
  { id: "cpm", label: "CPM", of: (r) => r.rates.cpm, show: (r, c) => money(r.rates.cpm, 0, c) },
  { id: "hook", label: "Hook", of: (r) => r.rates.hookRate, show: (r) => pc(r.rates.hookRate) },
  { id: "hold", label: "Hold", of: (r) => r.rates.holdRate, show: (r) => pc(r.rates.holdRate) },
  { id: "ctr", label: "CTR", of: (r) => r.rates.ctr, show: (r) => pc(r.rates.ctr) },
  { id: "cvr", label: "Purch / LPV", of: (r) => r.rates.cvr, show: (r) => pc(r.rates.cvr) },
  { id: "unchecked", label: "Unchecked", of: (r) => r.uncheckedShare, show: (r) => pc(r.uncheckedShare), tone: (r) => (r.uncheckedShare > 0 ? "text-amber-300/80" : "text-white/30") },
];
type Sort = { id: string; down: boolean };
/** "Unclear" and "Not analysed" stay last, rows without a value after those with one. */
function sorted(rows: MixRow[], s: Sort): MixRow[] {
  const of = COLS.find((c) => c.id === s.id)!.of;
  return [...rows].sort((a, b) => {
    const x = of(a), y = of(b);
    return tail(a.value) - tail(b.value) || (x == null ? 1 : 0) - (y == null ? 1 : 0) || (s.down ? (y ?? 0) - (x ?? 0) : (x ?? 0) - (y ?? 0));
  });
}

interface RowsProps { list: TaggedCreative[]; dims: MixDim[]; path: string; spend: number; withAi: boolean; sort: Sort; open: Set<string>; toggle: (path: string) => void; tax: Taxonomy; products: Array<{ key: string; label: string }>; currency: string }

function Rows({ list, dims, path, ...p }: RowsProps) {
  const [dim, ...rest] = dims;
  const rows = useMemo(() => sorted(mixTable(list, dim, { includeUnchecked: p.withAi, of: p.spend }), p.sort), [list, dim, p.withAi, p.spend, p.sort]);
  const sub = path !== "";
  return (
    <>
      {rows.map((r) => {
        const here = `${path}/${r.value}`, isOpen = p.open.has(here);
        const inside = () => list.filter((t) => shownValues(t, dim, p.withAi).includes(r.value));
        return (
          <Fragment key={here}>
            <tr className={`border-b border-white/[0.04] hover:bg-white/[0.02] cursor-pointer ${sub ? "bg-white/[0.015]" : ""}`} onClick={() => p.toggle(here)}>
              <td className={`${tdCls} ${sub ? "text-white/65" : "text-white/85"}`}>
                <button type="button" aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); p.toggle(here); }} className={`inline-flex items-center gap-2 ${sub ? "pl-6" : ""}`}>
                  {isOpen ? <ChevronDown size={12} className="text-white/35" /> : <ChevronRight size={12} className="text-white/35" />}
                  <span className="inline-block h-2 w-2 rounded-sm" style={{ background: colorOf(p.tax, dim, r.value, p.products) }} />
                  {labelOf(p.tax, dim, r.value, p.products)}
                  {r.creatives < FEW && <span className="text-[10px] text-white/30" title={`Fewer than ${FEW} creatives: too few to compare`}>few ads</span>}
                </button>
              </td>
              {COLS.map((c) => <td key={c.id} className={`${tdCls} text-right ${c.tone?.(r) ?? ""}`}>{c.show(r, p.currency)}</td>)}
            </tr>
            {isOpen && (rest.length
              ? <Rows list={inside()} dims={rest} path={here} {...p} />
              : <tr className="border-b border-white/[0.04] bg-white/[0.015]"><td colSpan={COLS.length + 1} className={`py-3 pr-4 ${sub ? "pl-16" : "pl-10"}`}><AdList ads={inside()} currency={p.currency} /></td></tr>)}
          </Fragment>
        );
      })}
    </>
  );
}

export function Breakdown({ list, tax, products, currency, confirmed }: { confirmed: boolean; list: TaggedCreative[]; tax: Taxonomy; products: Array<{ key: string; label: string }>; currency: string }) {
  const [dim, setDimState] = useState<MixDim>("angle");
  const [then, setThenState] = useState<MixDim | "">("");
  const [withAi, setWithAi] = useState(true);
  const [sort, setSort] = useState<Sort>({ id: "spend", down: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const setDim = (d: MixDim) => { setDimState(d); if (d === then) setThenState(""); setOpen(new Set()); };
  const setThen = (d: MixDim | "") => { setThenState(d === dim ? "" : d); setOpen(new Set()); };
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const spend = useMemo(() => list.reduce((s, t) => s + t.c.totals.spend, 0), [list]);
  const conc = useMemo(() => concentration(mixTable(list, dim, { includeUnchecked: withAi })), [list, dim, withAi]);
  const several = [dim, then].some((d) => d && d !== "product" && fieldDef(d).kind === "list");
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {QUICK.map((d) => <SegButton key={d} active={dim === d} onClick={() => setDim(d)}>{dimLabel(d)}</SegButton>)}
        <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/55">Any field <FieldSelect value={dim} onChange={setDim} withProduct label="Break down by" /></label>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/55">then by <FieldSelect value={then} onChange={setThen} withProduct none="nothing" label="Then by" /></label>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-white/55">
          <input type="checkbox" checked={withAi} onChange={(e) => setWithAi(e.target.checked)} /> Include unchecked values
        </label>
      </div>
      {conc && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs font-mono text-amber-200">
          {pc(conc.share)} of spend is in one value: {labelOf(tax, dim, conc.value, products)}.
        </div>
      )}
      {!confirmed && dim !== "product" && isBrandField(dim) && <p className="text-[11px] font-mono text-amber-300/80">{dimLabel(dim)} fills in once the lists are confirmed (Analysis, step 2). Structure, format, awareness and the other fixed fields already work.</p>}
      {several && <p className="text-[11px] font-mono text-white/40">An ad can have several values here and counts in each row, so the shares add up to more than 100%.</p>}
      <div className={`${cardCls} overflow-x-auto`}>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-white/[0.06]">
              <th className={thCls}>{dimLabel(dim)}{then ? `, then ${dimLabel(then).toLowerCase()}` : ""}</th>
              {COLS.map((c) => (
                <th key={c.id} className={`${thCls} text-right`} aria-sort={sort.id === c.id ? (sort.down ? "descending" : "ascending") : undefined}>
                  <button type="button" title={c.title ?? `Sort by ${c.label}`} onClick={() => setSort((s) => ({ id: c.id, down: s.id === c.id ? !s.down : true }))} className={`uppercase tracking-wider hover:text-white/70 ${sort.id === c.id ? "text-cyan-300" : ""}`}>
                    {c.label}{sort.id === c.id ? (sort.down ? " ↓" : " ↑") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={bodyCls}>
            <Rows list={list} dims={then ? [dim, then] : [dim]} path="" spend={spend} withAi={withAi} sort={sort} open={open} toggle={toggle} tax={tax} products={products} currency={currency} />
          </tbody>
        </table>
      </div>
    </div>
  );
}
