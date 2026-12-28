#!/usr/bin/env node
// Second pass of the Inana rebrand: type, buttons and shape.
// codemod.mjs converts colours; this converts everything else the old look
// hard-coded into class strings. Safe to run again. `--dry` only reports.
//
//   Body text    font-mono (not an uppercase label, not tabular figures) -> Inter,
//                and 2px larger so the line stays about as wide as it was.
//   Labels       uppercase mono stays (eyebrows, column heads, tags); 9px -> 10px.
//   Headings     large semibold/bold text -> Inter Tight 500, tight tracking.
//                Inline JetBrains Mono on headings is removed. Nothing is 700.
//   Buttons      Inter, sentence case, weight 500, pill. Tinted primary
//                call-to-actions become the solid primary fill.
//   Controls     input, select, textarea -> 12px radius.
//   Glows        neon `0 0 Npx` box shadows -> none.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../client/src", import.meta.url).pathname.replace(/%20/g, " ");
const DRY = process.argv.includes("--dry");
const SKIP = /pages\/(NeonForge|CleanCanvas|StudioControlRoom|Home)\.tsx$|components\/ui\/|components\/Map\.tsx$/;

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".tsx") && !SKIP.test(p)) files.push(p);
  }
})(ROOT);

const TOKEN = /[^\s"'`{}$]+/g;
const has = (text, re) => text.split(/[\s"'`{}$]+/).some((t) => re.test(t));
/** Rewrite class tokens in a stretch of source. fn returns the new token, "" to drop it, or undefined to keep. */
const mapTokens = (text, fn) =>
  text
    .replace(TOKEN, (t) => {
      const r = fn(t);
      return r === undefined ? t : r === "" ? "\u0000" : r;
    })
    .replace(/ ?\u0000/g, "");

const TRACKING = /^tracking-(wide|wider|widest|\[.+\])$/;
const RADIUS = /^rounded(-sm|-md|-lg|-xl)?$/;

/** End index (exclusive) of the JSX opening tag that starts at `start`. */
function tagEnd(src, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      else if (quote === "`" && c === "$" && src[i + 1] === "{") {
        // template expression: skip to its closing brace
        let d = 1;
        i += 2;
        while (i < src.length && d > 0) {
          if (src[i] === "{") d++;
          else if (src[i] === "}") d--;
          i++;
        }
        i--;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && src[i - 1] !== "=") return i + 1;
  }
  return -1;
}

function eachTag(src, names, fn) {
  const re = new RegExp(`<(${names})(?=[\\s>])`, "g");
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    const end = tagEnd(src, m.index);
    if (end < 0) continue;
    out += src.slice(last, m.index) + fn(src.slice(m.index, end), m[1]);
    last = end;
    re.lastIndex = end;
  }
  return out + src.slice(last);
}

function button(tag) {
  // Rows, menu items, cards and thumbnails are buttons in markup only.
  const isRow =
    has(tag, /^(text-left|justify-between|flex-col|overflow-hidden|absolute)$/) ||
    has(tag, /^aspect-/) ||
    has(tag, /^p-[3-9]$/) ||
    (has(tag, /^w-full$/) && !has(tag, /^justify-center$/));
  const isCta =
    !isRow &&
    has(tag, /^p[xy]-/) &&
    has(tag, /^bg-primary\/\d+$/) &&
    has(tag, /^text-primary$/) &&
    has(tag, /^hover:bg-primary\/\d+$/);
  return mapTokens(tag, (t) => {
    if (t === "font-mono" || t === "uppercase" || TRACKING.test(t)) return "";
    if (t === "font-bold" || t === "font-semibold") return "font-medium";
    if (t === "text-[9px]" || t === "text-[10px]" || t === "text-[11px]") return "text-xs";
    if (!isRow && RADIUS.test(t)) return "rounded-full";
    if (isCta) {
      if (/^bg-primary\/\d+$/.test(t)) return "bg-primary";
      if (t === "text-primary") return "text-primary-foreground";
      if (/^border-primary\/\d+$/.test(t)) return "border-primary";
      if (/^hover:bg-primary\/\d+$/.test(t)) return "hover:bg-primary/90";
    }
  });
}

function control(tag) {
  return mapTokens(tag, (t) => {
    if (t === "rounded" || t === "rounded-sm" || t === "rounded-md") return "rounded-lg";
    if (t === "font-mono") return "";
    if (t === "text-[10px]" || t === "text-[11px]") return "text-xs";
  });
}

function heading(tag) {
  // A small uppercase heading is a label: it stays mono. A real heading is sentence case.
  const upper = has(tag, /^uppercase$/);
  const small = has(tag, /^text-(xs|sm|\[\d+px\])$/);
  const isLabel = upper && small;
  let out = mapTokens(tag, (t) => {
    if (t === "font-bold" || t === "font-semibold") return "font-medium";
    if (isLabel) return undefined;
    if (t === "font-mono" || t === "uppercase" || TRACKING.test(t)) return "";
  });
  if (isLabel && !has(out, /^font-mono$/)) out = mapTokens(out, (t) => (t === "uppercase" ? "font-mono uppercase" : undefined));
  return out;
}

/** Any other class string: one string or template literal at a time. */
function literal(lit) {
  const mono = has(lit, /^font-mono$/);
  const label = has(lit, /^uppercase$/);
  const figures = has(lit, /^tabular-nums$/);
  const big = has(lit, /^text-(lg|xl|2xl|3xl|4xl|5xl)$/) && has(lit, /^font-(semibold|bold)$/);
  const toBody = mono && !label && !figures;
  let out = mapTokens(lit, (t) => {
    if (toBody) {
      if (t === "font-mono" || TRACKING.test(t)) return "";
      if (t === "text-[9px]") return "text-[11px]";
      if (t === "text-[10px]") return "text-xs";
      if (t === "text-[11px]") return "text-[13px]";
      if (t === "text-xs") return "text-[13px]";
    } else if (t === "text-[9px]") return "text-[10px]";
    if (big && (t === "font-semibold" || t === "font-bold")) return "font-display font-medium tracking-tight";
    if (t === "font-bold") return "font-semibold";
  });
  if (big && has(lit, /^font-display$/)) out = out.replace("font-display font-medium tracking-tight", "font-medium");
  return out;
}

/** End index (exclusive) of the template literal opening at `i`, nested templates included; -1 if it never closes. */
function templateEnd(src, i) {
  for (let j = i + 1; j < src.length && j - i < 6000; j++) {
    const c = src[j];
    if (c === "\\") j++;
    else if (c === "`") return j + 1;
    else if (c === "$" && src[j + 1] === "{") {
      let depth = 1;
      j += 2;
      while (j < src.length && depth > 0) {
        if (src[j] === "`") {
          const e = templateEnd(src, j);
          if (e < 0) return -1;
          j = e;
          continue;
        }
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        j++;
      }
      j--;
    }
  }
  return -1;
}

/** Run fn over every double-quoted string and every outermost template literal. */
function eachLiteral(src, fn) {
  let out = "";
  let last = 0;
  for (let i = 0; i < src.length; i++) {
    let end = -1;
    if (src[i] === '"') {
      const m = /^"(?:[^"\\\n])*"/.exec(src.slice(i, i + 4000));
      if (m) end = i + m[0].length;
    } else if (src[i] === "`") end = templateEnd(src, i);
    if (end < 0) continue;
    out += src.slice(last, i) + fn(src.slice(i, end));
    last = end;
    i = end - 1;
  }
  return out + src.slice(last);
}

let changed = 0;
for (const file of files) {
  const before = readFileSync(file, "utf8");
  let src = before;
  src = src.replace(/\s*style=\{\{\s*fontFamily:\s*"'JetBrains Mono', monospace"\s*\}\}/g, "");
  src = src.replace(/fontFamily: "ui-monospace, monospace"/g, 'fontFamily: "var(--font-mono)"');
  src = src.replace(/(["`])0 0 \d+px [^"`\n]*\1/g, '"none"');
  src = eachTag(src, "button", button);
  src = eachTag(src, "input|select|textarea", control);
  src = eachTag(src, "h[1-4]", heading);
  src = eachLiteral(src, (lit) => (/(font-mono|font-bold|font-semibold|text-\[9px\])/.test(lit) ? literal(lit) : lit));
  if (src !== before) {
    changed++;
    if (!DRY) writeFileSync(file, src);
    console.log((DRY ? "would change " : "changed ") + relative(ROOT, file));
  }
}
console.log(`${changed} of ${files.length} files ${DRY ? "would change" : "changed"}`);
