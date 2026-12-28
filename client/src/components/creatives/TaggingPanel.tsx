// client/src/components/creatives/TaggingPanel.tsx
/** The three steps from ad to tags: analyse ads (5 first, to see the cost), propose and confirm the lists, put ads onto them. */
import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Play, Sparkles } from "lucide-react";
import { getCreativesEnrich, saveCreativesTaxonomy, startCreativesEnrich, type CreativesEnrichAction, type CreativesEnrichState } from "@/lib/api";
import { cardCls } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { dimLabel, type Taxonomy, type TaxonomyState } from "@shared/performance/creativeTags";
import type { FieldId } from "@shared/performance/adRecord";
import { ListsEditor } from "./ListsEditor";
import { ActionButton, usd } from "./ui";

const TRIAL = 5, MIN_FOR_PROPOSAL = 20;
const JOB_LABEL: Record<CreativesEnrichAction, string> = { record: "Analysing ads", propose: "Proposing the lists", map: "Putting ads onto the lists" };

export function TaggingPanel({ brandId, currency, state, products, nameOf, proposals, onTaxonomy }: {
  brandId: string; currency: string; state: TaxonomyState; products: Array<{ key: string; label: string }>; nameOf: (key: string) => string;
  proposals: Array<{ field: FieldId; value: string; count: number }>; onTaxonomy: (s: TaxonomyState) => void;
}) {
  const [enrich, setEnrich] = useState<CreativesEnrichState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [poll, setPoll] = useState(0);
  const [showLists, setShowLists] = useState(false);

  useEffect(() => {
    let cancelled = false, seenRunning = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => getCreativesEnrich(brandId)
      .then((r) => {
        if (cancelled) return;
        setEnrich(r);
        if (r.job?.status === "running") { seenRunning = true; timer = setTimeout(tick, 3000); }
        // a job just finished: the page reloads records and lists
        else if (seenRunning) window.dispatchEvent(new CustomEvent("creatives:reload"));
      })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)); });
    void tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [brandId, poll]);

  const start = (action: CreativesEnrichAction, limit?: number) => {
    setError(null);
    startCreativesEnrich(brandId, action, limit).then(() => setPoll((n) => n + 1)).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };
  const save = (t: Taxonomy, confirm: boolean, dropPending: boolean) => {
    setSaving(true); setError(null);
    saveCreativesTaxonomy(brandId, t, confirm, dropPending)
      .then((r) => { onTaxonomy(r.taxonomy); if (confirm) { setShowLists(false); setPoll((n) => n + 1); } })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setSaving(false));
  };

  const p = enrich?.progress ?? null, job = enrich?.job ?? null;
  const running = job?.status === "running";
  const left = p ? p.worth - p.recorded : 0;
  const step = "space-y-1.5";
  return (
    <div className="space-y-3">
      <div className={`${cardCls} p-4 space-y-3`}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
          <div className={step}>
            <div className="text-foreground/80">1. Analyse ads</div>
            <div className="text-foreground/45">
              {!p ? "…" : <>{num(p.recorded)} of {num(p.worth)} ads with {money(p.minSpend, 0, currency)}+ lifetime spend have a record.
                {p.avgCostUsd != null && left > 0 && ` About ${usd(p.avgCostUsd)} per ad, so about ${usd(p.avgCostUsd * left)} for the other ${num(left)}.`}
                {p.withoutVideo > 0 && ` ${num(p.withoutVideo)} read without their video.`}{p.failed > 0 && ` ${num(p.failed)} failed so far.`}</>}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {p && left > 0 && (p.recorded === 0
                ? <ActionButton onClick={() => start("record", TRIAL)} disabled={running}><Play size={12} /> Try {Math.min(TRIAL, left)} ads</ActionButton>
                : <ActionButton onClick={() => start("record")} disabled={running}><Play size={12} /> Analyse the other {num(left)}</ActionButton>)}
            </div>
          </div>
          <div className={step}>
            <div className="text-foreground/80">2. Confirm the lists</div>
            <div className="text-foreground/45">
              {state.status === "none" ? (p && p.recorded < MIN_FOR_PROPOSAL ? `Needs at least ${MIN_FOR_PROPOSAL} analysed ads.` : "Claude proposes angles, profiles, desires, mechanisms and creators from the records.")
                : state.status === "proposed" ? `Proposed ${state.proposedAt?.slice(0, 10) ?? ""}. Waiting for you to confirm, below.` : `Confirmed ${state.confirmedAt?.slice(0, 10) ?? ""}: ${state.taxonomy.angles.length} angles, ${state.taxonomy.profiles.length} profiles.`}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <ActionButton onClick={() => start("propose")} disabled={running || !p || p.recorded < MIN_FOR_PROPOSAL}><Sparkles size={12} /> {state.status === "none" ? "Propose lists" : "Propose again"}</ActionButton>
              {state.status === "confirmed" && <ActionButton onClick={() => setShowLists((v) => !v)}>{showLists ? "Close lists" : "Edit lists"}</ActionButton>}
            </div>
          </div>
          <div className={step}>
            <div className="text-foreground/80">3. Put ads onto the lists</div>
            <div className="text-foreground/45">{!p ? "…" : state.status === "confirmed" ? `${num(p.mapped)} of ${num(p.recorded)} analysed ads done. Runs by itself when you save the lists and for new ads after each sync.` : "Starts by itself once the lists are confirmed."}</div>
            {p && state.status === "confirmed" && p.mapped < p.recorded && <ActionButton onClick={() => start("map")} disabled={running}><Sparkles size={12} /> Run now</ActionButton>}
          </div>
        </div>
        {job && (
          <div className="text-[13px] text-foreground/50 border-t border-foreground/[0.06] pt-2">
            {running ? <><Loader2 size={11} className="inline animate-spin mr-1" /> {JOB_LABEL[job.action]}: {num(job.done)} of {num(job.total)}{job.note ? ` · ${job.note}` : ""}. You can leave this page.</>
              : job.status === "error" ? <span className="text-destructive">{JOB_LABEL[job.action]} stopped: {job.note}</span>
                : <span className="text-ok/80">Done. {job.note}</span>}
          </div>
        )}
        {error && <div className="flex items-center gap-2 text-[13px] text-destructive"><AlertTriangle size={13} /> {error}</div>}
        {proposals.length > 0 && (
          <div className="text-[13px] text-warning/80 border-t border-foreground/[0.06] pt-2">
            Claude found values no list covers: {proposals.slice(0, 8).map((x) => `${dimLabel(x.field).toLowerCase()} “${x.value.slice(4)}” (${x.count})`).join(", ")}{proposals.length > 8 ? ` and ${proposals.length - 8} more` : ""}. Add the ones you want to the lists, or pick a value in Review.
          </div>
        )}
      </div>
      {(state.status === "proposed" || showLists || (state.pending && state.status === "confirmed")) && <ListsEditor state={state} products={products} nameOf={nameOf} onSave={save} saving={saving} />}
    </div>
  );
}
