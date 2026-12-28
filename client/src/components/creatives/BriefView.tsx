// client/src/components/creatives/BriefView.tsx
/** One brief Claude wrote for a suggested iteration: hypothesis, hook options, the script, what to confirm. Shown on the Creatives page and on its Ad Pipeline card. */
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { HOOK_TYPE_LABEL, scriptText, type StoredIteration } from "@shared/performance/iterationBrief";

const label = "text-[10px] font-mono uppercase tracking-wider text-foreground/35";

export function BriefView({ it }: { it: StoredIteration }) {
  const b = it.brief;
  const [copied, setCopied] = useState(false);
  const copy = () => {
    const text = b.script.length ? scriptText(b) : b.hooks.map((h, i) => `${i + 1}. ${h.line}${h.bridge ? `\n   Then: ${h.bridge}` : ""}`).join("\n");
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };
  return (
    <div className="space-y-4 text-[12.5px] leading-relaxed text-foreground/70">
      <div>
        <div className="text-[14px] font-semibold text-foreground/90">{b.title}</div>
        <div className="mt-0.5 text-[13px] text-foreground/45">{it.change} · from {it.parentCode ? `${it.parentCode} · ` : ""}{it.parentName}</div>
      </div>
      {b.hypothesis && <div><div className={label}>Hypothesis</div><p className="mt-1 text-foreground/85">{b.hypothesis}</p></div>}
      {(b.keeps || b.changes) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {b.keeps && <div><div className={label}>Stays</div><p className="mt-1">{b.keeps}</p></div>}
          {b.changes && <div><div className={label}>Changes</div><p className="mt-1">{b.changes}</p></div>}
        </div>
      )}

      <div>
        <div className={label}>{it.kind === "hooks" ? "New hooks" : "Hook options"}</div>
        <ol className="mt-1.5 space-y-2">
          {b.hooks.map((h, i) => (
            <li key={i} className="rounded-lg border border-foreground/[0.07] bg-foreground/[0.02] px-3 py-2">
              <div className="flex items-start gap-2">
                <span className=" text-foreground/30 shrink-0">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-foreground/90">“{h.line}”</div>
                  <div className="mt-1 flex items-center gap-x-2 gap-y-0.5 flex-wrap text-[13px] text-foreground/45">
                    <span className="rounded border border-foreground/[0.1] px-1.5 py-0.5 text-[10px] text-foreground/60">{HOOK_TYPE_LABEL[h.type]}</span>
                    {(h.hot || h.cold) && <span>hot: {h.hot || "—"} · cold: {h.cold || "—"}</span>}
                  </div>
                  {h.bridge && <div className="mt-1"><span className="text-foreground/35">Then: </span>{h.bridge}</div>}
                  {h.needs && <div className="mt-0.5 text-[11.5px] text-foreground/45"><span className="text-foreground/30">Needs: </span>{h.needs}</div>}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {b.script.length > 0 ? (
        <div>
          <div className="flex items-center gap-3"><div className={label}>Script</div>
            <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-xs text-primary/80 hover:text-primary">{copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "Copied" : "Copy script"}</button>
          </div>
          <div className="mt-1.5 rounded-lg border border-foreground/[0.07] bg-foreground/[0.02] divide-y divide-foreground/[0.05]">
            {b.script.map((l, i) => (
              <div key={i} className="grid grid-cols-[58px_1fr] gap-3 px-3 py-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-foreground/35 pt-0.5">{l.part}</div>
                <div className="min-w-0">
                  {l.line && <div className="text-foreground/85">{l.line}</div>}
                  {l.visual && <div className="mt-0.5 text-[11.5px] italic text-foreground/45">Visual: {l.visual}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-[11.5px] text-foreground/45">
          <span>The body stays word for word; only the opening changes.</span>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-xs text-primary/80 hover:text-primary">{copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "Copied" : "Copy hooks"}</button>
        </div>
      )}

      {b.toConfirm.length > 0 && (
        <div>
          <div className={label}>Confirm before briefing</div>
          <ul className="mt-1 space-y-1">{b.toConfirm.map((x, i) => <li key={i} className="flex gap-2"><span className="text-warning shrink-0">•</span><span>{x}</span></li>)}</ul>
        </div>
      )}
      {b.legal && <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-warning"><span className="font-semibold">Legal check: </span>{b.legal}</p>}
      <p className="text-xs text-foreground/30">Written by Claude on {it.createdAt.slice(0, 10)} from the ad's record and transcript{it.costUsd > 0 ? ` · $${it.costUsd.toFixed(2)}` : ""}. Lines in [brackets] are not confirmed. Keep the original ad running while this is tested.</p>
    </div>
  );
}
