// shared/performance/adRecord.ts
/**
 * The ad record: what an ad is, on every dimension that can explain its performance. Fields and
 * allowed values are those of Marcus's skills `ad-teardown` and `ad-iterations` (tag-schema.md,
 * schema 1.0), so a record made in Claude and one made here can be compared. When a skill changes,
 * change this file and RECORD_SCHEMA.
 *
 * Two kinds of fields:
 *   fixed   the same values for every brand (awareness level, structure, hook devices, …)
 *   brand   angle, sub-angle, profile, desire, mechanism, creator: free text in the record, mapped to
 *           the brand's confirmed lists afterwards (creativeTags.ts)
 * Pure module: no I/O. Spec: docs/superpowers/specs/2026-12-19-ad-record-teardown-iterations-design.md
 */

export const RECORD_SCHEMA = "1.0";
/** the field was looked at and cannot be decided */
export const UNCLEAR = "unclear";

export type FieldGroup = "who" | "how" | "message" | "craft" | "other";
export type BrandFieldId = "angle" | "subAngle" | "profile" | "desire" | "mechanism" | "creator";
export type FixedFieldId =
  | "level" | "stage" | "sophistication"
  | "structure" | "format" | "creatorType" | "creatorGender" | "creatorAge" | "length"
  | "mechanismPresence" | "proof" | "authority" | "authorityTiming" | "enemy" | "urgency" | "stakes" | "valence" | "intensity" | "offer" | "priceShown"
  | "hookAudience" | "hookMode" | "hookDevice" | "hookEmotion" | "hookCuriosity" | "hookStakes" | "hookAction" | "hookSilent"
  | "bridge" | "objections" | "plot" | "showTell" | "customerLanguage" | "pitch" | "loopsClosed"
  | "landingFit" | "origin";
export type FieldId = BrandFieldId | FixedFieldId;

export interface FieldDef {
  id: FieldId;
  label: string;
  group: FieldGroup;
  /** brand = the brand's list; enum = one fixed value; list = several fixed values */
  kind: "brand" | "enum" | "list";
  /** where the value sits in the record; missing = derived, or not part of Claude's record */
  path?: readonly string[];
  values: readonly string[];
  /** the vocabulary may grow: Claude may answer "new:<name>" */
  open?: boolean;
}

const YES_NO = ["yes", "no"] as const;
const SCALE = ["0", "1", "2"] as const;
export const LEVELS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const;
export const STAGES = ["unaware", "problem", "solution", "product", "most"] as const;
export const STRUCTURES = [
  "three_reasons_why", "head_to_head_test", "comparison", "side_effects", "top_benefits", "timeline", "ranking", "warning_signs", "transformation",
  "animated_story", "movie_skit", "one_against_many", "song_ad", "reverse_psychology", "offer_ad", "expert_endorsement", "founder_story", "testimonial", "demonstration",
] as const;
export const FORMATS = [
  "creator_to_camera", "expert_on_camera", "ai_voiceover_broll", "voiceover_creator_clips", "3d_animation", "see_through_body_animation",
  "acted_scene", "static_image", "text_on_screen", "street_interview", "podcast",
] as const;
export const LENGTHS = ["under_15", "15_30", "30_60", "60_90", "over_90"] as const;

