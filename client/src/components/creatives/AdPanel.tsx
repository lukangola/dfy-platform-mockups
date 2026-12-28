// client/src/components/creatives/AdPanel.tsx
/**
 * One ad, opened from the overview: why it has its label, its numbers against the account average,
 * and what the ad is (from its record). Fixed rules only; the written diagnosis comes with the teardown step.
 * Spec: docs/superpowers/specs/2026-12-23-creatives-overview-design.md
 */
import { useEffect, useState, type ReactNode } from "react";
import { Loader2, X } from "lucide-react";
import { getCreativeDetail } from "@/lib/api";
import { pc, x2 } from "@/components/creativesUi";
import { money, num } from "@shared/performance/engine";
import { UNCLEAR, fieldDef, type FieldId } from "@shared/performance/adRecord";
import { DEFAULT_MAX_FREQUENCY, DEFAULT_WINNER_SHARE, MIN_LABEL_DAYS, MIN_LABEL_SPEND, groupOf, type Rates } from "@shared/performance/creatives";
import { labelOf, type CreativeDetail, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { FALLS_SHORT, STANDS_OUT, compare, type Compared, type Metric } from "@shared/performance/pulse";
import { FREQ_TITLE, OutcomeTag, Thumb, VS_TITLE, adTitle, freq, vs, vsTone } from "./ui";

const METRIC_LABEL: Record<Metric, string> = { hookRate: "Hook rate", holdRate: "Hold rate", ctr: "Click rate", cvr: "Purchases per visit", aov: "Order value", cpa: "Cost per purchase", cpm: "Cost per 1,000 views" };
const METRIC_NOTE: Partial<Record<Metric, string>> = { hookRate: "3-second views ÷ impressions", holdRate: "ThruPlays ÷ 3-second views", ctr: "outbound clicks ÷ impressions", cvr: "purchases ÷ landing page views" };
const TAGS: FieldId[] = ["angle", "subAngle", "profile", "level", "structure", "format", "creator"];

function show(m: Metric, v: number, currency: string): string {
  return m === "aov" || m === "cpa" ? money(v, 0, currency) : m === "cpm" ? money(v, 2, currency) : pc(v);
}
/** How far the ad's number is from the account's: 0.49 against 0.25 → "+96%". For a cost, plus means it costs more. */
function delta(x: Compared): string {
  const d = Math.round((x.value / x.base - 1) * 100);
  return d === 0 ? "0%" : `${d > 0 ? "+" : "−"}${Math.abs(d)}%`;
}
const ratioTone = (ratio: number): string => (ratio >= STANDS_OUT ? "text-ok" : ratio <= FALLS_SHORT ? "text-destructive" : "text-foreground/45");

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-5 py-4 border-b border-foreground/[0.06]">
      <h3 className="text-[10px] font-mono uppercase tracking-wider text-foreground/35 mb-2">{title}</h3>
      {children}
    </section>
  );
}

/** The label's reason in a sentence, from the same numbers that set the label. */
function LabelReason({ t, tax }: { t: TaggedCreative; tax: Taxonomy }) {
  const r = t.c.campaign, share = <b className="text-foreground/90 font-semibold">{pc(r.share)}</b>;
  const roas = <>Its ROAS is {x2(r.roas)} against the campaign's {x2(r.campaignRoas)}</>;
  switch (t.c.outcome) {
    case "breakthrough": return <>It carries {share} of the spend of {r.name} at a 7-day frequency of <b className="text-foreground/90 font-semibold">{freq(r.frequency)}</b>, so it keeps finding new people. {roas}: shown, but it does not decide.</>;
    case "warm_spender": return <>It carries {share} of the spend of {r.name}, but at a 7-day frequency of <b className="text-foreground/90 font-semibold">{freq(r.frequency)}</b> (limit {tax.maxFrequency ?? DEFAULT_MAX_FREQUENCY}) it mostly reaches the same people again. {roas}.</>;
    case "spend_winner": return <>It carries {share} of the spend of {r.name}. Its frequency is not known, so it does not count as a breakthrough. {roas}.</>;
    case "kpi_winner": return <>It has {share} of the spend of {r.name}, under the {pc(tax.winnerShare ?? DEFAULT_WINNER_SHARE)} of a winner, and returns <b className="text-foreground/90 font-semibold">{x2(r.roas)}</b> against the campaign's {x2(r.campaignRoas)}.</>;
    case "loser": return <>It has {share} of the spend of {r.name} and returns <b className="text-foreground/90 font-semibold">{x2(r.roas)}</b>, below the campaign's {x2(r.campaignRoas)}.</>;
    default: return <>No label yet: live for less than {MIN_LABEL_DAYS} days, under {num(MIN_LABEL_SPEND)} of spend, or its campaign has no purchases.</>;
  }
}

