// client/src/components/creatives/ListsEditor.tsx
/** The brand's lists: angles with sub-angles, profiles, desires, mechanisms, creators, product codes. Edit, then confirm. */
import { useEffect, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { SegButton } from "@/components/PerformanceUi";
import { cardCls } from "@/components/creativesUi";
import { anglesFor, fitsProduct, mergeTaxonomy, productCodeOf, toCode, type AngleItem, type CreatorItem, type TaxItem, type Taxonomy, type TaxonomyState } from "@shared/performance/creativeTags";
import { ActionButton, inputCls } from "./ui";

const addCls = "inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300/70 hover:text-cyan-300";
const headCls = "text-[10px] font-mono uppercase tracking-wider text-white/35 mb-2";

type Products = Array<{ key: string; label: string }>;
/** "GGK & single bundle products" → "GGK": the switches repeat on every row */
const shortLabel = (label: string): string => label.split(/\s+(?:&|and|\+)\s+|\s*[(,]/)[0] || label;

/** Which front-end offers an angle or sub-angle is for. At least one stays on; all on = every product line. */
function ProductChips({ item, products, onChange }: { item: TaxItem; products: Products; onChange: (p: string[] | undefined) => void }) {
  if (products.length < 2) return null;
  const on = products.filter((p) => !item.products?.length || item.products.includes(p.key)).map((p) => p.key);
  const toggle = (key: string) => {
    const next = products.map((p) => p.key).filter((k) => (k === key ? !on.includes(k) : on.includes(k)));
    if (next.length) onChange(next.length === products.length ? undefined : next);
  };
  return (
    <div className="inline-flex gap-1">
      {products.map((p) => (
        <button key={p.key} type="button" aria-pressed={on.includes(p.key)} onClick={() => toggle(p.key)} title={`Used for ${p.label}`}
          className={`rounded border px-1.5 py-1 text-[10px] font-mono ${on.includes(p.key) ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-200" : "border-white/[0.08] text-white/30 hover:text-white/60"}`}>{shortLabel(p.label)}</button>
      ))}
    </div>
  );
}

function ItemRows({ items, onChange, nameOf, addLabel = "Add", products, view = null }: {
  items: TaxItem[]; onChange: (next: TaxItem[]) => void; nameOf: (key: string) => string; addLabel?: string | null;
  /** given = the entries carry product lines */ products?: Products; /** show only entries of this product line */ view?: string | null;
}) {
  const set = (i: number, patch: Partial<TaxItem>) => onChange(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-1.5">
      {items.map((it, i) => (view && !fitsProduct(it, view) ? null :
        <div key={i} className="flex items-start gap-2 flex-wrap">
          <input className={`${inputCls} w-28`} value={it.code} onChange={(e) => set(i, { code: toCode(e.target.value) })} aria-label="Code" />
          <input className={`${inputCls} w-56`} value={it.label} onChange={(e) => set(i, { label: e.target.value })} aria-label="Label" />
          <input className={`${inputCls} flex-1 min-w-[240px]`} value={it.definition} onChange={(e) => set(i, { definition: e.target.value })} aria-label="Definition" />
          {products && <ProductChips item={it} products={products} onChange={(p) => set(i, { products: p })} />}
          <button type="button" onClick={() => onChange(items.filter((_, k) => k !== i))} className="p-1 text-white/30 hover:text-rose-300" aria-label={`Remove ${it.label || "entry"}`}><Trash2 size={12} /></button>
          {it.examples?.length ? <div className="basis-full pl-1 text-[10px] font-mono text-white/35">e.g. {it.examples.slice(0, 3).map(nameOf).join(" · ")}</div> : null}
        </div>
      ))}
      {addLabel && <button type="button" onClick={() => onChange([...items, { code: "", label: "", definition: "", ...(view ? { products: [view] } : {}) }])} className={addCls}><Plus size={11} /> {addLabel}</button>}
    </div>
  );
}

const PLAIN = [["profiles", "Customer profiles", "Add profile"], ["desires", "Desires", "Add desire"], ["mechanisms", "Mechanisms", "Add mechanism"]] as const;

export function ListsEditor({ state, products, nameOf, onSave, saving }: {
  state: TaxonomyState; products: Products; nameOf: (key: string) => string;
  onSave: (t: Taxonomy, confirm: boolean, dropPending: boolean) => void; saving: boolean;
}) {
  const [draft, setDraft] = useState<Taxonomy>(state.taxonomy);
  const [merged, setMerged] = useState(false);
  /** the product line whose angle list is shown; null = all angles */
  const [view, setView] = useState<string | null>(null);
  // reset the draft only when the stored lists themselves changed (not on every page reload): edits in progress survive
  useEffect(() => { setDraft(state.taxonomy); setMerged(false); }, [state.status, state.proposedAt, state.confirmedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = state.pending ?? null;
  const fresh = (k: "angles" | "profiles") => (pending ? pending[k].filter((a) => !draft[k].some((x) => x.code === a.code)).length : 0);
  const save = (confirm: boolean) => onSave(draft, confirm, merged);
  const setAngles = (angles: AngleItem[]) => setDraft((d) => ({ ...d, angles }));
  const setCreator = (i: number, patch: Partial<CreatorItem>) => setDraft((d) => ({ ...d, creators: d.creators.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
  return (
    <div className={`${cardCls} p-4 space-y-5`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-[11px] font-mono text-white/55">
          {state.status === "proposed" ? "Proposed from the ad records. Merge, rename or drop entries, then confirm. Every ad is then put onto these lists." : "Lists in use. After saving, every ad is put onto the changed lists again. That only reads the records, not the videos."}
        </div>
        <div className="flex items-center gap-2">
          {state.status === "proposed" && <ActionButton onClick={() => save(false)} disabled={saving}>Save draft</ActionButton>}
          <ActionButton onClick={() => save(true)} disabled={saving || !draft.angles.length || !draft.profiles.length}><Check size={12} /> {state.status === "confirmed" ? "Save lists" : "Confirm lists"}</ActionButton>
        </div>
      </div>
      {pending && !merged && (
        <div className="rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-[11px] font-mono text-cyan-200 flex items-center gap-3 flex-wrap">
          A newer proposal ({state.proposedAt?.slice(0, 10)}) has {fresh("angles")} angles and {fresh("profiles")} profiles your lists do not have. Your lists stay in use until you merge.
          <button type="button" className="underline hover:text-white" onClick={() => { setDraft((d) => mergeTaxonomy(d, pending)); setMerged(true); }}>Merge into the editor</button>
          <button type="button" className="underline hover:text-white" onClick={() => onSave(state.taxonomy, false, true)}>Drop it</button>
        </div>
      )}
      {merged && <div className="text-[11px] font-mono text-cyan-300/80">Merged into the editor below (new entries at the end of each list). Review, then save.</div>}
      <div>
        <div className={headCls}>Angles and sub-angles</div>
        {products.length > 1 && (
          <div className="flex items-center gap-1 flex-wrap mb-3">
            <SegButton active={view === null} onClick={() => setView(null)}>All angles ({draft.angles.length})</SegButton>
            {products.map((p) => <SegButton key={p.key} active={view === p.key} onClick={() => setView(p.key)}>{shortLabel(p.label)} ({anglesFor(draft, p.key).length})</SegButton>)}
            <span className="text-[10px] font-mono text-white/35 ml-2">Each front-end offer has its own list. The switches on the right say which offers use an entry.</span>
          </div>
        )}
        <div className="space-y-4">
          {draft.angles.map((a, i) => (view && !fitsProduct(a, view) ? null :
            <div key={i} className="border-l border-white/[0.08] pl-3">
              <ItemRows items={[a]} nameOf={nameOf} addLabel={null} products={products} onChange={(next) => setAngles(next.length ? draft.angles.map((x, k) => (k === i ? { ...x, ...next[0] } : x)) : draft.angles.filter((_, k) => k !== i))} />
              <div className="pl-6 mt-1.5">
                <ItemRows items={a.subAngles} nameOf={nameOf} addLabel="Add sub-angle" products={products} view={view} onChange={(subAngles) => setAngles(draft.angles.map((x, k) => (k === i ? { ...x, subAngles } : x)))} />
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setAngles([...draft.angles, { code: "", label: "", definition: "", subAngles: [], ...(view ? { products: [view] } : {}) }])} className={addCls}><Plus size={11} /> Add angle</button>
        </div>
      </div>
      {PLAIN.map(([k, label, add]) => (
        <div key={k}>
          <div className={headCls}>{label}</div>
          <ItemRows items={draft[k]} nameOf={nameOf} addLabel={add} onChange={(next) => setDraft((d) => ({ ...d, [k]: next }))} />
        </div>
      ))}
      <div>
        <div className={headCls}>Creators (aliases = other spellings in ad names, comma separated)</div>
        <div className="space-y-1.5">
          {draft.creators.map((c, i) => (
            <div key={i} className="flex items-center gap-2 flex-wrap">
              <input className={`${inputCls} w-28`} value={c.code} onChange={(e) => setCreator(i, { code: toCode(e.target.value) })} aria-label="Code" />
              <input className={`${inputCls} w-56`} value={c.label} onChange={(e) => setCreator(i, { label: e.target.value })} aria-label="Name" />
              <AliasInput value={c.aliases} onChange={(aliases) => setCreator(i, { aliases })} />
              <button type="button" onClick={() => setDraft((d) => ({ ...d, creators: d.creators.filter((_, k) => k !== i) }))} className="p-1 text-white/30 hover:text-rose-300" aria-label={`Remove ${c.label}`}><Trash2 size={12} /></button>
            </div>
          ))}
          <button type="button" onClick={() => setDraft((d) => ({ ...d, creators: [...d.creators, { code: "", label: "", definition: "", aliases: [] }] }))} className={addCls}><Plus size={11} /> Add creator</button>
        </div>
      </div>
      {products.length > 0 && (
        <div>
          <div className={headCls}>Product code in ad names</div>
          <div className="flex items-center gap-4 flex-wrap">
            {products.map((p) => (
              <label key={p.key} className="inline-flex items-center gap-2 text-[11px] font-mono text-white/55">
                {p.label}
                <input className={`${inputCls} w-20`} value={draft.productCodes?.[p.key] ?? productCodeOf(draft, p.key)}
                  onChange={(e) => setDraft((d) => ({ ...d, productCodes: { ...(d.productCodes ?? {}), [p.key]: toCode(e.target.value) } }))} />
              </label>
            ))}
            <span className="text-[10px] font-mono text-white/35">Ads in no product line (promo, retargeting) get BOTH.</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** Keeps what is typed (a trailing comma included) and hands out clean codes. */
function AliasInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  const parse = (s: string) => s.split(",").map(toCode).filter(Boolean);
  useEffect(() => { if (parse(text).join() !== value.join()) setText(value.join(", ")); }, [value.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return <input className={`${inputCls} w-64`} value={text} onChange={(e) => { setText(e.target.value); onChange(parse(e.target.value)); }} aria-label="Aliases" placeholder="no aliases" />;
}