export const FIELDS: readonly FieldDef[] = [
  { id: "angle", label: "Angle", group: "who", kind: "brand", path: ["who", "angle"], values: [] },
  { id: "subAngle", label: "Sub-angle", group: "who", kind: "brand", path: ["who", "sub_angle"], values: [] },
  { id: "profile", label: "Customer profile", group: "who", kind: "brand", path: ["who", "customer_profile"], values: [] },
  { id: "desire", label: "Desire", group: "who", kind: "brand", path: ["who", "desire"], values: [] },
  { id: "level", label: "Awareness level", group: "who", kind: "enum", path: ["who", "awareness_level"], values: LEVELS },
  { id: "stage", label: "Awareness stage", group: "who", kind: "enum", values: STAGES },
  { id: "sophistication", label: "Sophistication", group: "who", kind: "enum", path: ["who", "sophistication"], values: ["early", "crowded", "saturated"] },

  { id: "structure", label: "Script structure", group: "how", kind: "enum", path: ["how", "script_structure"], values: STRUCTURES, open: true },
  { id: "format", label: "Visual format", group: "how", kind: "enum", path: ["how", "visual_format"], values: FORMATS, open: true },
  { id: "creator", label: "Creator", group: "how", kind: "brand", path: ["how", "creator", "name"], values: [] },
  { id: "creatorType", label: "Creator type", group: "how", kind: "enum", path: ["how", "creator", "type"], values: ["customer", "ugc_creator", "expert", "founder", "actor", "ai_character", "voice_only", "none"] },
  { id: "creatorGender", label: "Creator gender", group: "how", kind: "enum", path: ["how", "creator", "gender"], values: ["female", "male", "mixed", "n/a"] },
  { id: "creatorAge", label: "Creator age", group: "how", kind: "enum", path: ["how", "creator", "age_band"], values: ["18-29", "30-44", "45-59", "60+", "mixed", "n/a"] },
  { id: "length", label: "Length", group: "how", kind: "enum", values: LENGTHS },

  { id: "mechanism", label: "Mechanism", group: "message", kind: "brand", path: ["message", "mechanism", "text"], values: [] },
  { id: "mechanismPresence", label: "Mechanism stated", group: "message", kind: "enum", path: ["message", "mechanism", "presence"], values: ["none", "implied", "stated"] },
  { id: "proof", label: "Proof", group: "message", kind: "list", path: ["message", "belief", "proof_types"], values: ["demonstration", "test_or_comparison", "statistic", "study", "testimonial", "social_proof_number", "authority", "guarantee", "ingredient_or_spec", "origin_or_process", "none"] },
  { id: "authority", label: "Authority", group: "message", kind: "enum", path: ["message", "belief", "authority_type"], values: ["expert", "founder", "customer", "creator", "institution", "none"] },
  { id: "authorityTiming", label: "Authority timing", group: "message", kind: "enum", path: ["message", "belief", "authority_timing"], values: ["before_pitch", "at_pitch", "none"] },
  { id: "enemy", label: "Enemy", group: "message", kind: "enum", path: ["message", "positioning_enemy"], values: ["approach", "belief", "competitor", "none"] },
  { id: "urgency", label: "Urgency", group: "message", kind: "enum", path: ["message", "urgency"], values: ["none", "implied", "stated"] },
  { id: "stakes", label: "Stakes", group: "message", kind: "list", path: ["message", "stakes_levers"], values: ["bigger", "witnesses", "urgent", "permanent", "cost", "none"] },
  { id: "valence", label: "Valence", group: "message", kind: "enum", path: ["message", "valence"], values: ["positive", "negative", "mixed", "neutral"] },
  { id: "intensity", label: "Intensity", group: "message", kind: "enum", path: ["message", "intensity"], values: ["low", "medium", "high"] },
  { id: "offer", label: "Offer", group: "message", kind: "enum", path: ["message", "offer"], values: ["none", "discount", "bundle", "free_gift", "guarantee", "trial", "subscription"] },
  { id: "priceShown", label: "Price shown", group: "message", kind: "enum", path: ["message", "price_shown"], values: YES_NO },

  { id: "hookAudience", label: "Hook audience", group: "craft", kind: "enum", path: ["craft", "hook", "audience"], values: ["targeted", "broad"] },
  { id: "hookMode", label: "Hook mode", group: "craft", kind: "enum", path: ["craft", "hook", "mode"], values: ["promise", "open_loop", "both"] },
  { id: "hookDevice", label: "Hook device", group: "craft", kind: "list", path: ["craft", "hook", "devices"], values: ["juxtaposition", "loss_aversion", "opposite", "label_callout", "question", "statistic", "story_open", "demonstration", "claim", "none"] },
  { id: "hookEmotion", label: "Hook emotion", group: "craft", kind: "enum", path: ["craft", "hook", "emotion"], values: SCALE },
  { id: "hookCuriosity", label: "Hook curiosity", group: "craft", kind: "enum", path: ["craft", "hook", "curiosity"], values: SCALE },
  { id: "hookStakes", label: "Hook stakes", group: "craft", kind: "enum", path: ["craft", "hook", "stakes"], values: SCALE },
  { id: "hookAction", label: "Hook starts in action", group: "craft", kind: "enum", path: ["craft", "hook", "starts_in_action"], values: YES_NO },
  { id: "hookSilent", label: "Hook works without sound", group: "craft", kind: "enum", path: ["craft", "hook", "works_without_sound"], values: YES_NO },
  { id: "bridge", label: "Bridge", group: "craft", kind: "enum", path: ["craft", "bridge", "type"], values: ["mechanism", "escalate_problem", "escalate_desire", "reposition_problem", "new_information", "timeline", "backstory", "none"] },
  { id: "objections", label: "Objection tools", group: "craft", kind: "list", path: ["craft", "body", "objection_tools"], values: ["facts", "reversal", "because", "reassigning", "gradualization", "none"] },
  { id: "plot", label: "Story plot", group: "craft", kind: "enum", path: ["craft", "body", "story_plot"], values: ["overcoming_the_monster", "rags_to_riches", "in_media_res", "quest", "voyage_and_return", "rebirth", "confusion", "two_paths", "none"] },
  { id: "showTell", label: "Shown or told", group: "craft", kind: "enum", path: ["craft", "body", "show_vs_tell"], values: ["shown", "told", "mixed"] },
  { id: "customerLanguage", label: "Customer language", group: "craft", kind: "enum", path: ["craft", "body", "customer_language"], values: ["strong", "some", "none"] },
  { id: "pitch", label: "Pitch", group: "craft", kind: "enum", path: ["craft", "pitch", "style"], values: ["recommendation", "brand", "offer", "none"] },
  { id: "loopsClosed", label: "Loops closed", group: "craft", kind: "enum", path: ["craft", "pitch", "loops_closed"], values: ["yes", "no", "n/a"] },

  { id: "landingFit", label: "Landing page fit", group: "other", kind: "enum", path: ["landing", "fit"], values: ["yes", "partly", "no"] },
  { id: "origin", label: "Origin", group: "other", kind: "enum", values: ["ideation", "imitation", "iteration"] },
];

