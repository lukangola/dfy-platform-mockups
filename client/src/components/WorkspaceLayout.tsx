/**
 * DESIGN: Studio Control Room — Workspace Shell
 * Persistent sidebar navigation for the brand workspace
 * Dark background (#0D0F12), Cyan accent (#00D4FF)
 * JetBrains Mono for labels, Inter for body
 */
import { InanaLogo } from "./InanaLogo";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Package, Palette, LayoutGrid, ChevronLeft, ChevronRight,
  Settings, HelpCircle, FolderOpen, Zap, LogOut, Crown, Shield, Headset, Radar,
  LayoutDashboard, BarChart3, Lock, Repeat, Clapperboard,
} from "lucide-react";
import BrandSwitcher from "./BrandSwitcher";
import { useAuth } from "@/contexts/AuthContext";
import { useBrand } from "@/contexts/BrandContext";
import { useJobsPulse } from "@/hooks/useJobsPulse";

interface WorkspaceLayoutProps {
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, path: "/workspace/dashboard", description: "Jobs overview" },
  { id: "products", label: "Products", icon: Package, path: "/workspace/products", description: "Product repository" },
  { id: "brand", label: "Brand Info", icon: Palette, path: "/workspace/brand", description: "Brand identity" },
  { id: "apps", label: "Apps", icon: LayoutGrid, path: "/workspace/apps", description: "Tool suite" },
  { id: "assets", label: "Assets", icon: FolderOpen, path: "/workspace/assets", description: "Generated content" },
  { id: "workflows", label: "Workflows", icon: Zap, path: "/workspace/workflows", description: "Automated pipelines" },
];

// Client Console is gated: only managers/admins, and only when the
// active brand is flagged as a Done-For-You client. Inserted right after
// Products so it sits with the other client-facing surfaces.
const CLIENT_CONSOLE_ITEM = {
  id: "console",
  label: "Client Console",
  icon: Headset,
  path: "/workspace/console",
  description: "Client share + feedback",
};

// Ad Inspo Console: available to managers/admins on ANY brand (not DFY-gated).
// Pinned to the top of the nav when visible.
const AD_CONSOLE_ITEM = {
  id: "ad-console",
  label: "Ad Inspo Console",
  icon: Radar,
  path: "/workspace/ad-console",
  description: "Competitor + trend command center",
};

// Ad Pipeline Kanban: same audience as the Ad Console (managers/admins, any
// brand). Sits right after the Ad Console in the nav.
const AD_PIPELINE_ITEM = {
  id: "ad-pipeline",
  label: "Ad Pipeline",
  icon: LayoutGrid,
  path: "/workspace/apps/ad-pipeline",
  description: "Ad production kanban",
};

// Performance: ecom KPI dashboard (revenue, CM, ROAS, NCPA by region/platform).
// Managers/admins see it on every brand; it opens a locked page (lock icon here)
// until an admin unlocks the brand in Settings → Clients.
const PERFORMANCE_ITEM = {
  id: "performance",
  label: "Performance",
  icon: BarChart3,
  path: "/workspace/performance",
  description: "Ecom KPI dashboard",
};

// Retention: repeat purchases, subscriptions and offer economics (cohort LTV vs CAC).
// Same access and the same per-brand unlock as Performance, directly below it.
const RETENTION_ITEM = {
  id: "retention",
  label: "Retention",
  icon: Repeat,
  path: "/workspace/retention",
  description: "Repeat purchases and subscriptions",
};

// Creatives: creative reporting from Meta's ad-level numbers (top creatives, recent tests, landing pages).
// Same access and the same per-brand unlock as Performance, directly below Retention.
const CREATIVES_ITEM = {
  id: "creatives",
  label: "Creatives",
  icon: Clapperboard,
  path: "/workspace/creatives",
  description: "Creative reporting",
};

