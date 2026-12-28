// client/src/components/CreativeTagsView.tsx
/**
 * Creatives page: the ad records and the tables built on them.
 * Records tab:
 *   Analysis    Claude records each ad → proposes the brand's lists → a person confirms → ads are put onto them
 *   Review      check the records, biggest spend first
 *   Breakdown   spend and Meta's numbers per value of any field, with a second field and the ads inside
 *   Matrix      any two fields against each other
 *   Awareness   the 12 levels: where the spend is, which are empty
 *   Opportunities  what to scale and which gaps to test next
 *   Launch mix  what was launched in a week
 *   Names       what each active ad would be called
 * Rules: shared/performance/creativeTags.ts and adRecord.ts.
 * Spec: docs/superpowers/specs/2026-12-19-ad-record-teardown-iterations-design.md
 */
import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { PerformanceCreatives } from "@/lib/api";
import { selectCls } from "@/components/PerformanceUi";
import { bodyCls, cardCls, pc, tdCls, thCls } from "@/components/creativesUi";
import { AwarenessView, OpportunitiesView } from "@/components/creatives/CoverageView";
import { Breakdown } from "@/components/creatives/Breakdown";
import { MatrixView } from "@/components/creatives/MatrixView";
import { ReviewPanel } from "@/components/creatives/ReviewPanel";
import { TaggingPanel } from "@/components/creatives/TaggingPanel";
import { Section, colorOf } from "@/components/creatives/ui";
import { num } from "@shared/performance/engine";
import type { CreativesBuild } from "@shared/performance/creatives";
import {
  LAUNCH_DIMS, dimLabel, labelOf, launchMix, launchWeeks, newValues, productCodeOf, renameSheet,
  type MixDim, type PastCreative, type StoredCreativeTags, type TaggedCreative, type Taxonomy, type TaxonomyState,
} from "@shared/performance/creativeTags";

/** jump links: the record sections of the Records tab, and the tables of the Explore tab */
export const RECORD_SECTIONS = [
  { id: "cr-tagging", label: "Analysis" },
  { id: "cr-review", label: "Review" },
  { id: "cr-naming", label: "Names" },
];
export const EXPLORE_TAG_SECTIONS = [
  { id: "cr-mix", label: "Breakdown" },
  { id: "cr-matrix", label: "Matrix" },
  { id: "cr-awareness", label: "Awareness" },
  { id: "cr-opportunities", label: "Opportunities" },
  { id: "cr-launch", label: "Launch mix" },
];

type Products = Array<{ key: string; label: string }>;

// ── Launch mix ───────────────────────────────────────────────────────────────