export const GROUP_LABEL: Record<FieldGroup, string> = { who: "Who it speaks to", how: "How it is made", message: "What it says", craft: "Craft", other: "Page and origin" };
export const BRAND_FIELDS: readonly BrandFieldId[] = ["angle", "subAngle", "profile", "desire", "mechanism", "creator"];

const BY_ID = new Map<string, FieldDef>(FIELDS.map((f) => [f.id, f]));
export function fieldDef(id: FieldId): FieldDef { return BY_ID.get(id)!; }
export function isFieldId(id: string): id is FieldId { return BY_ID.has(id); }
export function isBrandField(id: FieldId): id is BrandFieldId { return (BRAND_FIELDS as readonly string[]).includes(id); }

/** Awareness level 1–12 → stage (the skill's mapping); anything else → unclear. */
export function stageOf(level: string): string {
  const n = Number(level);
  if (!(n >= 1 && n <= 12)) return UNCLEAR;
  return n === 1 ? "unaware" : n <= 5 ? "problem" : n <= 8 ? "solution" : n <= 10 ? "product" : "most";
}

export function lengthOf(seconds: number | null | undefined): string | null {
  if (seconds == null || !(seconds > 0)) return null;
  return seconds < 15 ? "under_15" : seconds < 30 ? "15_30" : seconds < 60 ? "30_60" : seconds < 90 ? "60_90" : "over_90";
}

// ── The record ───────────────────────────────────────────────────────────────

