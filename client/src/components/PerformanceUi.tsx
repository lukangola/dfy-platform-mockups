/** Small presentational pieces shared by the Performance and Retention pages. */
import { Link } from "wouter";

export function SegButton({ active, onClick, title, children }: { active: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      title={title}
      className={`px-3 py-1.5 rounded-md text-[11px] font-mono tracking-wide transition-colors ${
        active ? "bg-cyan-500/15 text-cyan-300 border border-cyan-400/30" : "text-white/45 hover:text-white/75 hover:bg-white/[0.04] border border-transparent"
      }`}
    >
      {children}
    </button>
  );
}

export const selectCls = "bg-[#0D0F12] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-[11px] font-mono text-white/80 focus:outline-none focus:border-cyan-400/40";

export function EmptyState({ icon: Icon, title, body, action }: { icon: React.ElementType; title: string; body: string; action?: { label: string; href: string } }) {
  return (
    <div className="p-8">
      <div className="rounded-xl border border-white/[0.07] bg-[#0D0F12] p-10 text-center">
        <Icon size={22} className="mx-auto text-white/30" />
        <div className="mt-3 text-sm font-medium text-white/80">{title}</div>
        <div className="mt-1 text-xs text-white/40 font-mono">{body}</div>
        {action && (
          <Link href={action.href} className="mt-4 inline-flex items-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-mono text-cyan-300 hover:bg-cyan-500/20">
            {action.label}
          </Link>
        )}
      </div>
    </div>
  );
}
