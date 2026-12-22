# Ad record, phase 1: Implementation Plan

> **For agentic workers:** implement task by task. Steps use checkbox (`- [ ]`) syntax. Commit only when Marcus asks. Dev database only.

**Goal:** every ad with 1,000+ lifetime spend gets one ad record, made by Claude from the video, frames, copy and landing page, mapped to lists a person confirms, and checked in a review queue.

**Spec:** [2026-12-19-ad-record-teardown-iterations-design.md](../specs/2026-12-19-ad-record-teardown-iterations-design.md), sections 1, 2 and phase 1 of section 9.

**Architecture:** the vocabulary and all rules are pure modules in `shared/performance` (used by server and browser). The server reads media (`adMedia.ts`), asks Claude for a record (`adRecorder.ts`) and runs the jobs (`creativeEnrich.ts`). The page reads records and lists with the existing creatives report.

**Tech stack:** TypeScript, Drizzle/Postgres, Express, React, vitest, `@anthropic-ai/sdk` (`claude-opus-5-5`), fal Whisper, ffmpeg.

## Decisions made while planning

- **Free text first, codes second.** The expensive pass watches the ad once and writes angle, profile, desire and mechanism in words. A cheap text-only pass maps the words to the brand's lists, so editing a list never means watching the ads again.
- **Desire and mechanism are brand lists too.** Marcus wants tables by them, and free text would give one row per ad.
- **Frames are not stored.** Evidence names the second in the video instead.
- **The stored tag model changes shape.** The old proposal (never confirmed) is ignored, not migrated. Nothing from step 2 is in production.
- **Failed ads are tried twice** by the automatic run, then wait for a person, so an ad that always fails cannot cost money every hour.

## Files

| File | Responsibility |
| --- | --- |
| `shared/performance/adRecord.ts` (new) | Vocabulary, field registry, `normalizeRecord`, `recordValues`, labels, name codes |
| `shared/performance/creativeTags.ts` (rewrite) | Brand lists, names, value priority, tables, matrix, review queue |
| `shared/performance/creatives.ts` | Remove the format guess from names |
| `server/lib/performance/adMedia.ts` (new) | Copy, video file via Instagram media ID, audio, frames, statics, landing page text |
| `server/lib/performance/adRecorder.ts` (new) | Prompts and Claude calls: record, propose, map |
| `server/lib/performance/creativeEnrich.ts` (rewrite) | Codes, list storage, jobs, manual values, progress |
| `server/lib/performance/creatives.ts` | Fix: first spend of ads outside the range |
| `server/lib/anthropic.ts` | Opus 5.5 price and `effort`; cache reads priced correctly |
| `server/routes/performance.ts`, `client/src/lib/api.ts` | `record` / `propose` / `map` actions with `limit`; values and checked flag |
| `server/db/schema.ts`, `drizzle/0048_ad_record.sql` | Record columns, old `ai` columns dropped |
| `client/src/components/creatives/ListsEditor.tsx`, `ReviewPanel.tsx`, `TaggingPanel.tsx` (new) | Split out of `CreativeTagsView.tsx` |
| `client/src/components/CreativeTagsView.tsx`, `CreativesView.tsx` | New fields in the tables |

## Interfaces

```ts
// adRecord.ts
type FieldId = "angle" | "subAngle" | "profile" | "desire" | "mechanism" | "creator" | "level" | "stage" | "structure" | "format" | …;
interface FieldDef { id: FieldId; label: string; group: "who" | "how" | "message" | "craft" | "other"; kind: "brand" | "enum" | "list"; path?: string[]; values: string[]; open?: boolean }
const FIELDS: FieldDef[];
function normalizeRecord(raw: unknown): AdRecord;            // never throws; bad values → "unclear"
function recordValues(r: AdRecord, id: FieldId): string[];   // [] = not part of the record

// creativeTags.ts
interface ResolvedTags { values: Partial<Record<FieldId, string[]>>; source: Partial<Record<FieldId, "manual" | "name" | "rule" | "ai">>; parent: string | null; checked: boolean; basis: Basis | null }
function resolveTags(ads, stored, tax): ResolvedTags;        // manual > name > rule (creator, origin) > ai
function mixTable(list, field, { includeUnchecked }): MixRow[];
function matrix(list, rowField, colField, tax): Matrix;

// adMedia.ts
function readAds(config, adIds): Promise<Map<string, { copy: string | null; igId: string | null }>>;
function readVideo(token, igId): Promise<{ transcript; lines; seconds; frames: Array<{ at: number; url: string }> } | null>;
function pageText(url): Promise<string | null>;

// creativeEnrich.ts
type EnrichAction = "record" | "propose" | "map";
function startEnrich(config, action, opts?: { limit?: number; auto?: boolean }): boolean;
```

## Tasks

### Task 0: fix the first-spend bug
- [ ] Measure "launched in range" for GoE, last 30 stored days.
- [ ] Remove the `HAVING` in `creativesReport`, so ads without spend in the range still carry first day and lifetime spend. Measure again and report the difference.

### Task 1: vocabulary and record
- [ ] Test: valid record kept; unknown value → `unclear` and listed; `new:` kept only on open fields; stage derived from level; lists deduplicated and `none` dropped beside other values; length bucket; never throws on junk.
- [ ] Implement `adRecord.ts`. Every value from the skill's `tag-schema.md` is present (test counts them).

### Task 2: lists, names, priority, tables
- [ ] Test: name round trip and the example from the spec; priority manual > name > rule > ai; a code missing from the list does not count; ad in several rows for list fields; unchecked share; matrix cells; review queue order and checked share; an old-shape list is ignored.
- [ ] Rewrite `creativeTags.ts`; remove `formatFromNames` and its uses.

### Task 3: database
- [ ] Add `record`, `record_at`, `record_basis`, `record_cost`, `record_tries`, `mapped`, `mapped_at`, `transcript_lines`, `checked_at`, `checked_by`; drop `ai`, `ai_at` after confirming they are empty. Apply to dev.

### Task 4: media
- [ ] Frame times: 0–3 s every second, then every 2 s or wider, at most 24 (pure function, tested).
- [ ] Copy and Instagram ID for up to 50 ads per call; file read fresh; audio and frames with ffmpeg in a temp folder that is always deleted.
- [ ] Landing page as plain text, https only, at most 6,000 characters, read once per page and run.

### Task 5: Claude passes
- [ ] Record prompt from the skill's schema and toolkit; one ad per call; 4 at a time.
- [ ] Propose from all records (text only); map in batches of 15 (text only).
- [ ] Jobs, progress, cost per ad, two-try limit, automatic run after the sync once a list is confirmed.

### Task 6: page
- [ ] Tagging panel: try 5 ads, show cost, then record the rest. Lists editor. Review with the full record and evidence. Tables by any field, matrix, launch mix.

### Task 7: run and check
- [ ] 5 GoE ads; compare the records with the videos; report the cost.
- [ ] Type check, tests, browser check with the console open, table totals equal the overview's spend.