/** Nested as in the skill's template; only fields Claude fills. Text values are verbatim or short free text. */
export interface AdRecord {
  schema_version: string;
  /** fixed and brand fields by id; brand fields hold free text. Every value passed normalizeRecord */
  values: Partial<Record<FieldId, string[]>>;
  text: {
    hookSpoken: string; hookOnScreen: string; hookVisual: string; mechanism: string; creatorNotes: string; landingNote: string;
    /** one or two sentences: what the ad is */
    summary: string;
  };
  lengthSeconds: number | null;
  creatorCount: number | null;
  bridgeSeconds: number | null;
  /** a few words from the ad per field, with the second where it happens */
  evidence: Partial<Record<FieldId, string>>;
  /** what the video looks like, to recognise the same video uploaded again */
  fingerprint?: Fingerprint;
}

export interface Fingerprint { seconds: number; /** one 64-bit brightness hash per frame, as 16 hex digits */ hashes: string[] }

const bitsOf = (hex: string): number => hex.split("").reduce((n, c) => n + [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4][parseInt(c, 16) || 0], 0);

/** The same video uploaded twice: equal length and nearly equal frames (a new encoding flips a few bits; another hook or overlay flips many). */
export function sameVideo(a: Fingerprint, b: Fingerprint): boolean {
  if (Math.abs(a.seconds - b.seconds) > 0.3 || a.hashes.length !== b.hashes.length || a.hashes.length < 3) return false;
  const diff = a.hashes.map((h, i) => (h.length === b.hashes[i].length ? bitsOf(h.split("").map((c, k) => (parseInt(c, 16) ^ parseInt(b.hashes[i][k], 16)).toString(16)).join("")) : 64));
  return Math.max(...diff) <= 12 && diff.reduce((x, y) => x + y, 0) / diff.length <= 4;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const at = (o: unknown, path: readonly string[]): unknown => path.reduce<unknown>((x, k) => obj(x)[k], o);
const str = (v: unknown, max: number): string => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max) : "");
const numOrNull = (v: unknown): number | null => { const n = typeof v === "string" && v.trim() ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null; };

/** One value against the vocabulary: the value, "new:…" on open fields, or unclear. */
function fixedValue(def: FieldDef, v: unknown): string {
  const s = str(v, 60).toLowerCase();
  if (!s) return UNCLEAR;
  if (def.values.includes(s)) return s;
  const snake = s.replace(/[\s-]+/g, "_");
  if (def.values.includes(snake)) return snake;
  if (def.open && /^new:\s*\S/.test(s)) return `new:${s.slice(4).replace(/_/g, " ").trim()}`;
  return UNCLEAR;
}

/**
 * Claude's JSON (the skill's nested template) → a clean record. Values outside the vocabulary become
 * "unclear", never a guess. Never throws.
 */
