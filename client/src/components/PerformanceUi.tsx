/** Small presentational pieces shared by the Performance and Retention pages. */
import { Link } from "wouter";

export function SegButton({ active, onClick, title, children }: { active: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      title={title}
      className={`px-3 py-1.5 rounded-full text-xs transition-colors ${
        active ? "bg-primary/15 text-primary border border-primary/30" : "text-foreground/45 hover:text-foreground/75 hover:bg-foreground/[0.04] border border-transparent"
      }`}
    >
      {children}
    </button>
  );
}

export const selectCls = "bg-background border border-foreground/[0.08] rounded-md px-2.5 py-1.5 text-[13px] text-foreground/80 focus:outline-none focus:border-primary/40";

export function EmptyState({ icon: Icon, title, body, action }: { icon: React.ElementType; title: string; body: string; action?: { label: string; href: string } }) {
  return (
    <div className="p-8">
      <div className="rounded-xl border border-foreground/[0.07] bg-background p-10 text-center">
        <Icon size={22} className="mx-auto text-foreground/30" />
        <div className="mt-3 text-sm font-medium text-foreground/80">{title}</div>
        <div className="mt-1 text-[13px] text-foreground/40">{body}</div>
        {action && (
          <Link href={action.href} className="mt-4 inline-flex items-center rounded-lg border border-primary/30 bg-primary/10 px-3 py-1.5 text-[13px] text-primary hover:bg-primary/20">
            {action.label}
          </Link>
        )}
      </div>
    </div>
  );
}
