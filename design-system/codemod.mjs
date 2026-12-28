#!/usr/bin/env node
// Inana rebrand codemod: rewrites hard-coded Tailwind palette classes and the old
// chrome hex values in client/src to the design-system tokens (see DESIGN.md).
// Safe to run again after merging a branch that still carries the old colours.
//   node design-system/codemod.mjs          rewrite files
//   node design-system/codemod.mjs --dry    only report
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = "client/src";
const DRY = process.argv.includes("--dry");
// Mock-up pages that are not routed, the generated ui kit, and third-party wrappers.
const SKIP = [/pages\/(NeonForge|CleanCanvas|StudioControlRoom|Home)\.tsx$/, /components\/ui\//, /components\/Map\.tsx$/];

const FAMILY = {
  cyan: "primary", sky: "primary", blue: "primary", teal: "primary",
  emerald: "ok", green: "ok", lime: "ok",
  amber: "warning", yellow: "warning", orange: "warning",
  rose: "destructive", red: "destructive",
  violet: "neutral", purple: "neutral", indigo: "neutral", pink: "neutral", fuchsia: "neutral",
  zinc: "gray", slate: "gray", gray: "gray", neutral: "gray", stone: "gray",
};
const HUES = Object.keys(FAMILY).join("|");
const PREFIX = "border-[lrtbxyse]|ring-offset|bg|text|border|ring|from|to|via|shadow|fill|stroke|outline|decoration|accent|caret|divide|placeholder";
const HUE_RE = new RegExp(`(?<![\\w-])(${PREFIX})-(${HUES})-(\\d{2,3})(\\/(?:\\d+|\\[[\\d.]+\\]))?(?![\\w-])`, "g");
const WHITE_RE = new RegExp(`(?<![\\w-])(${PREFIX})-white(\\/(?:\\d+|\\[[\\d.]+\\]))?(?![\\w/-])`, "g");

function mapHue(p, hue, shade, op = "") {
  const fam = FAMILY[hue]; const n = +shade;
  if (fam === "neutral") {
    if (p === "text" || p === "placeholder" || p === "decoration" || p === "fill" || p === "stroke" || p === "caret" || p === "accent") return `${p}-muted-foreground`;
    if (p === "bg") return op ? "bg-muted" : "bg-secondary";
    if (p === "from" || p === "to" || p === "via") return `${p}-muted`;
    if (p === "shadow") return "shadow-black/20";
    return `${p}-border`;
  }
  if (fam === "gray") {
    if (p === "text" || p === "placeholder") return n <= 300 ? `${p}-foreground` : n <= 500 ? `${p}-muted-foreground` : `${p}-muted-foreground/60`;
    if (p === "bg") return n >= 700 ? "bg-card" : n <= 200 ? "bg-foreground" : "bg-muted";
    if (p === "from" || p === "to" || p === "via") return `${p}-muted`;
    if (p === "shadow" || p === "fill" || p === "stroke") return `${p}-muted-foreground`;
    return `${p}-border`;
  }
  return `${p}-${fam}${op}`;
}

// Chrome hex values the old theme hard-coded. Creative/template colours are not listed and stay.
const HEX = {
  "0d0f12": "background", "0a0c0f": "background", "0a0b0e": "background", "0f1115": "background", "0b0d10": "background",
  "13161f": "card", "13161b": "card", "13151a": "card", "1a1d28": "card", "161922": "card",
  "00d4ff": "primary", "0099cc": "primary", "22d3ee": "primary", "06b6d4": "primary",
  "10b981": "ok", "34d399": "ok", "059669": "ok", "f59e0b": "warning", "fbbf24": "warning", "f43f5e": "destructive", "fb7185": "destructive",
  "1a1d23": "card", "131620": "card", "06222b": "primary-foreground", "0a0c10": "background",
  "a855f7": "muted-foreground", "7c3aed": "muted-foreground", "ef4444": "destructive", "f87171": "destructive", "fb923c": "warning", "e2e8f0": "foreground",
};
const HEXES = Object.keys(HEX).join("|");
const HEX_CLASS_RE = new RegExp(`(?<![\\w-])(${PREFIX})-\\[#(${HEXES})\\](\\/(?:\\d+|\\[[\\d.]+\\]))?`, "gi");
const HEX_QUOTED_RE = new RegExp(`(["'])#(${HEXES})\\1`, "gi");
// Any other use inside a string (gradients, shadows), with an optional 2-digit alpha.
const HEX_ANY_RE = new RegExp(`#(${HEXES})([0-9a-f]{2})?(?![0-9a-f])`, "gi");
const RGBA = [[/rgba\(\s*0\s*,\s*212\s*,\s*255\s*,/g, "rgba(200,242,90,"], [/rgba\(\s*244\s*,\s*63\s*,\s*94\s*,/g, "rgba(255,138,122,"],
  [/rgba\(\s*245\s*,\s*158\s*,\s*11\s*,/g, "rgba(242,193,78,"], [/rgba\(\s*16\s*,\s*185\s*,\s*129\s*,/g, "rgba(226,247,207,"]];

// Text on a solid coloured fill must use that fill's foreground, not white or black.
const SOLID = { primary: "text-primary-foreground", ok: "text-background", warning: "text-background", destructive: "text-destructive-foreground" };
const SOLID_RE = new RegExp(`(?<![\\w:-])bg-(${HUES})-(?:[3-6]00)(?:\\/(?:[89]\\d|100))?(?![\\w/-])`);
const LITERAL_RE = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

function transform(src) {
  let out = src.replace(LITERAL_RE, (lit) => {
    const m = lit.match(SOLID_RE); if (!m) return lit;
    const fg = SOLID[FAMILY[m[1]]]; if (!fg) return lit;
    return lit.replace(/(?<![\w:-])text-(?:white|black)(?![\w/-])/g, fg);
  });
  out = out.replace(HUE_RE, (_, p, hue, shade, op) => mapHue(p, hue, shade, op));
  out = out.replace(WHITE_RE, (_, p, op = "") => `${p}-foreground${op}`);
  out = out.replace(HEX_CLASS_RE, (_, p, hex, op = "") => `${p}-${HEX[hex.toLowerCase()]}${op}`);
  out = out.replace(HEX_QUOTED_RE, (_, q, hex) => `${q}var(--${HEX[hex.toLowerCase()]})${q}`);
  out = out.replace(LITERAL_RE, (lit) => lit.replace(HEX_ANY_RE, (_, hex, alpha) => {
    const v = `var(--${HEX[hex.toLowerCase()]})`;
    return alpha ? `color-mix(in srgb, ${v} ${Math.round((parseInt(alpha, 16) / 255) * 100)}%, transparent)` : v;
  }));
  for (const [re, to] of RGBA) out = out.replace(re, to);
  // `${color}20` only works for hex colours; colour variables need color-mix.
  out = out.replace(/\$\{([^}]*(?:[cC]olor|ACCENT|accent)[^}]*)\}([0-9a-fA-F]{2})(?![\w])/g,
    (_, expr, alpha) => `color-mix(in srgb, \${${expr}} ${Math.round((parseInt(alpha, 16) / 255) * 100)}%, transparent)`);
  return out;
}

const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && files.push(p); } })(ROOT);
let changed = 0;
for (const f of files) {
  if (SKIP.some((re) => re.test(f))) continue;
  const src = readFileSync(f, "utf8"); const out = transform(src);
  if (out !== src) { changed++; if (!DRY) writeFileSync(f, out); console.log((DRY ? "would change " : "changed ") + relative(ROOT, f)); }
}
console.log(`${changed} file(s) ${DRY ? "would change" : "changed"}`);
