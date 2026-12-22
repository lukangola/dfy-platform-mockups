// server/lib/performance/adMedia.ts
/**
 * What an ad is made of, read from Meta with the read-only token: copy, the original video (sound and
 * frames), the still image, and the text of the landing page.
 *
 * Video files: Meta refuses a Facebook video by its id (#10) and the post by its id (#100), and GoE's
 * videos are not in the ad account's library. But each ad's creative carries an Instagram media id
 * (`effective_instagram_media_id`), and `media_url` on that id returns the original mp4 with ads_read
 * (checked 19 Dec 2026: 185 of 186 GoE videos). Links expire, so they are read fresh and never stored.
 * Videos are written to a temp folder that is always deleted.
 *
 * Every call to the ad account goes through the same budget guard as the ad sync (metaAds.ts).
 */
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { Fingerprint } from "../../../shared/performance/adRecord.js";
import { transcribeAudio } from "../fal.js";
import { GRAPH, graphGet } from "./meta.js";
import { guardBudget, pageAll } from "./metaAds.js";

// ── ffmpeg ───────────────────────────────────────────────────────────────────

let ffmpegReady: Promise<string> | null = null;
/** FFMPEG_PATH, else the binary that ships with the npm package (its install script, which sets the execute bit, does not run under pnpm). */
function ffmpegPath(): Promise<string> {
  ffmpegReady ??= (async () => {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    const bin = (createRequire(import.meta.url)("@ffmpeg-installer/ffmpeg") as { path: string }).path;
    await chmod(bin, 0o755).catch(() => undefined);
    return bin;
  })();
  return ffmpegReady;
}

async function ffmpeg(args: string[], timeoutMs = 90_000): Promise<string> {
  const bin = await ffmpegPath();
  return new Promise((resolve, reject) => {
    const p = spawn(bin, ["-hide_banner", "-nostdin", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    const timer = setTimeout(() => { p.kill("SIGKILL"); reject(new Error("ffmpeg timed out")); }, timeoutMs);
    p.stderr.on("data", (d: Buffer) => { err = (err + d.toString()).slice(-8000); });
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    // `-i` without an output exits 1 but prints the stream info: the caller reads it
    p.on("close", (code) => { clearTimeout(timer); code === 0 || !args.includes("-y") ? resolve(err) : reject(new Error(`ffmpeg failed: ${err.trim().split("\n").pop() ?? code}`)); });
  });
}

/** "Duration: 00:00:54.12" in ffmpeg's output → 54.12 */
export function durationOf(info: string): number | null {
  const m = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

export const MAX_FRAMES = 24;
/** Seconds to look at: the hook every second (0–3), then every 2 s, or wider for long videos, at most MAX_FRAMES. */
export function frameTimes(duration: number, max = MAX_FRAMES): number[] {
  const end = Math.max(0, duration - 0.2);
  const out = [0, 1, 2, 3].filter((t) => t <= end || t === 0);
  if (end <= 4) return out;
  const left = max - out.length;
  const step = Math.max(2, (end - 4) / Math.max(1, left - 1));
  for (let i = 0; i < left; i++) { const t = 4 + i * step; if (t > end + 1e-6) break; out.push(Math.round(t * 10) / 10); }
  return out;
}

// ── Ads: copy and the id that opens the video ────────────────────────────────

const ADS_PER_CALL = 50;
interface AdCreativeRow { id: string; creative?: { body?: string; title?: string; effective_instagram_media_id?: string; asset_feed_spec?: { bodies?: Array<{ text?: string }>; titles?: Array<{ text?: string }> } } }
export interface AdText { copy: string | null; headline: string | null; igMediaId: string | null }

/** Copy, headline and Instagram media id of the given ads of one account. */
export async function readAds(accountId: string, token: string, adIds: string[]): Promise<Map<string, AdText>> {
  const out = new Map<string, AdText>();
  for (let i = 0; i < adIds.length; i += ADS_PER_CALL) {
    const p = new URLSearchParams({
      filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: adIds.slice(i, i + ADS_PER_CALL) }]),
      fields: "id,creative{body,title,effective_instagram_media_id,asset_feed_spec{bodies{text},titles{text}}}", limit: String(ADS_PER_CALL),
    });
    for (const ad of await pageAll<AdCreativeRow>(`${GRAPH}/${accountId}/ads?${p.toString()}`, token, accountId)) {
      const c = ad.creative ?? {};
      const first = (a?: Array<{ text?: string }>) => a?.find((x) => x.text?.trim())?.text ?? "";
      out.set(ad.id, {
        copy: (c.body || first(c.asset_feed_spec?.bodies)).trim().slice(0, 4000) || null,
        headline: (c.title || first(c.asset_feed_spec?.titles)).trim().slice(0, 200) || null,
        igMediaId: c.effective_instagram_media_id ?? null,
      });
    }
  }
  return out;
}

