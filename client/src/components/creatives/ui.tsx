// client/src/components/creatives/ui.tsx
/** Small pieces shared by the Creatives page's tag sections. */
import { useState, type ReactNode } from "react";
import { ImageOff } from "lucide-react";
import { pc, x2 } from "@/components/creativesUi";
import { MIN_LABEL_DAYS, MIN_LABEL_SPEND, OUTCOME_LABEL, type CreativeSummary, type LabelGroup, type Outcome, type TestStatus } from "@shared/performance/creatives";
import { money, num } from "@shared/performance/engine";
import { OTHER_NEW, UNTAGGED, orderOf, type MixDim, type TaggedCreative, type Taxonomy } from "@shared/performance/creativeTags";
import { UNCLEAR } from "@shared/performance/adRecord";

export const inputCls = "bg-background border border-foreground/[0.08] rounded px-2 py-1 text-[13px] text-foreground/80 focus:outline-none focus:border-primary/40";

export function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 space-y-3">
      <div>
        <h2 className="text-sm font-medium text-foreground/85">{title}</h2>
        {note && <p className="text-[13px] text-foreground/40 mt-0.5">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function ActionButton({ onClick, disabled, children, title }: { onClick: () => void; disabled?: boolean; children: ReactNode; title?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed">
      {children}
    </button>
  );
}

/** categorical colours in fixed order; a value keeps its colour by its position in the list, never by rank */
export const PALETTE = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#7f63d9", "#008300", "#c2410c", "#0e7490", "#a16207"];

export function colorOf(tax: Taxonomy, dim: MixDim, v: string, products: Array<{ key: string }>): string {
  if (v === UNTAGGED || v === UNCLEAR) return "rgba(255,255,255,0.18)";
  if (v === OTHER_NEW) return "#7d858f";
  const i = orderOf(tax, dim, products).indexOf(v);
  return i < 0 ? "#7d858f" : PALETTE[i % PALETTE.length];
}

/** 0.1108 → "$0.11"; Claude's cost is always in US dollars */
export const usd = (v: number): string => `$${v.toFixed(2)}`;

/** 1.00 = the average of its campaigns; clearly better is green, clearly worse red */
export const vsTone = (v: number | null | undefined): string => (v == null ? "" : v >= 1.1 ? "text-ok" : v <= 0.9 ? "text-destructive" : "");
export const vs = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(2));
export const VS_TITLE = "Meta purchase value compared with what the same spend brings on average in the ad's own campaigns. 1.00 is average, 1.20 is 20% better.";

export const FREQ_TITLE = "How often a person saw the ad in 7 days. Close to 1 = it keeps finding new people. It comes from the last week in the range in which the ad ran normally; for several ads together, people who saw two of them count twice.";
export const freq = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : v.toFixed(2));
/** ROAS does not judge a breakthrough, so it gets no colour there */
export const adTone = (c: CreativeSummary): string => (c.outcome === "breakthrough" ? "" : vsTone(c.rates.vsCampaign));

const OUTCOME_CLS: Record<Outcome, string> = {
  breakthrough: "bg-ok/15 text-ok border-ok/30", spend_winner: "bg-warning/10 text-warning border-warning/30",
  warm_spender: "bg-warning/10 text-warning border-warning/30", kpi_winner: "bg-primary/15 text-primary border-primary/30", loser: "bg-destructive/10 text-destructive/90 border-destructive/25", too_early: "bg-foreground/[0.03] text-foreground/40 border-foreground/[0.08]",
};
export function OutcomeTag({ c }: { c: CreativeSummary }) {
  const r = c.campaign;
  const why = c.outcome === "too_early" ? `No label yet: live for less than ${MIN_LABEL_DAYS} days, under ${num(MIN_LABEL_SPEND)} of spend, or its campaign has no purchases.`
    : `${pc(r.share)} of the spend of ${r.name}. ${r.window ? `Frequency ${freq(r.frequency)} in the 7 days to ${r.window.day}` : "Frequency not known"}. ${x2(r.roas)} against the campaign's ${x2(r.campaignRoas)}. Not confirmed on new customers.${r.budgetRose ? " The campaign's budget rose by 10% or more in a week this ad carried it." : ""}`;
  return <span title={why} className={`inline-block rounded border px-1.5 py-0.5 text-xs whitespace-nowrap ${OUTCOME_CLS[c.outcome]}`}>{OUTCOME_LABEL[c.outcome]}{r.budgetRose && c.outcome !== "too_early" ? " ↑" : ""}</span>;
}

