/** Formatting and table styles shared by the Creatives page components. */
/** Percent with one decimal below 10%, none above. */
export const pc = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(Math.abs(v) < 0.0995 ? 1 : 0)}%`);
export const x2 = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}x`);

export const cardCls = "rounded-xl border border-foreground/[0.07] bg-background";
export const thCls = "px-3 py-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35 font-normal whitespace-nowrap";
/** No colour here: the table body sets the default (bodyCls), so a cell can have its own. */
export const tdCls = "px-3 py-2 text-[12px] font-mono whitespace-nowrap";
export const bodyCls = "text-foreground/75";
