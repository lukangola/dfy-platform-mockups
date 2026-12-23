// client/src/components/creatives/IterationsList.tsx
/** Overview: what to brief next, each from one ad. Rules: suggestedIterations in shared/performance/pulse.ts. */
import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight, Check, ChevronDown, ChevronRight, Loader2, PenLine } from "lucide-react";
import { cardCls, pc } from "@/components/creativesUi";
import { money } from "@shared/performance/engine";
import { DEFAULT_MAX_FREQUENCY } from "@shared/performance/creatives";
import { dimLabel, labelOf, type MixDim, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { briefKey, requestOf, type BriefEntry, type BriefRequest } from "@shared/performance/iterationBrief";
import type { Suggestion } from "@shared/performance/pulse";
import { BriefView } from "./BriefView";
import { GapWhy } from "./CoverageView";
import { ActionButton, OutcomeTag, Thumb, adTitle, freq, vs } from "./ui";

/** The brief of one suggestion: write it, or read it once it exists. */
function BriefAction({ request, entry, onWrite }: { request: BriefRequest; entry: BriefEntry | undefined; onWrite: (r: BriefRequest) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const write = () => {
    setBusy(true); setErr(null);
    onWrite(request).then(() => setOpen(true)).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  };
  if (entry) {
    return (
      <div className="border-t border-white/[0.06] pt-2.5 space-y-3">
        <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-[11px] font-mono">
          <span className="inline-flex items-center gap-1 text-emerald-300/90"><Check size={12} /> Brief written, on the Ad Pipeline</span>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 text-cyan-300/80 hover:text-cyan-300">{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {open ? "Hide brief" : "Read brief"}</button>
          <Link href="/workspace/apps/ad-pipeline" className="text-white/45 hover:text-cyan-300">Open Ad Pipeline →</Link>
        </div>
        {open && <BriefView it={entry.iteration} />}
      </div>
    );
  }
  return (
    <div className="border-t border-white/[0.06] pt-2.5 flex items-center gap-x-3 gap-y-1.5 flex-wrap">
      <ActionButton onClick={write} disabled={busy}>{busy ? <Loader2 size={12} className="animate-spin" /> : <PenLine size={12} />} {busy ? "Claude is writing…" : "Write brief"}</ActionButton>
      <span className="text-[11px] text-white/40">
        {busy ? "This takes up to a minute. You can keep reading; the brief opens here."
          : request.kind === "hooks" ? "Claude writes 7 new hooks and puts them on an Ad Pipeline card. Under a minute, around 10 cents of Claude credit."
            : "Claude writes hook options and the full script, and puts them on an Ad Pipeline card. Under a minute, around 10 cents of Claude credit."}
      </span>
      {err && <span className="w-full text-[11px] font-mono text-rose-300">{err}</span>}
    </div>
  );
}

type Products = Array<{ key: string; label: string }>;

export function IterationsList({ items, briefs, onWrite, tax, products, currency, onOpen }: {
  items: Suggestion[]; /** briefs already written, by suggestion key */ briefs: Record<string, BriefEntry>; onWrite: (r: BriefRequest) => Promise<void>;
  tax: Taxonomy; products: Products; currency: string; onOpen: (t: TaggedCreative) => void;
}) {
  const label = (d: MixDim, v: string) => labelOf(tax, d, v, products);
  const productLabel = (p: string) => (products.length > 1 ? products.find((x) => x.key === p)?.label ?? "" : "");
  if (!items.length) return <p className="text-[12px] text-white/45">No suggestion in this selection. A suggestion needs a proven ad (a breakthrough, a spend winner or a KPI winner) that has a record.</p>;
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
      {items.map((s, i) => {
        const request = requestOf(s);
        const t = s.ad, product = productLabel(s.kind === "gap" ? s.gap.product : t.c.ads[0]?.productLine ?? "");
        return (
          <div key={`${s.kind}|${t.c.key}|${s.kind === "gap" ? `${s.gap.field}|${s.gap.to}` : ""}`} className={`${cardCls} p-4 flex gap-3.5`}>
            <div className="text-[13px] font-mono text-white/25 w-4 shrink-0 text-right pt-0.5">{i + 1}</div>
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                {s.kind === "gap" ? (
                  <>
                    <span className="text-[11px] font-mono uppercase tracking-wider text-white/40">{dimLabel(s.gap.field)}</span>
                    <span className="rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 text-[12.5px] text-white/65">{s.gap.from ? label(s.gap.field, s.gap.from) : "nothing specific"}</span>
                    <ArrowRight size={14} className="text-cyan-300 shrink-0" />
                    <span className="rounded-md border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 text-[12.5px] font-medium text-cyan-200">{label(s.gap.field, s.gap.to)}</span>
                  </>
                ) : (
                  <>
                    <span className="text-[11px] font-mono uppercase tracking-wider text-white/40">Hook</span>
                    <span className="rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[12.5px] font-medium text-amber-200">New hooks, same body</span>
                  </>
                )}
                {product && <span className="rounded border border-white/[0.1] px-1.5 py-0.5 text-[10px] font-mono text-white/50">{product}</span>}
              </div>
              <p className="text-[12.5px] leading-relaxed text-white/60">
                {s.kind === "gap" ? <GapWhy g={s.gap} label={label} productLabel={product} currency={currency} />
                  : <>It carries {pc(t.c.campaign.share)} of its campaign at a 7-day frequency of {freq(s.frequency)} (limit {tax.maxFrequency ?? DEFAULT_MAX_FREQUENCY}): the same people see it again. New first seconds on the proven body can reach new people.</>}
              </p>
              <button type="button" onClick={() => onOpen(t)} className="group flex items-center gap-2.5 min-w-0 w-full text-left rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 hover:border-white/[0.14] hover:bg-white/[0.04]">
                <Thumb url={t.c.thumbnailUrl} size="h-9 w-9" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-mono uppercase tracking-wider text-white/30">Start from</span>
                  <span className="block text-[12.5px] text-white/85 truncate group-hover:text-white">{adTitle(t)}</span>
                </span>
                <span className="shrink-0 text-right text-[11px] font-mono text-white/45">{money(t.c.totals.spend, 0, currency)}<br />{vs(t.c.rates.vsCampaign)} vs. camp.</span>
                <OutcomeTag c={t.c} />
              </button>
              <BriefAction request={request} entry={briefs[briefKey(request)]} onWrite={onWrite} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
