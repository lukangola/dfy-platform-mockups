/**
 * DESIGN: Studio Control Room — Retention
 *
 * One long page for the ACTIVE brand: repeat purchases and subscriptions first
 * (RetentionView), then Offer economics (cohort LTV vs CAC, moved here from the
 * Performance page unchanged). Jump links at the top scroll to each part.
 *
 * Reads the same synced data as Performance; connecting sources and Refresh stay there.
 * Access: managers + admins, on brands an admin unlocked in Settings → Clients
 * (brands.performance_enabled) — the same switch as Performance.
 * Spec: docs/superpowers/specs/2026-12-04-retention-page-design.md
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Loader2, Lock, Repeat, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useBrand } from "@/contexts/BrandContext";
import { usePerformanceData } from "@/hooks/usePerformanceData";
import { EmptyState, selectCls } from "@/components/PerformanceUi";
import OfferEconomicsView from "@/components/OfferEconomicsView";
import RetentionView, { RETENTION_SECTIONS } from "@/components/RetentionView";
import { validTimeZone, type RegionKey } from "@shared/performance/engine";

const OFFERS_ID = "ret-offers";
const LINKS = [...RETENTION_SECTIONS, { id: OFFERS_ID, label: "Offer economics" }];

/**
 * Jump links. They sit in the page flow and pin to the top of the window once scrolled past.
 * (CSS sticky cannot do this here: the workspace's <main> is an overflow container that never
 * scrolls itself, so sticky children scroll away with the window.) Own component, so pinning
 * re-renders these few buttons and not the charts.
 */
function JumpNav() {
  const slot = useRef<HTMLDivElement>(null);
  const [pin, setPin] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const read = () => {
      const r = slot.current?.getBoundingClientRect();
      const next = r && r.top < 0 ? { left: Math.round(r.left), width: Math.round(r.width) } : null;
      setPin((prev) => (prev?.left === next?.left && prev?.width === next?.width ? prev : next));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => { window.removeEventListener("scroll", read); window.removeEventListener("resize", read); };
  }, []);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div ref={slot} className="h-[41px]">
      <nav
        aria-label="Sections"
        className="z-20 h-[41px] flex items-center gap-1 overflow-x-auto scrollbar-thin bg-background/95 backdrop-blur border-b border-foreground/[0.06]"
        style={pin ? { position: "fixed", top: 0, left: pin.left, width: pin.width } : undefined}
      >
        {LINKS.map((l) => (
          <button key={l.id} type="button" onClick={() => jump(l.id)} className="shrink-0 px-2.5 py-1 rounded-full text-xs text-foreground/50 hover:text-primary hover:bg-foreground/[0.04] transition-colors">
            {l.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function RetentionPage() {
  const { role } = useAuth();
  const { activeBrandId, activeBrand } = useBrand();
  const canUse = role === "admin" || role === "manager";
  const unlocked = Boolean(activeBrand?.performanceEnabled); // admin switch in Settings → Clients
  const [country, setCountry] = useState<RegionKey | "">("");
  const { config, running, data, source, error } = usePerformanceData(activeBrandId, canUse && unlocked);

  const currency = config?.currency ?? "EUR";
  const tz = validTimeZone(config?.timezone);
  // Stable across re-renders (the status poll re-renders the page) so the views' memos hold.
  const productLines = useMemo(() => (config?.productLines ?? []).map(({ key, label }) => ({ key, label })), [config?.productLines]);

  if (!canUse) {
    return <EmptyState icon={ShieldAlert} title="Managers and admins only" body="Ask an admin to upgrade your role to see client retention." />;
  }
  if (!activeBrandId) {
    return <EmptyState icon={Repeat} title="Select a brand" body="Retention is scoped to the active brand. Pick one in the switcher above." />;
  }
  if (!unlocked) {
    return (
      <EmptyState
        icon={Lock}
        title={`Retention is locked for ${activeBrand?.name ?? "this brand"}`}
        body={role === "admin"
          ? "Unlock it in Settings → Clients (Performance switch, it covers both pages). Then connect the brand's Shopify and ad accounts on the Performance page."
          : "Ask an admin to unlock it in Settings → Clients."}
        action={role === "admin" ? { label: "Open Settings → Clients", href: "/workspace/settings?tab=clients" } : undefined}
      />
    );
  }

  const regions = data?.regions ?? [];
  const regLabel = country ? (regions.find((x) => x.key === country)?.label ?? country) : null;

  return (
    <div className="p-8 space-y-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] font-mono text-foreground/30 uppercase tracking-widest">Retention / Repeat purchases and subscriptions</div>
          <h1 className="text-lg font-medium text-foreground/90 mt-1">{activeBrand?.name ?? "Brand"}</h1>
          <p className="text-[13px] text-foreground/40 mt-1">
            {regLabel ? `Market: ${regLabel}` : "All markets"} · Shopify orders{running ? " · syncing…" : ""} ·{" "}
            <Link href="/workspace/performance" className="text-primary/70 hover:text-primary">data sources and refresh are on Performance</Link>
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">
          Country
          <select className={selectCls} value={country} onChange={(e) => setCountry(e.target.value as RegionKey | "")}>
            <option value="">Total</option>
            {regions.map((rg) => <option key={rg.key} value={rg.key}>{rg.label}</option>)}
          </select>
        </label>
      </div>

      <JumpNav />

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          <AlertTriangle size={13} /> {error}
        </div>
      )}

      {source === null ? (
        !error && <div className="flex items-center gap-2 text-foreground/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading…</div>
      ) : source !== "live" ? (
        <p className="text-[13px] text-foreground/45">Retention needs live data: connect Shopify under Performance → Data sources.</p>
      ) : (
        <>
          <RetentionView brandId={activeBrandId} region={country || null} currency={currency} tz={tz} syncing={running} reloadKey={data?.now ?? 0} />
          <section id={OFFERS_ID} className="scroll-mt-16 space-y-4 pt-4 border-t border-foreground/[0.06]">
            <div>
              <h2 className="text-sm font-medium text-foreground/85">Offer economics</h2>
              <p className="text-[13px] text-foreground/40 mt-0.5">Which front-end offer is worth buying customers for: gross profit per customer against what a new customer cost.</p>
            </div>
            <OfferEconomicsView
              brandId={activeBrandId}
              region={country || null}
              currency={currency}
              tz={tz}
              data={data}
              productLines={productLines}
              syncing={running}
              reloadKey={data?.now ?? 0}
            />
          </section>
        </>
      )}
    </div>
  );
}