/** A bar from the account average (the middle) to the ad: right is better, left is worse; it ends at twice or half the average. */
function RatioBar({ ratio }: { ratio: number }) {
  const better = ratio >= 1, w = Math.min(1, better ? ratio - 1 : 1 / ratio - 1) * 50;
  const col = ratio >= STANDS_OUT ? "var(--ok)" : ratio <= FALLS_SHORT ? "var(--destructive)" : "rgba(255,255,255,0.3)";
  return (
    <div className="relative h-1.5 w-full rounded-full bg-foreground/[0.06]" aria-hidden>
      <div className="absolute top-0 h-1.5 rounded-full" style={{ background: col, width: `${Math.max(w, 1.5)}%`, left: better ? "50%" : `${50 - Math.max(w, 1.5)}%` }} />
      <div className="absolute left-1/2 -top-0.5 h-2.5 w-px bg-foreground/40" />
    </div>
  );
}

function Against({ rows, currency }: { rows: Compared[]; currency: string }) {
  if (!rows.length) return <p className="text-[13px] text-foreground/40">Not enough numbers to compare yet.</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((x) => (
        <div key={x.metric} className="grid grid-cols-[150px_1fr_64px] items-center gap-3" title={METRIC_NOTE[x.metric]}>
          <div className="min-w-0">
            <div className="text-[12px] text-foreground/80">{METRIC_LABEL[x.metric]}</div>
            <div className="text-xs text-foreground/40"><span className="text-foreground/75">{show(x.metric, x.value, currency)}</span> · account {show(x.metric, x.base, currency)}</div>
          </div>
          <RatioBar ratio={x.ratio} />
          <div className={`text-right text-[12px] ${ratioTone(x.ratio)}`}>{delta(x)}</div>
        </div>
      ))}
      <p className="text-xs text-foreground/30">The line in the middle is the account average of this selection. A bar to the right is better, to the left worse; for the two costs, cheaper is better.</p>
    </div>
  );
}

