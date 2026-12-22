// client/src/components/creatives/ReviewPanel.tsx
/** Check Claude's records, biggest spend first: accept in one click, or open an ad to see evidence and change any field. */
import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { acceptCreatives, getCreativeDetail, saveCreativeTags, type CreativeTagPatch } from "@/lib/api";
import { SegButton, selectCls } from "@/components/PerformanceUi";
import { cardCls, pc, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { FIELDS, GROUP_LABEL, UNCLEAR, fieldDef, isBrandField, type FieldDef, type FieldGroup, type FieldId } from "@shared/performance/adRecord";
import { NONE_FIELDS, SEVERAL_PRODUCTS, anglesFor, labelOf, listOf, reviewQueue, reviewStatus, type CreativeDetail, type StoredCreativeTags, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { ActionButton, OutcomeTag, Thumb, inputCls, vs, vsTone } from "./ui";

const MAIN: FieldId[] = ["angle", "profile", "level", "structure", "format", "creator", "offer"];
const SOURCE_LABEL: Record<string, string> = { manual: "set by a person", name: "from the ad name", rule: "from the old ad name", ai: "Claude" };
const PAGE = 10;

type Products = Array<{ key: string; label: string }>;

/** Angles and sub-angles are those of the ad's product line. */
function optionsFor(tax: Taxonomy, def: FieldDef, angle: string | undefined, product: string): string[] {
  if (!isBrandField(def.id)) return [...def.values, UNCLEAR];
  const angles = anglesFor(tax, product);
  const list = def.id === "angle" ? angles : def.id === "subAngle" ? angles.find((a) => a.code === angle)?.subAngles ?? [] : listOf(tax, def.id);
  return [...list.map((x) => x.code), ...(NONE_FIELDS.includes(def.id) ? ["none"] : []), UNCLEAR];
}

type Vals = Partial<Record<FieldId, string[]>>;
const same = (a?: string[], b?: string[]) => (a ?? []).join("|") === (b ?? []).join("|");

function Field({ def, value, source, evidence, words, tax, angle, product, onChange }: {
  product: string;
  def: FieldDef; value: string[] | undefined; source?: string; evidence?: string; /** Claude's own words for a brand field */ words?: string; tax: Taxonomy; angle?: string; onChange: (v: string[]) => void;
}) {
  const options = optionsFor(tax, def, angle, product);
  const current = value ?? [];
  const extra = current.filter((v) => !options.includes(v));
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-2">
        <span className="text-[10px] font-mono text-white/45">{def.label}</span>
        {source && <span className={`text-[9px] font-mono ${source === "manual" ? "text-emerald-300/70" : source === "ai" ? "text-white/25" : "text-cyan-300/60"}`}>{SOURCE_LABEL[source]}</span>}
      </div>
      {def.kind === "list" ? (
        <div className="flex flex-wrap gap-1 mt-0.5">
          {options.filter((o) => o !== UNCLEAR).map((o) => {
            const on = current.includes(o);
            return (
              <button key={o} type="button" aria-pressed={on} onClick={() => { const rest = current.filter((v) => v !== UNCLEAR && v !== o && (o === "none" ? false : v !== "none")); onChange(on ? (rest.length ? rest : [UNCLEAR]) : [...rest, o]); }}
                className={`rounded border px-1.5 py-0.5 text-[10px] font-mono ${on ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-200" : "border-white/[0.08] text-white/40 hover:text-white/70"}`}>{labelOf(tax, def.id, o)}</button>
            );
          })}
        </div>
      ) : (
        <select className={`${selectCls} w-full mt-0.5`} value={current[0] ?? ""} onChange={(e) => onChange(e.target.value ? [e.target.value] : [])} aria-label={def.label}>
          {!current.length && <option value="">Not set</option>}
          {[...options, ...extra].map((o) => <option key={o} value={o}>{labelOf(tax, def.id, o)}</option>)}
        </select>
      )}
      {words && <div className="text-[10px] font-mono text-white/40 mt-0.5">In Claude's words: {words}</div>}
      {evidence && <div className="text-[10px] font-mono text-white/35 mt-0.5">{evidence}</div>}
    </div>
  );
}

function Editor({ t, tax, brandId, products, stored, onSaved, onClose }: { t: TaggedCreative; tax: Taxonomy; brandId: string; products: Products; stored: StoredCreativeTags | undefined; onSaved: (key: string, s: StoredCreativeTags | null) => void; onClose: () => void }) {
  const [detail, setDetail] = useState<CreativeDetail | null>(null);
  const [vals, setVals] = useState<Vals>(t.tags.values);
  const [parent, setParent] = useState(t.tags.parent ?? "");
  const product0 = stored?.manual.product ?? stored?.mapped?.product ?? t.c.ads.find((a) => a.productLine)?.productLine ?? "";
  const [product, setProduct] = useState(product0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    getCreativeDetail(brandId, t.c.key).then((r) => { if (!cancelled) setDetail(r.detail); }).catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [brandId, t.c.key]);
  const set = (id: FieldId, v: string[]) => setVals((x) => ({ ...x, [id]: v, ...(id === "angle" ? { subAngle: [UNCLEAR] } : {}) }));
  const changed = FIELDS.filter((f) => f.id !== "stage" && f.id !== "length" && !same(vals[f.id], t.tags.values[f.id]));
  const save = () => {
    setBusy(true); setErr(null);
    const values: CreativeTagPatch["values"] = {};
    for (const f of changed) values[f.id] = vals[f.id]?.length ? vals[f.id]! : null;
    saveCreativeTags(brandId, t.c.key, { values, checked: true, ...(product !== product0 ? { product: product || null } : {}), ...(parent !== (t.tags.parent ?? "") ? { parent: parent.trim().toUpperCase() || null } : {}) })
      .then((r) => { onSaved(t.c.key, r.tags); onClose(); })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const r = detail?.record;
  return (
    <div className="px-4 py-4 space-y-5 bg-white/[0.015] border-t border-white/[0.05]">
      {!detail && !err && <div className="text-[11px] font-mono text-white/40"><Loader2 size={11} className="inline animate-spin mr-1" /> Loading the record…</div>}
      {r && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-[11px] font-mono text-white/60">
          <div className="lg:col-span-2 space-y-2">
            <p className="text-white/80">{r.text.summary}</p>
            {r.text.hookSpoken && <p><span className="text-white/35">First line: </span>“{r.text.hookSpoken}”</p>}
            {r.text.hookOnScreen && <p><span className="text-white/35">On screen: </span>{r.text.hookOnScreen}</p>}
            {r.text.hookVisual && <p><span className="text-white/35">First frame: </span>{r.text.hookVisual}</p>}
            <p><span className="text-white/35">Landing page {detail?.page ?? ""}: </span>{r.text.landingNote || "no note"}</p>
            {detail?.mediaNote && <p className="text-amber-300/80">{detail.mediaNote}</p>}
          </div>
          <div>
            <div className="text-white/35 mb-1">{detail?.transcript ? "Speech" : "Ad copy"}</div>
            <div className="max-h-40 overflow-y-auto whitespace-pre-line text-white/55 pr-2">{detail?.transcript || detail?.adCopy || "Nobody speaks."}</div>
          </div>
        </div>
      )}
      {(Object.keys(GROUP_LABEL) as FieldGroup[]).map((g) => (
        <div key={g}>
          <div className="text-[10px] font-mono uppercase tracking-wider text-white/35 mb-2">{GROUP_LABEL[g]}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3">
            {g === "who" && products.length > 1 && (
              <div>
                <div className="text-[10px] font-mono text-white/45">Front-end offer</div>
                <select className={`${selectCls} w-full mt-0.5`} value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Front-end offer">
                  <option value="">Not set</option>
                  {products.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                  <option value={SEVERAL_PRODUCTS}>Several products</option>
                </select>
              </div>
            )}
            {FIELDS.filter((f) => f.group === g && f.id !== "stage" && f.id !== "length").map((f) => (
              <Field key={f.id} def={f} tax={tax} product={product} value={vals[f.id]} source={same(vals[f.id], t.tags.values[f.id]) ? t.tags.source[f.id] : "manual"} angle={vals.angle?.[0]}
                evidence={r?.evidence[f.id]} words={isBrandField(f.id) && r ? r.values[f.id]?.[0] : undefined} onChange={(v) => set(f.id, v)} />
            ))}
            {g === "other" && (
              <div><div className="text-[10px] font-mono text-white/45">Iterates on (ID)</div><input className={`${inputCls} w-28 mt-0.5`} placeholder="C0397" value={parent} onChange={(e) => setParent(e.target.value)} aria-label="Parent ad ID" /></div>
            )}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3 flex-wrap">
        <ActionButton onClick={save} disabled={busy || !detail}><Check size={12} /> {changed.length || product !== product0 || parent !== (t.tags.parent ?? "") ? "Save changes and mark as checked" : "Mark as checked"}</ActionButton>
        <button type="button" onClick={onClose} className="text-[11px] font-mono text-white/45 hover:text-white/80">Close</button>
        {err && <span className="text-[11px] font-mono text-rose-300">{err}</span>}
      </div>
    </div>
  );
}

function Row({ t, tax, brandId, products, stored, currency, open, onToggle, onSaved }: { products: Products; stored: StoredCreativeTags | undefined; t: TaggedCreative; tax: Taxonomy; brandId: string; currency: string; open: boolean; onToggle: () => void; onSaved: (key: string, s: StoredCreativeTags | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accept = () => {
    setBusy(true); setErr(null);
    saveCreativeTags(brandId, t.c.key, { checked: true }).then((r) => onSaved(t.c.key, r.tags)).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  return (
    <div className="border-b border-white/[0.05]">
      <div className="flex items-start gap-3 px-3 py-2.5 flex-wrap md:flex-nowrap">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-start gap-2.5 text-left min-w-0 flex-1">
          {open ? <ChevronDown size={13} className="text-white/35 shrink-0 mt-1" /> : <ChevronRight size={13} className="text-white/35 shrink-0 mt-1" />}
          <Thumb url={t.c.thumbnailUrl} size="h-12 w-12" />
          <div className="min-w-0 font-mono">
            <div className="text-[12px] text-white/85 flex items-center gap-2"><span className="truncate">{t.code ?? "—"} · {t.c.name}</span><OutcomeTag c={t.c} /></div>
            <div className="text-[10px] text-white/40">{money(t.c.totals.spend, 0, currency)} · {x2(t.c.rates.roas)} ROAS · <span className={vsTone(t.c.rates.vsCampaign)}>{vs(t.c.rates.vsCampaign)} vs. campaign</span>{t.tags.basis === "copy" ? " · read without video" : ""}</div>
            {t.hookLine && <div className="text-[11px] text-white/60 mt-0.5 italic truncate max-w-[640px]">“{t.hookLine}”</div>}
            <div className="flex flex-wrap gap-1 mt-1.5">
              {MAIN.map((id) => {
                const v = t.tags.values[id]?.[0];
                if (!v || (id === "offer" && v === "none")) return null;
                return <span key={id} title={fieldDef(id).label} className={`rounded border px-1.5 py-0.5 text-[10px] ${v === UNCLEAR ? "border-amber-400/25 text-amber-200/70" : "border-white/[0.08] text-white/60"}`}>{v === UNCLEAR ? `${fieldDef(id).label}: unclear` : id === "level" ? `Level ${labelOf(tax, id, v)}` : labelOf(tax, id, v)}</span>;
              })}
            </div>
          </div>
        </button>
        <div className="shrink-0 text-right">
          {t.tags.checked ? <span className="text-[11px] font-mono text-emerald-300/80"><Check size={11} className="inline" /> Checked</span> : (
            <button type="button" onClick={accept} disabled={busy} className="inline-flex items-center gap-1 rounded border border-emerald-400/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-mono text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"><Check size={11} /> Looks right</button>
          )}
          {err && <div className="text-[10px] font-mono text-rose-300 mt-1 max-w-[180px]">{err}</div>}
        </div>
      </div>
      {open && <Editor t={t} tax={tax} brandId={brandId} products={products} stored={stored} onSaved={onSaved} onClose={onToggle} />}
    </div>
  );
}

/** Accept everything left in this selection, after a second click. */
function AcceptAll({ brandId, keys, onAccepted }: { brandId: string; keys: string[]; onAccepted: (tags: Record<string, StoredCreativeTags>) => void }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!keys.length) return null;
  const run = () => {
    setBusy(true); setErr(null);
    acceptCreatives(brandId, keys).then((r) => { onAccepted(r.tags); setAsk(false); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  return (
    <span className="ml-auto inline-flex items-center gap-2 text-[11px] font-mono text-white/50">
      {err && <span className="text-rose-300">{err}</span>}
      {ask ? <>Accept Claude's values for {num(keys.length)} {keys.length === 1 ? "ad" : "ads"}? <ActionButton onClick={run} disabled={busy}><Check size={12} /> Yes, accept</ActionButton><button type="button" onClick={() => setAsk(false)} className="hover:text-white/80">Cancel</button></>
        : <ActionButton onClick={() => setAsk(true)}><Check size={12} /> Accept all {num(keys.length)}</ActionButton>}
    </span>
  );
}

export function ReviewPanel({ list, tax, brandId, products, stored, currency, onSaved, onAccepted }: { onAccepted: (tags: Record<string, StoredCreativeTags>) => void; products: Products; stored: Record<string, StoredCreativeTags>; list: TaggedCreative[]; tax: Taxonomy; brandId: string; currency: string; onSaved: (key: string, s: StoredCreativeTags | null) => void }) {
  const [view, setView] = useState<"open" | "checked">("open");
  const [shown, setShown] = useState(PAGE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const status = useMemo(() => reviewStatus(list), [list]);
  const items = useMemo(() => (view === "open" ? reviewQueue(list) : list.filter((t) => t.tags.recorded && t.tags.checked)), [list, view]);
  if (!list.some((t) => t.tags.recorded)) return <p className="text-xs font-mono text-white/45">No analysed ads in this selection yet.</p>;
  return (
    <div className={cardCls}>
      <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center gap-3 flex-wrap">
        <div className="inline-flex gap-1">
          <SegButton active={view === "open"} onClick={() => { setView("open"); setShown(PAGE); }}>To check</SegButton>
          <SegButton active={view === "checked"} onClick={() => { setView("checked"); setShown(PAGE); }}>Checked</SegButton>
        </div>
        <span className="text-[11px] font-mono text-white/50">
          {pc(status.checkedShare)} of spend checked, {pc(status.recordedShare)} analysed. {status.checkedShare >= 0.8 ? "The 80% goal is reached." : status.recordedShare < 0.8 ? "Analyse more ads to reach the 80% goal." : `${num(status.leftToTarget)} more ${status.leftToTarget === 1 ? "ad" : "ads"} to reach 80%.`}
        </span>
        {view === "open" && <AcceptAll brandId={brandId} keys={items.map((t) => t.c.key)} onAccepted={onAccepted} />}
      </div>
      {items.slice(0, shown).map((t) => <Row key={t.c.key} t={t} tax={tax} brandId={brandId} products={products} stored={stored[t.c.key]} currency={currency} open={openKey === t.c.key} onToggle={() => setOpenKey(openKey === t.c.key ? null : t.c.key)} onSaved={onSaved} />)}
      {!items.length && <p className="px-3 py-3 text-[11px] font-mono text-white/40">{view === "open" ? "Nothing left to check in this selection." : "Nothing checked yet."}</p>}
      {items.length > shown && <button type="button" onClick={() => setShown(shown + PAGE)} className="w-full py-2 text-[11px] font-mono text-cyan-300/80 hover:text-cyan-300">Show {Math.min(PAGE, items.length - shown)} more of {items.length}</button>}
    </div>
  );
}