/** one colour per label group, the same in the spend bar, the lists and the legend */
export const LABEL_COLOR: Record<LabelGroup, string> = { breakthrough: "var(--ok)", spend: "var(--warning)", kpi: "var(--primary)", loser: "var(--destructive)", early: "rgba(255,255,255,0.16)" };

export const STATUS_CLS: Record<TestStatus, string> = {
  Scaling: "bg-ok/15 text-ok border-ok/30",
  Promising: "bg-primary/15 text-primary border-primary/30",
  Testing: "bg-foreground/[0.05] text-foreground/60 border-foreground/[0.1]",
  "Not picked up": "bg-warning/10 text-warning border-warning/25",
  Stopped: "bg-foreground/[0.03] text-foreground/35 border-foreground/[0.06]",
};
export function StatusTag({ status }: { status: TestStatus }) {
  return <span className={`inline-block rounded border px-1.5 py-0.5 text-xs whitespace-nowrap ${STATUS_CLS[status]}`}>{status}</span>;
}

/** "C0397 · Hook 1": the ID first, when the creative has one */
export const adTitle = (t: Pick<TaggedCreative, "code" | "c">): string => (t.code ? `${t.code} · ${t.c.name}` : t.c.name);

export function Thumb({ url, size = "h-10 w-10" }: { url: string | null; size?: string }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return <div className={`${size} rounded bg-foreground/[0.04] flex items-center justify-center shrink-0`}><ImageOff size={13} className="text-foreground/25" /></div>;
  return <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} className={`${size} rounded object-cover bg-foreground/[0.04] shrink-0`} />;
}

const ADS_SHOWN = 8;
/** The ads behind a number: one line each, biggest spend first. */
export function AdList({ ads, currency }: { ads: TaggedCreative[]; currency: string }) {
  const [all, setAll] = useState(false);
  const list = [...ads].sort((a, b) => b.c.totals.spend - a.c.totals.spend);
  return (
    <div className="space-y-1.5">
      {list.slice(0, all ? undefined : ADS_SHOWN).map((t) => (
        <div key={t.c.key} className="flex items-center gap-2.5 text-[13px] text-foreground/60 min-w-0">
          <Thumb url={t.c.thumbnailUrl} size="h-8 w-8" />
          <span className="text-foreground/85 shrink-0">{t.code ?? "—"}</span>
          <span className="truncate max-w-[220px]" title={t.c.name}>{t.c.name}</span>
          <span className="shrink-0">{money(t.c.totals.spend, 0, currency)}</span>
          <span className="shrink-0">{x2(t.c.rates.roas)}</span>
          <span className={`shrink-0 ${adTone(t.c)}`} title={VS_TITLE}>{vs(t.c.rates.vsCampaign)} vs. campaign</span>
          <span className="shrink-0" title={FREQ_TITLE}>freq. {freq(t.c.rates.frequency)}</span>
          <OutcomeTag c={t.c} />
          {t.hookLine && <span className="truncate italic text-foreground/40 min-w-0">“{t.hookLine}”</span>}
        </div>
      ))}
      {list.length > ADS_SHOWN && <button type="button" onClick={() => setAll((v) => !v)} className="text-xs text-primary/80 hover:text-primary">{all ? "Show fewer" : `Show all ${num(list.length)}`}</button>}
    </div>
  );
}