const and = (x: string[]): string => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x[x.length - 1]}`);
/** "hook rate 49% (account 25%)" */
const versus = (x: Compared, currency: string): string => `${METRIC_LABEL[x.metric].toLowerCase()} ${show(x.metric, x.value, currency)} (account ${show(x.metric, x.base, currency)})`;

export function AdPanel({ t, base, brandId, tax, products, currency, onClose }: {
  t: TaggedCreative; /** the selection's averages */ base: Rates; brandId: string; tax: Taxonomy; products: Array<{ key: string; label: string }>; currency: string; onClose: () => void;
}) {
  const [detail, setDetail] = useState<CreativeDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setDetail(null); setErr(null);
    if (!t.tags.recorded) return;
    getCreativeDetail(brandId, t.c.key).then((r) => { if (!cancelled) setDetail(r.detail); }).catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [brandId, t.c.key, t.tags.recorded]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);

  const c = t.c, group = groupOf(c.outcome);
  const rows = compare(c.rates, base);
  const strong = rows.filter((x) => x.ratio >= STANDS_OUT).sort((a, b) => b.ratio - a.ratio), weak = rows.filter((x) => x.ratio <= FALLS_SHORT).sort((a, b) => a.ratio - b.ratio);
  const heading = group === "loser" ? "Why it loses" : group === "early" ? "Too early to say" : "Why it works";
  const r = detail?.record;
  const chips = TAGS.flatMap((id) => {
    const v = t.tags.values[id]?.[0];
    return !v || v === UNCLEAR || v === "none" ? [] : [{ id, text: id === "level" ? `Level ${labelOf(tax, id, v, products)}` : labelOf(tax, id, v, products) }];
  });
  const cell = "rounded-lg border border-foreground/[0.07] bg-foreground/[0.02] px-3 py-2";

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={adTitle(t)}>
      <button type="button" className="absolute inset-0 bg-black/55 cursor-default" aria-label="Close" onClick={onClose} />
      <aside className="absolute right-0 top-0 h-full w-full max-w-[560px] overflow-y-auto border-l border-foreground/[0.08] bg-background shadow-2xl">
        <header className="sticky top-0 z-10 flex items-start gap-3 px-5 py-4 border-b border-foreground/[0.06] bg-background/95 backdrop-blur">
          <Thumb url={c.thumbnailUrl} size="h-16 w-16" />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-foreground/90 leading-snug break-words">{adTitle(t)}</div>
            <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[13px] text-foreground/45">
              <OutcomeTag c={c} />
              <span className={c.active ? "text-ok/80" : ""}>{c.active ? "running" : "not running"}</span>
              {c.ageDays != null && <span>{c.ageDays} days old</span>}
              {c.promo && <span>promo</span>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-foreground/45 hover:text-foreground/90 hover:bg-foreground/[0.06]"><X size={16} /></button>
        </header>

        <Block title={heading}>
          <p className="text-[13px] leading-relaxed text-foreground/70"><LabelReason t={t} tax={tax} /></p>
          {(strong.length > 0 || weak.length > 0) && (
            <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-foreground/70">
              {strong.length > 0 && <li><span className="text-ok">Stands out:</span> {and(strong.map((x) => versus(x, currency)))}.</li>}
              {weak.length > 0 && <li><span className="text-destructive">Falls short:</span> {and(weak.map((x) => versus(x, currency)))}.</li>}
            </ul>
          )}
          {t.hookLine && <p className="mt-3 border-l-2 border-foreground/15 pl-3 text-[13px] italic text-foreground/75">“{t.hookLine}”</p>}
        </Block>

        <Block title="Numbers in this date range">
          <div className="grid grid-cols-3 gap-2">
            <div className={cell}><div className="text-xs text-foreground/35">Spend</div><div className="text-[15px] font-semibold text-foreground/90">{money(c.totals.spend, 0, currency)}</div></div>
            <div className={cell}><div className="text-xs text-foreground/35">Share of its campaign</div><div className="text-[15px] font-semibold text-foreground/90">{pc(c.campaign.share)}</div></div>
            <div className={cell} title={FREQ_TITLE}><div className="text-xs text-foreground/35">Frequency, 7 days</div><div className="text-[15px] font-semibold text-foreground/90">{freq(c.rates.frequency)}</div></div>
            <div className={cell}><div className="text-xs text-foreground/35">Meta ROAS</div><div className="text-[15px] font-semibold text-foreground/90">{x2(c.rates.roas)}</div></div>
            <div className={cell} title={VS_TITLE}><div className="text-xs text-foreground/35">Against its campaign</div><div className={`text-[15px] font-semibold ${group === "breakthrough" ? "text-foreground/90" : vsTone(c.rates.vsCampaign) || "text-foreground/90"}`}>{vs(c.rates.vsCampaign)}</div></div>
            <div className={cell}><div className="text-xs text-foreground/35">Purchases</div><div className="text-[15px] font-semibold text-foreground/90">{num(c.totals.purchases)}</div></div>
          </div>
        </Block>

        <Block title="Against the account average"><Against rows={rows} currency={currency} /></Block>

        <Block title="What the ad is">
          {!t.tags.recorded ? <p className="text-[12px] text-foreground/50">This ad has no record yet. Analyse it under Records → Analysis.</p>
            : err ? <p className="text-[13px] text-destructive">{err}</p>
              : !detail ? <p className="text-[13px] text-foreground/40"><Loader2 size={11} className="inline animate-spin mr-1" /> Loading the record…</p>
                : (
                  <div className="space-y-3 text-[12.5px] leading-relaxed text-foreground/65">
                    {r?.text.summary && <p className="text-foreground/80">{r.text.summary}</p>}
                    {chips.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {chips.map((x) => <span key={x.id} title={fieldDef(x.id).label} className="rounded border border-foreground/[0.1] bg-foreground/[0.03] px-2 py-0.5 text-[13px] text-foreground/70">{x.text}</span>)}
                      </div>
                    )}
                    {r?.text.hookSpoken && <p><span className="text-foreground/35">First line: </span>“{r.text.hookSpoken}”</p>}
                    {r?.text.hookOnScreen && <p><span className="text-foreground/35">On screen: </span>{r.text.hookOnScreen}</p>}
                    {r?.text.hookVisual && <p><span className="text-foreground/35">First frame: </span>{r.text.hookVisual}</p>}
                    {r?.text.mechanism && <p><span className="text-foreground/35">Mechanism: </span>{r.text.mechanism}</p>}
                    {r?.text.landingNote && <p><span className="text-foreground/35">Landing page{detail.page ? ` ${detail.page}` : ""}: </span>{r.text.landingNote}</p>}
                    {(detail.transcript || detail.adCopy) && (
                      <details className="rounded-lg border border-foreground/[0.07] bg-foreground/[0.02] px-3 py-2">
                        <summary className="cursor-pointer text-[13px] text-foreground/55 hover:text-foreground/80">{detail.transcript ? "What is said" : "Ad copy"}</summary>
                        <div className="mt-2 max-h-56 overflow-y-auto whitespace-pre-line text-[13px] text-foreground/55">{detail.transcript || detail.adCopy}</div>
                      </details>
                    )}
                    {!t.tags.checked && <p className="text-xs text-foreground/30">Claude's values, not yet checked by a person.</p>}
                  </div>
                )}
        </Block>

        <Block title="Where it runs">
          <div className="space-y-1">
            {c.ads.map((a) => (
              <div key={a.adId} className="text-[13px] text-foreground/55 flex gap-x-3 gap-y-0.5 flex-wrap">
                <span className="text-foreground/80">{a.adName}</span><span>{a.campaignName}</span><span className="text-foreground/35">{a.adsetName}</span>
                <span className={a.status === "ACTIVE" ? "text-ok/80" : "text-foreground/35"}>{a.status ?? "gone"}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 text-[13px] text-foreground/45">{c.pages.length ? `Landing page: ${c.pages.join(" · ")}` : "No link on these ads."}</div>
          <div className="mt-1 text-[13px] text-foreground/35">First spend {c.firstDay ?? "—"} · spend since then {money(c.lifeSpend, 0, currency)}</div>
        </Block>

        <p className="px-5 py-4 text-xs text-foreground/30">Everything here comes from fixed rules and the ad's record. The written diagnosis (issues, hypothesis) and the briefs for new versions come with the teardown step.</p>
      </aside>
    </div>
  );
}