// ── Images ───────────────────────────────────────────────────────────────────

/** Claude's image source: inline, because Anthropic may not fetch Meta's CDN links (robots.txt). */
async function toDataUrl(input: Buffer, maxEdge: number): Promise<string> {
  const jpg = await sharp(input).resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

async function download(url: string, maxBytes: number, timeoutMs: number): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  const size = Number(r.headers.get("content-length") ?? 0);
  if (size > maxBytes) throw new Error(`file too large (${Math.round(size / 1e6)} MB)`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`file too large (${Math.round(buf.length / 1e6)} MB)`);
  return buf;
}

/** The full-size still of a static ad (by image hash), ready for Claude; the stored thumbnail as a fallback. */
export async function readImage(accountId: string, token: string, hash: string, fallbackUrl: string | null): Promise<string | null> {
  const p = new URLSearchParams({ fields: "hash,url", hashes: JSON.stringify([hash]) });
  const hit = (await pageAll<{ hash: string; url?: string }>(`${GRAPH}/${accountId}/adimages?${p.toString()}`, token, accountId)).find((x) => x.url);
  for (const url of [hit?.url, fallbackUrl]) {
    if (!url) continue;
    try { return await toDataUrl(await download(url, 30e6, 30_000), 1280); } catch { /* try the next one */ }
  }
  return null;
}

/** One full-size frame Meta renders for a video ad: used when its file is not reachable. */
export async function readPreviewFrame(accountId: string, token: string, adId: string): Promise<string | null> {
  guardBudget(accountId);
  const r: { creative?: { thumbnail_url?: string } } = await graphGet(`${GRAPH}/${adId}?fields=creative.thumbnail_width(1080).thumbnail_height(1920){thumbnail_url}`, token, { retryThrottle: false });
  if (!r.creative?.thumbnail_url) return null;
  try { return await toDataUrl(await download(r.creative.thumbnail_url, 30e6, 30_000), 1280); } catch { return null; }
}

// ── Video ────────────────────────────────────────────────────────────────────

export interface VideoContent {
  seconds: number;
  /** "[0:03] text" per spoken segment; empty = nobody speaks */
  transcript: string;
  frames: Array<{ at: number; url: string }>;
  fingerprint: Fingerprint;
}

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Whisper's segments → timed lines; falls back to the plain text. */
export function transcriptLines(text: string, chunks: unknown): string {
  const lines = (Array.isArray(chunks) ? chunks : []).flatMap((c) => {
    const o = (c ?? {}) as { text?: unknown; timestamp?: unknown };
    const t = typeof o.text === "string" ? o.text.trim() : "";
    const from = Array.isArray(o.timestamp) && typeof o.timestamp[0] === "number" ? o.timestamp[0] : null;
    return t ? [from == null ? t : `[${clock(from)}] ${t}`] : [];
  });
  return (lines.length ? lines.join("\n") : text.trim()).slice(0, 12_000);
}