function Donut({ title, slices, tax, dim, products }: { title: string; slices: Array<{ value: string; count: number }>; tax: Taxonomy; dim: MixDim; products: Array<{ key: string; label: string }> }) {
  const total = slices.reduce((s, x) => s + x.count, 0);
  const label = (v: string) => labelOf(tax, dim, v, products);
  const color = (v: string) => colorOf(tax, dim, v, products);
  return (
    <div className={`${cardCls} p-3`}>
      <div className="text-[13px] text-foreground/70 mb-1">{title}</div>
      <div className="relative h-36">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="count" nameKey="value" innerRadius={42} outerRadius={62} stroke="var(--background)" strokeWidth={2} isAnimationActive={false}>
              {slices.map((s) => <Cell key={s.value} fill={color(s.value)} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => {
              const p = active && payload?.[0] ? (payload[0].payload as { value: string; count: number }) : null;
              return p ? <div className="rounded-md border border-foreground/[0.1] bg-card px-2.5 py-1.5 text-[13px] text-foreground/80">{label(p.value)}: {p.count} ({pc(total ? p.count / total : 0)})</div> : null;
            }} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-lg font-display font-medium tracking-tight text-foreground/85">{total}</div><div className="text-[11px] text-foreground/35">total</div>
        </div>
      </div>
      <div className="mt-2 space-y-0.5">
        {slices.map((s) => (
          <div key={s.value} className="flex items-center gap-1.5 text-xs text-foreground/60">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: color(s.value) }} />
            <span className="truncate">{label(s.value)}</span><span className="ml-auto text-foreground/40">{s.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function LaunchMixView({ list, tax, products, from }: { list: TaggedCreative[]; tax: Taxonomy; products: Products; from: string }) {
  const weeks = useMemo(() => launchWeeks(list, from), [list, from]);
  const [week, setWeek] = useState<string>("");
  const w = weeks.includes(week) ? week : weeks[0] ?? "";
  const mix = useMemo(() => (w ? launchMix(list, w) : null), [list, w]);
  if (!mix) return <p className="text-[13px] text-foreground/45">No creative had its first spend in the selected date range.</p>;
  return (
    <div className="space-y-3">
      <label className="inline-flex items-center gap-2 text-[13px] text-foreground/55">
        Week of
        <select className={selectCls} value={w} onChange={(e) => setWeek(e.target.value)}>{weeks.map((x) => <option key={x} value={x}>{x}</option>)}</select>
        <span className="text-foreground/40">{mix.launched} creatives launched (counted, not weighted by spend)</span>
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {LAUNCH_DIMS.map((d) => <Donut key={d} title={dimLabel(d)} slices={mix.slices[d]} tax={tax} dim={d} products={products} />)}
      </div>
    </div>
  );
}

// ── Names ────────────────────────────────────────────────────────────────────

const NAMES_SHOWN = 20;

function Names({ list, tax }: { list: TaggedCreative[]; tax: Taxonomy }) {
  const sheet = useMemo(() => renameSheet(list, (pl) => productCodeOf(tax, pl)), [list, tax]);
  return (
    <div className={`${cardCls} p-4 space-y-3`}>
      <p className="text-[13px] text-foreground/60">
        Pattern: <span className="text-foreground/80">ID_PRODUCT_ANGLE-SUBANGLE_PROFILE_LEVEL_STRUCTURE_FORMAT_CREATOR_STRATEGIST-EDITOR_HOOK_ORIGIN</span>. X means unknown. This is a preview: strategist, editor and the renaming itself come in the next phases.
      </p>
      {!sheet.length ? <p className="text-[13px] text-foreground/40">No analysed, active ad in this selection yet.</p> : (
        <div className="overflow-x-auto max-h-80 overflow-y-auto border border-foreground/[0.06] rounded">
          <table className="w-full text-left">
            <thead><tr className="border-b border-foreground/[0.06]"><th className={thCls}>Current name</th><th className={thCls}>New name</th></tr></thead>
            <tbody className={bodyCls}>
              {sheet.slice(0, NAMES_SHOWN).map((r) => (
                <tr key={r.adId} className="border-b border-foreground/[0.04]"><td className={`${tdCls} text-foreground/55`}>{r.oldName}</td><td className={`${tdCls} text-foreground/85`}>{r.newName}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sheet.length > NAMES_SHOWN && <p className="text-[13px] text-foreground/40">The first {NAMES_SHOWN} of {num(sheet.length)} active ads.</p>}
    </div>
  );
}

// ── All sections ─────────────────────────────────────────────────────────────

/** `list`, `stored` and `taxState` live in CreativesView: its tables show the same values. */
export default function CreativeTagsView({ part, brandId, res, built, list, past, stored, taxState, onSaved, onAccepted, onTaxonomy, currency }: {
  /** which tab's sections to show */
  part: "explore" | "records";
  past: PastCreative[]; onAccepted: (tags: Record<string, StoredCreativeTags>) => void;
  brandId: string; res: PerformanceCreatives; built: CreativesBuild; list: TaggedCreative[]; stored: Record<string, StoredCreativeTags>; taxState: TaxonomyState;
  onSaved: (key: string, s: StoredCreativeTags | null) => void; onTaxonomy: (s: TaxonomyState) => void; currency: string;
}) {
  const tax = taxState.taxonomy;
  const names = useMemo(() => new Map(built.all.map((c) => [c.key, `${stored[c.key]?.code ?? ""} ${c.name}`.trim()])), [built.all, stored]);
  // a creative outside the range still has its code (examples can come from any time)
  const nameOf = (key: string) => names.get(key) ?? stored[key]?.code ?? key;
  const proposals = useMemo(() => newValues(stored), [stored]);
  if (part === "records") {
    return (
      <>
      <Section id="cr-tagging" title="Analysis" note="Claude watches each ad (video or image, speech, copy, landing page) and fills one record per ad. You confirm the brand's lists once; after that new ads are analysed after each sync.">
        <TaggingPanel brandId={brandId} currency={currency} state={taxState} products={res.products} nameOf={nameOf} proposals={proposals} onTaxonomy={onTaxonomy} />
      </Section>
      <Section id="cr-review" title="Review" note="Claude's values count right away. Check the ads that carry the spend first. What you change or accept stays, also when the lists change later.">
        <ReviewPanel list={list} tax={tax} brandId={brandId} products={res.products} stored={stored} currency={currency} onSaved={onSaved} onAccepted={onAccepted} />
      </Section>
      <Section id="cr-naming" title="Names">
        <Names list={list} tax={tax} />
      </Section>
    </>
    );
  }
  return (
    <>
      <Section id="cr-mix" title="Breakdown" note="Spend and Meta's numbers for every value of a field. Open a row for its ads, or pick a second field. “vs. campaign” compares with the average of the ads' own campaigns, so promo campaigns do not distort it: 1.00 is average.">
        <Breakdown confirmed={taxState.status === "confirmed"} list={list} tax={tax} products={res.products} currency={currency} />
      </Section>
      <Section id="cr-matrix" title="Matrix" note="Two fields against each other: where the spend is, and what was never run. Click a cell for its ads.">
        <MatrixView list={list} tax={tax} currency={currency} />
      </Section>
      <Section id="cr-awareness" title="Awareness" note="What the viewer already knows in the first seconds, from cold to warm. Playbook order: levels 7–10 first, then 2–6, then 1. Levels 11 and 12 are always on.">
        <AwarenessView list={list} past={past} tax={tax} currency={currency} />
      </Section>
      <Section id="cr-opportunities" title="Opportunities" note="Where to test next, from fixed rules. A pattern across a few ads is a hypothesis, not proof; a longer date range makes it firmer. Pure offer ads are left out.">
        <OpportunitiesView list={list} past={past} tax={tax} products={res.products} currency={currency} />
      </Section>
      <Section id="cr-launch" title="Launch mix" note="What was bet on in a week: creatives whose first spend falls in that week.">
        <LaunchMixView list={list} tax={tax} products={res.products} from={res.from} />
      </Section>
    </>
  );
}
