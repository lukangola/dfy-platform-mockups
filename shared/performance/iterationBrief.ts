// shared/performance/iterationBrief.ts
/**
 * Creatives page: the brief Claude writes for one suggested iteration, and what is kept of it on its
 * Ad Pipeline card. Claude's answer is cleaned here, so the server and the browser show the same thing.
 *   gap     one field of a proven ad changed: hook options and the full script
 *   hooks   new hooks for a spend winner that reaches the same people; the body stays
 * Pure module: no I/O. Specs: docs/superpowers/specs/2026-12-23-creatives-overview-design.md,
 * 2026-12-19-ad-record-teardown-iterations-design.md (section 6).
 */
import { UNCLEAR, isFieldId, stageOf, type FieldId } from "./adRecord.js";
import type { Suggestion } from "./pulse.js";

export type BriefKind = "gap" | "hooks";
/** Which suggestion to write: the ad it starts from and, for a gap, the field and its new value. */
export interface BriefRequest { key: string; kind: BriefKind; field?: FieldId; value?: string }

export function requestOf(s: Suggestion): BriefRequest {
  return s.kind === "gap" ? { key: s.ad.c.key, kind: "gap", field: s.gap.field, value: s.gap.to } : { key: s.ad.c.key, kind: "hooks" };
}
/** One brief per suggestion: the same key finds the card again instead of paying Claude twice. */
export function briefKey(r: BriefRequest): string {
  return r.kind === "gap" ? `gap|${r.key}|${r.field}|${r.value}` : `hooks|${r.key}`;
}
/** A request from the browser, or null when it is not one. */
export function readRequest(raw: unknown): BriefRequest | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const key = typeof o.key === "string" && /^[visa]:.+/.test(o.key) && o.key.length <= 200 ? o.key : null;
  if (!key) return null;
  if (o.kind === "hooks") return { key, kind: "hooks" };
  if (o.kind !== "gap" || typeof o.field !== "string" || !isFieldId(o.field) || typeof o.value !== "string" || !o.value || o.value.length > 80) return null;
  return { key, kind: "gap", field: o.field, value: o.value };
}

export const HOOK_TYPES = ["juxtaposition", "loss_aversion", "opposite", "promise", "colder_level", "other"] as const;
export type HookType = (typeof HOOK_TYPES)[number];
export const HOOK_TYPE_LABEL: Record<HookType, string> = { juxtaposition: "Juxtaposition", loss_aversion: "Loss aversion", opposite: "Do the opposite", promise: "Promise", colder_level: "One level colder", other: "Other" };
export const SCRIPT_PARTS = ["hook", "bridge", "body", "payoff", "pitch"] as const;
export type ScriptPart = (typeof SCRIPT_PARTS)[number];

export interface BriefHook {
  line: string; type: HookType;
  /** the two things that do not belong together; "" when the hook has none */
  hot: string; cold: string;
  /** what has to be true or filmed for this line */
  needs: string;
  /** hooks only: the line that leads into the unchanged body; "" when the original second line fits */
  bridge: string;
}
export interface ScriptLine { part: ScriptPart; line: string; /** what is on screen, on-screen text included */ visual: string }
export interface IterationBrief {
  title: string;
  /** one line: what should move and why */
  hypothesis: string;
  keeps: string; changes: string;
  hooks: BriefHook[];
  /** the full script, in order; empty for a hook set (the body stays) */
  script: ScriptLine[];
  /** facts, numbers, quotes and filmed tests to check before briefing; every [bracketed] claim is in here */
  toConfirm: string[];
  /** "" unless the ad names another company's product or needs a legal look */
  legal: string;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const empty = (s: string): string => (/^\(?(none|n\/a|not applicable|-|—)\)?\.?$/i.test(s) ? "" : s);

/** Every "[claim to confirm]" in the texts, once each, in order. */
export function bracketed(texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) for (const m of Array.from(t.matchAll(/\[([^\][]{3,200})\]/g))) { const s = m[1].trim(); if (!out.includes(s)) out.push(s); }
  return out;
}

