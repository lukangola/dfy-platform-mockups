/**
 * DESIGN: Studio Control Room — Creatives
 *
 * Creative reporting for the ACTIVE brand from Meta's ad-level numbers: an overview first (what
 * works, what to test, what to cut), then the tables and the ad records in two more tabs. Reads
 * data the Meta sync stores; connecting sources and Refresh stay on Performance.
 * Access: managers + admins, on brands an admin unlocked in Settings → Clients
 * (brands.performance_enabled) — the same switch as Performance and Retention.
 * Specs: docs/superpowers/specs/2026-12-10-creative-reporting-dashboard-design.md, 2026-12-23-creatives-overview-design.md
 */
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Clapperboard, Loader2, Lock, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useBrand } from "@/contexts/BrandContext";
import { usePerformanceData } from "@/hooks/usePerformanceData";
import { EmptyState, SegButton } from "@/components/PerformanceUi";
import CreativesView from "@/components/CreativesView";
import { validTimeZone } from "@shared/performance/engine";

const RANGES = [7, 14, 30, 90];

/** Today as YYYY-MM-DD in the shop's time zone (the browser's when unknown). */
function today(tz: string | undefined): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function shiftDay(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export default function CreativesPage() {
  const { role } = useAuth();
  const { activeBrandId, activeBrand } = useBrand();
  const canUse = role === "admin" || role === "manager";
  const unlocked = Boolean(activeBrand?.performanceEnabled); // admin switch in Settings → Clients
  const [days, setDays] = useState(30);
  const { config, running, loadedAt, source, error } = usePerformanceData(activeBrandId, canUse && unlocked, { hours: false });
  const tz = validTimeZone(config?.timezone);
  const to = useMemo(() => today(tz), [tz, loadedAt]);
  const from = shiftDay(to, -(days - 1));

  if (!canUse) {
    return <EmptyState icon={ShieldAlert} title="Managers and admins only" body="Ask an admin to upgrade your role to see creative reporting." />;
  }
  if (!activeBrandId) {
    return <EmptyState icon={Clapperboard} title="Select a brand" body="Creatives is scoped to the active brand. Pick one in the switcher above." />;
  }
  if (!unlocked) {
    return (
      <EmptyState
        icon={Lock}
        title={`Creatives is locked for ${activeBrand?.name ?? "this brand"}`}
        body={role === "admin"
          ? "Unlock it in Settings → Clients (Performance switch, it covers all three pages). Then connect the brand's Meta account on the Performance page."
          : "Ask an admin to unlock it in Settings → Clients."}
        action={role === "admin" ? { label: "Open Settings → Clients", href: "/workspace/settings?tab=clients" } : undefined}
      />
    );
  }

  return (
    <div className="p-8 space-y-8">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] font-mono text-foreground/30 uppercase tracking-widest">Creatives / Meta ads</div>
          <h1 className="text-lg font-medium text-foreground/90 mt-1">{activeBrand?.name ?? "Brand"}</h1>
          <p className="text-[13px] text-foreground/40 mt-1">
            {from} to {to}{running ? " · syncing…" : ""} ·{" "}
            <Link href="/workspace/performance" className="text-primary/70 hover:text-primary">data sources and refresh are on Performance</Link>
          </p>
        </div>
        <div className="inline-flex items-center gap-1">
          {RANGES.map((d) => <SegButton key={d} active={days === d} onClick={() => setDays(d)}>{d} days</SegButton>)}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          <AlertTriangle size={13} /> {error}
        </div>
      )}

      {source === null ? (
        !error && <div className="flex items-center gap-2 text-foreground/40 text-sm"><Loader2 size={14} className="animate-spin" /> Loading…</div>
      ) : source !== "live" ? (
        <p className="text-[13px] text-foreground/45">Creatives needs live data: connect Meta under Performance → Data sources.</p>
      ) : (
        <CreativesView brandId={activeBrandId} from={from} to={to} reloadKey={loadedAt} />
      )}
    </div>
  );
}