export function normalizeRecord(raw: unknown): AdRecord {
  const r = obj(raw);
  const values: AdRecord["values"] = {};
  for (const def of FIELDS) {
    if (!def.path) continue;
    const v = at(r, def.path);
    if (def.kind === "brand") {
      const s = str(v, 120);
      values[def.id] = [!s || /^(unclear|unknown|n\/a|none|x)$/i.test(s) ? (/^none$/i.test(s) ? "none" : UNCLEAR) : s];
    } else if (def.kind === "enum") {
      values[def.id] = [fixedValue(def, v)];
    } else {
      const list = (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map((x) => fixedValue(def, x));
      let out = Array.from(new Set(list)).filter((x) => x !== UNCLEAR);
      if (out.length > 1) out = out.filter((x) => x !== "none");
      values[def.id] = out.length ? out : [UNCLEAR];
    }
  }
  values.stage = [stageOf(values.level![0])];
  const lengthSeconds = numOrNull(at(r, ["ad", "length_seconds"]));
  const len = lengthOf(lengthSeconds);
  if (len) values.length = [len];
  const evidence: AdRecord["evidence"] = {};
  const ev = obj(r.evidence);
  for (const def of FIELDS) {
    if (!def.path) continue;
    const s = str(ev[def.path.join(".")] ?? ev[def.path[def.path.length - 1]], 220);
    if (s) evidence[def.id] = s;
  }
  // an empty text is often answered with the word
  const t = (path: string[], max = 400) => str(at(r, path), max).replace(/^\(?(none|unclear|n\/a|not available)\)?\.?$/i, "");
  return {
    schema_version: RECORD_SCHEMA, values,
    text: {
      hookSpoken: t(["craft", "hook", "spoken"]), hookOnScreen: t(["craft", "hook", "on_screen"]), hookVisual: t(["craft", "hook", "visual"]),
      mechanism: t(["message", "mechanism", "text"]), creatorNotes: t(["how", "creator", "notes"], 200), landingNote: t(["landing", "note"], 300), summary: t(["summary"]),
    },
    lengthSeconds, creatorCount: numOrNull(at(r, ["how", "creator", "count"])), bridgeSeconds: numOrNull(at(r, ["craft", "bridge", "seconds"])), evidence,
  };
}

// ── Labels ───────────────────────────────────────────────────────────────────

const LEVEL_LABEL: Record<string, string> = {
  "1": "Unaware", "2": "Symptom: no name for it", "3": "Symptom: recognises the problem", "4": "Cause: blames another cause", "5": "Cause: agrees with ours",
  "6": "Knows the generic fixes", "7": "Believes in a rival mechanism", "8": "Wants our mechanism", "9": "Knows other brands", "10": "Knows this brand sells it",
  "11": "Knows us, not the offer", "12": "Knows us and the offer",
};
const SPECIAL: Record<string, string> = {
  "3d_animation": "3D animation", ai_voiceover_broll: "AI voiceover with b-roll", voiceover_creator_clips: "Voiceover over creator clips", ugc_creator: "UGC creator", ai_character: "AI character",
  "n/a": "Not applicable", "18-29": "18–29", "30-44": "30–44", "45-59": "45–59", under_15: "Under 15 s", "15_30": "15–30 s", "30_60": "30–60 s", "60_90": "60–90 s", over_90: "Over 90 s",
  most: "Most aware", problem: "Problem aware", solution: "Solution aware", product: "Product aware",
};
const SCALE_LABEL: Record<string, string> = { "0": "Absent", "1": "Weak", "2": "Strong" };

/** Display text of a fixed value. */
export function valueLabel(id: FieldId, v: string): string {
  if (v === UNCLEAR) return "Unclear";
  if (v.startsWith("new:")) return `${v.slice(4)} (new)`;
  if (id === "level") return `${v} · ${LEVEL_LABEL[v] ?? ""}`;
  if (fieldDef(id).values === SCALE) return SCALE_LABEL[v] ?? v;
  if (id === "stage" && SPECIAL[v]) return SPECIAL[v];
  if (id !== "stage" && SPECIAL[v] && !["most", "problem", "solution", "product"].includes(v)) return SPECIAL[v];
  const s = v.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── Short codes for ad names ─────────────────────────────────────────────────

export const STRUCTURE_CODE: Record<(typeof STRUCTURES)[number], string> = {
  three_reasons_why: "REASONS", head_to_head_test: "HEADTOHEAD", comparison: "COMPARISON", side_effects: "SIDEEFFECTS", top_benefits: "BENEFITS", timeline: "TIMELINE",
  ranking: "RANKING", warning_signs: "WARNING", transformation: "TRANSFORM", animated_story: "ANIMSTORY", movie_skit: "SKIT", one_against_many: "ONEVSMANY", song_ad: "SONG",
  reverse_psychology: "REVERSE", offer_ad: "OFFER", expert_endorsement: "ENDORSEMENT", founder_story: "FOUNDERSTORY", testimonial: "TESTIMONIAL", demonstration: "DEMO",
};
export const FORMAT_CODE: Record<(typeof FORMATS)[number], string> = {
  creator_to_camera: "CREATOR", expert_on_camera: "EXPERT", ai_voiceover_broll: "AIVOBROLL", voiceover_creator_clips: "VOCLIPS", "3d_animation": "ANIM3D",
  see_through_body_animation: "SEETHROUGH", acted_scene: "ACTED", static_image: "STATIC", text_on_screen: "TEXT", street_interview: "STREET", podcast: "PODCAST",
};