export const MIN_HOOKS = 3, MIN_SCRIPT_LINES = 4;

/** Claude's JSON → a brief. Throws when it is not usable (too few hooks, or no script for a gap), so nothing half-written reaches a card. */
export function normalizeBrief(raw: unknown, kind: BriefKind): IterationBrief {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const hooks = list(o.hooks).flatMap((h): BriefHook[] => {
    const x = (h && typeof h === "object" ? h : {}) as Record<string, unknown>;
    const line = text(x.line, 300);
    if (!line) return [];
    const type = (HOOK_TYPES as readonly string[]).includes(String(x.type)) ? (x.type as HookType) : "other";
    return [{ line, type, hot: empty(text(x.hot, 120)), cold: empty(text(x.cold, 120)), needs: empty(text(x.needs, 300)), bridge: kind === "hooks" ? empty(text(x.bridge, 400)) : "" }];
  }).slice(0, 10);
  const script = kind === "hooks" ? [] : list(o.script).flatMap((l): ScriptLine[] => {
    const x = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
    const line = text(x.line, 1200), visual = empty(text(x.visual, 500));
    if (!line && !visual) return [];
    return [{ part: (SCRIPT_PARTS as readonly string[]).includes(String(x.part)) ? (x.part as ScriptPart) : "body", line, visual }];
  }).slice(0, 80);
  if (hooks.length < MIN_HOOKS) throw new Error(`Claude wrote ${hooks.length} hooks; a brief needs at least ${MIN_HOOKS}`);
  if (kind === "gap" && script.length < MIN_SCRIPT_LINES) throw new Error("Claude returned no full script");
  const given = list(o.to_confirm ?? o.toConfirm).map((x) => text(x, 300)).filter(Boolean);
  const marked = bracketed([...hooks.flatMap((h) => [h.line, h.bridge]), ...script.flatMap((l) => [l.line, l.visual])]);
  // a bracketed claim Claude forgot to list is added: nothing marked may reach a brief unlisted
  const toConfirm = [...given, ...marked.filter((m) => !given.some((g) => g.toLowerCase().includes(m.toLowerCase())))].slice(0, 30);
  return {
    title: text(o.title, 120) || (kind === "hooks" ? "New hooks" : "New version"), hypothesis: text(o.hypothesis, 400), keeps: text(o.keeps, 500), changes: text(o.changes, 500),
    hooks, script, toConfirm, legal: empty(text(o.legal, 400)),
  };
}

/** The script as plain text, one block per line, for copying. */
export function scriptText(b: IterationBrief): string {
  return b.script.map((l) => `${l.part.toUpperCase()}: ${l.line}${l.visual ? `\n[Visual: ${l.visual}]` : ""}`).join("\n\n");
}

export type Values = Partial<Record<FieldId, string[]>>;
/** The planned record: the parent's values with the one field changed. A new level sets its stage; a new angle leaves the sub-angle open. */
export function plannedValues(parent: Values, field: FieldId | undefined, value: string | undefined): Values {
  const out: Values = { ...parent };
  if (!field || !value) return out;
  out[field] = [value];
  if (field === "level") out.stage = [stageOf(value)];
  if (field === "angle" && parent.angle?.[0] !== value) out.subAngle = [UNCLEAR];
  return out;
}

/** What an Ad Pipeline card keeps of a brief (in its `brief.iteration`). */
export interface StoredIteration {
  key: string; kind: BriefKind;
  parentKey: string; parentCode: string | null; parentName: string;
  /** gap only */
  field: FieldId | null; from: string | null; value: string | null;
  /** "Awareness level: 6 → 8" or "New hooks, same body", with labels */
  change: string;
  brief: IterationBrief;
  planned: Values;
  /** the parent's numbers when the brief was written */
  numbers: { from: string; to: string; spend: number; campaignShare: number; frequency: number | null; roas: number | null; vsCampaign: number | null; outcome: string } | null;
  model: string; costUsd: number; createdAt: string;
}
/** A brief as the Creatives page lists it. */
export interface BriefEntry { cardId: string; iteration: StoredIteration }