export default function WorkspaceLayout({ children }: WorkspaceLayoutProps) {
  const [location] = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const { user, role, logout } = useAuth();
  const { activeBrand, activeBrandId } = useBrand();
  const runningJobs = useJobsPulse(activeBrandId ?? null, user?.id ?? null);

  const isManager = role === "admin" || role === "manager";
  // Ad Inspo Console + Ad Pipeline are available to managers/admins on ANY brand.
  const showAdTools = isManager;
  // Client Console stays DFY-only: it's the client-facing share + feedback
  // surface, only meaningful for done-for-you brands.
  const showClientConsole = isManager && Boolean(activeBrand?.isDfyClient);
  // Dashboard is always the first entry — jobs overview lands above
  // everything else, including the (manager-only) Ad Console pin.
  // Client Console sits right after Products.
  const navItems = [
    NAV_ITEMS[0], // Dashboard
    ...(showAdTools ? [PERFORMANCE_ITEM, RETENTION_ITEM, CREATIVES_ITEM] : []),
    ...(showAdTools ? [AD_CONSOLE_ITEM, AD_PIPELINE_ITEM] : []),
    NAV_ITEMS[1], // Products
    ...(showClientConsole ? [CLIENT_CONSOLE_ITEM] : []),
    NAV_ITEMS[2], // Brand Info
    NAV_ITEMS[3], // Apps
    ...NAV_ITEMS.slice(4), // Assets, Workflows
  ];

  // A nav item matches when the URL is its path or a sub-path of it. Several
  // items can match at once (e.g. /workspace/apps/ad-pipeline matches both
  // "Apps" → /workspace/apps and "Ad Pipeline" → /workspace/apps/ad-pipeline),
  // so only the LONGEST (most specific) match is highlighted.
  const matchesPath = (path: string) => location === path || location.startsWith(path + "/");
  const activePath =
    navItems
      .map((i) => i.path)
      .filter(matchesPath)
      .sort((a, b) => b.length - a.length)[0] ?? null;
  const isActive = (path: string) => path === activePath;
  const performanceLocked = !activeBrand?.performanceEnabled;
  const settingsActive = location.startsWith("/workspace/settings");

  return (
    <div
      className="min-h-screen flex"
      style={{
        background: "linear-gradient(180deg, var(--background) 0%, var(--card) 100%)",
        color: "var(--foreground)",
      }}
    >
      {/* Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 64 : 220 }}
        transition={{ duration: 0.2, ease: "easeInOut" }}
        className="h-screen sticky top-0 border-r border-foreground/[0.06] flex flex-col shrink-0 overflow-hidden"
        style={{ background: "var(--background)" }}
      >
        <div className={`flex items-center h-14 shrink-0 ${collapsed ? "justify-center" : "px-4"}`}>
          <InanaLogo compact={collapsed} />
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
          {!collapsed && (
            <div className="text-[10px] font-mono text-foreground/20 uppercase tracking-widest px-3 py-2 mb-1">
              Navigation
            </div>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.path);
            return (
              <Link key={item.id} href={item.path}>
                <button
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs transition-all group relative ${
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-foreground/40 hover:text-foreground/70 hover:bg-foreground/[0.03]"
                  }`}
                >
                  <Icon size={16} className={`shrink-0 ${active ? "text-primary" : "text-foreground/40 group-hover:text-foreground/60"}`} />
                  <AnimatePresence>
                    {!collapsed && (
                      <motion.span
                        initial={{ opacity: 0, width: 0 }}
                        animate={{ opacity: 1, width: "auto" }}
                        exit={{ opacity: 0, width: 0 }}
                        className=" overflow-hidden whitespace-nowrap"
                      >
                        {item.label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                  {(item.id === "performance" || item.id === "retention" || item.id === "creatives") && performanceLocked && !collapsed && (
                    <Lock size={11} className="ml-auto shrink-0 text-foreground/25" aria-label="Locked for this brand" />
                  )}
                  {item.id === "dashboard" && runningJobs > 0 && !collapsed && (
                    <span className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-primary/20 text-primary text-xs px-1">
                      {runningJobs}
                    </span>
                  )}
                  {/* Collapsed sidebar has no room for a count — show a passive running dot. */}
                  {item.id === "dashboard" && runningJobs > 0 && collapsed && (
                    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-primary" />
                  )}
                  {active && (
                    <motion.div
                      layoutId="sidebar-active"
                      className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-primary"
                      style={{ boxShadow: "none" }}
                    />
                  )}
                  {/* Tooltip for collapsed state */}
                  {collapsed && (
                    <div className="absolute left-full ml-2 px-2 py-1 rounded bg-card border border-foreground/[0.08] text-xs text-foreground/60 whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                      {item.label}
                    </div>
                  )}
                </button>
              </Link>
            );
          })}
        </nav>

        {/* Workspace picker — sits right above the user row; its menu opens upward. */}
        <BrandSwitcher collapsed={collapsed} />

        {/* User Profile Row — sits above System block. Single source of
            truth for the signed-in user's identity in the workspace shell.
            Click to navigate to Settings; the LogOut icon signs out. */}
        {user && (
          <div className="border-t border-foreground/[0.06] p-2">
            {!collapsed ? (
              <div className="flex items-center gap-2 px-2 py-2 rounded-lg bg-foreground/[0.02] border border-foreground/[0.04]">
                <div className="w-7 h-7 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-primary text-[11px] font-medium shrink-0">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] text-foreground/85 truncate leading-tight">{user.name}</div>
                  <div className="text-[11px] text-foreground/40 flex items-center gap-1 mt-0.5">
                    {role === "admin" ? <Crown size={9} className="text-warning" /> : <Shield size={9} />}
                    <span className="uppercase tracking-wider">{role ?? "—"}</span>
                  </div>
                </div>
                <button
                  onClick={() => void logout()}
                  className="p-1.5 rounded-full text-foreground/30 hover:text-destructive hover:bg-destructive/10 transition-all"
                  title="Sign out"
                >
                  <LogOut size={12} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => void logout()}
                className="w-full flex items-center justify-center py-2 rounded-full text-foreground/30 hover:text-destructive hover:bg-destructive/10 transition-all group relative"
                title="Sign out"
              >
                <LogOut size={13} />
                <div className="absolute left-full ml-2 px-2 py-1 rounded bg-card border border-foreground/[0.08] text-xs text-foreground/60 whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                  Sign out — {user.name}
                </div>
              </button>
            )}
          </div>
        )}

        {/* Bottom Section */}
        <div className="border-t border-foreground/[0.06] p-2 space-y-1">
          {!collapsed && (
            <div className="text-[10px] font-mono text-foreground/20 uppercase tracking-widest px-3 py-1 mb-1">
              System
            </div>
          )}
          <Link href="/workspace/settings">
            <button
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs transition-all group relative ${
                settingsActive
                  ? "bg-primary/10 text-primary"
                  : "text-foreground/30 hover:text-foreground/50 hover:bg-foreground/[0.03]"
              }`}
            >
              <Settings size={14} className={`shrink-0 ${settingsActive ? "text-primary" : ""}`} />
              {!collapsed && <span className="">Settings</span>}
              {collapsed && (
                <div className="absolute left-full ml-2 px-2 py-1 rounded bg-card border border-foreground/[0.08] text-xs text-foreground/60 whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                  Settings
                </div>
              )}
            </button>
          </Link>
          <button className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs text-foreground/30 hover:text-foreground/50 hover:bg-foreground/[0.03] transition-all group relative">
            <HelpCircle size={14} className="shrink-0" />
            {!collapsed && <span className="">Help</span>}
            {collapsed && (
              <div className="absolute left-full ml-2 px-2 py-1 rounded bg-card border border-foreground/[0.08] text-xs text-foreground/60 whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
                Help
              </div>
            )}
          </button>

          {/* Collapse Toggle */}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="w-full flex items-center justify-center py-2 rounded-full text-foreground/20 hover:text-foreground/40 hover:bg-foreground/[0.03] transition-all mt-1"
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto">
        {children}
      </main>
    </div>
  );
}