/** 8 × 8 brightness pattern of an image: similar pictures differ in few bits. */
async function brightnessHash(jpg: Buffer): Promise<string> {
  const px = await sharp(jpg).resize(8, 8, { fit: "fill" }).greyscale().raw().toBuffer();
  const mean = px.reduce((a, b) => a + b, 0) / px.length;
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += ((px[i] > mean ? 8 : 0) | (px[i + 1] > mean ? 4 : 0) | (px[i + 2] > mean ? 2 : 0) | (px[i + 3] > mean ? 1 : 0)).toString(16);
  return hex;
}

/** frames are sent small: 24 of them have to fit one request, and on-screen text stays readable at this width */
const FRAME_WIDTH = 432;

/** The ad's original video: speech with timings, and frames. null = Meta returned no file. */
export async function readVideo(accountId: string, token: string, igMediaId: string): Promise<VideoContent | null> {
  guardBudget(accountId);
  const media: { media_url?: string } = await graphGet(`${GRAPH}/${igMediaId}?fields=media_type,media_url`, token, { retryThrottle: false });
  if (!media.media_url) return null;
  const dir = await mkdtemp(path.join(tmpdir(), "inana-ad-"));
  try {
    const file = path.join(dir, "ad.mp4");
    await writeFile(file, await download(media.media_url, 300e6, 120_000));
    const info = await ffmpeg(["-i", file]);
    const seconds = durationOf(info);
    if (!seconds) throw new Error("the file is not a readable video");

    const frames: VideoContent["frames"] = [], hashes: string[] = [];
    const times = frameTimes(seconds);
    // one fast seek per frame, four at a time
    for (let i = 0; i < times.length; i += 4) {
      await Promise.all(times.slice(i, i + 4).map((t) => ffmpeg(["-y", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `scale=${FRAME_WIDTH}:-2`, "-q:v", "4", path.join(dir, `f${String(t).padStart(6, "0")}.jpg`)], 30_000).catch(() => "")));
    }
    const made = new Set((await readdir(dir)).filter((f) => f.startsWith("f")));
    for (const t of times) {
      const name = `f${String(t).padStart(6, "0")}.jpg`;
      if (!made.has(name)) continue;
      const jpg = await readFile(path.join(dir, name));
      frames.push({ at: t, url: `data:image/jpeg;base64,${jpg.toString("base64")}` });
      hashes.push(await brightnessHash(jpg));
    }

    let transcript = "";
    if (/Stream #.*Audio:/.test(info)) {
      const mp3 = path.join(dir, "ad.mp3");
      await ffmpeg(["-y", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", mp3]);
      const r = await transcribeAudio({ buffer: await readFile(mp3), mimeType: "audio/mpeg", filename: "ad.mp3" });
      transcript = transcriptLines(r.text, r.chunks);
    }
    return { seconds: Math.round(seconds * 10) / 10, transcript, frames, fingerprint: { seconds: Math.round(seconds * 10) / 10, hashes } };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ── Landing page ─────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…" };

/** Readable text of an HTML page: no scripts, styles, navigation or footer; headings marked with "#". */
export function htmlToText(html: string, max = 6000): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|nav|header|footer|form)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<h([1-3])\b[^>]*>/gi, "\n# ").replace(/<\/(h[1-6]|p|li|div|section|tr)\s*>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : " "; })
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? " ")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l, i, a) => l && l !== "#" && l !== a[i - 1]).join("\n").slice(0, max);
}

/** Public https pages only: an ad link never points at an address inside our network. */
export function isPublicPage(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === "https:" && !u.port && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname) && !/(^|\.)(localhost|local|internal|test)$/i.test(u.hostname);
}

/** Text of a landing page; null when it cannot be read. Redirects are followed by hand so each target is checked. */
export async function pageText(link: string): Promise<string | null> {
  let url = /^https?:\/\//i.test(link) ? link.replace(/^http:/i, "https:") : `https://${link}`;
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (!isPublicPage(url)) return null;
      const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; landing-page-reader)", accept: "text/html" } });
      const next = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (next) { url = new URL(next, url).toString(); continue; }
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("html")) return null;
      return htmlToText((await r.text()).slice(0, 3_000_000)) || null;
    }
  } catch { /* unreachable: the record says so */ }
  return null;
}
