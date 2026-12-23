# Creatives page: overview first

Date: 2026-12-23. Approved by Marcus in chat on 2026-12-23 ("Build it"), after two mockups.
Builds on [the creative reporting spec](2026-12-10-creative-reporting-dashboard-design.md) and [the ad record spec](2026-12-19-ad-record-teardown-iterations-design.md).

## Problem

The page is 12 sections of tables in one scroll. To learn how the account is doing you have to know where to look and read 120 ads. The page should answer three questions in a few seconds: what performs best right now, what are the opportunities, what should be cut.

## Page structure

Three tabs under the filters. The filters apply to every tab.

| Tab | Sections |
| --- | --- |
| Overview (default) | Right now, Top ads, Recent tests, Suggested iterations, Angles |
| Explore | Account numbers, All creatives, Test ladder, Landing pages, Breakdown, Matrix, Awareness, Opportunities, Launch mix |
| Records | Analysis, Review, Names |

Explore and Records hold today's sections unchanged, except where a rule below changes.

## Overview sections

**Right now.** Three sentences written by fixed rules, no AI: what works (breakthroughs and their share of spend, the biggest one), the first opportunity (the first suggested iteration), what to cut (active losers and their spend in the last 7 days). Below: four numbers (spend, Meta ROAS, CPA, active creatives) and one bar that splits spend by label.

**Top ads.** Four lists by label, biggest spend first, the same columns in each: spend, share of its campaign, 7-day frequency, ROAS, ROAS against its campaign. Each shows five ads and opens to all.
- Breakthroughs.
- Spend winners: 15%+ of the campaign that is no breakthrough (frequency above the limit, or not known).
- KPI winners.
- Losers, active ones marked. This list is the cut list.

**Recent tests.** Creatives whose first spend falls in the last 7, 14 or 30 days. One line sums the period (launched, beat their campaign, not picked up, stopped). Tests are grouped by launch batch (the ad set), newest batch first, the best status first inside a batch. Below: hit rate per launch week (launched, passed the second ladder level, beat their campaign).

**Suggested iterations.** What to brief next, each from one ad, from rules that already exist:
- from proven ads: the gaps of "Close the gaps" (one field changed to a value that never ran with it), breakthroughs first;
- from spend winners above the frequency limit: new hooks, to reach new people;
- from losers: nothing, until a teardown names the issue.
**Write brief** (added 23 Dec 2026, on Marcus's "Build Write brief"): a button on each suggestion. Claude writes the brief from the ad's record, transcript and numbers, following the `ad-iterations` skill: for a gap, four hook options and the full script with visuals; for a spend winner, seven new hooks for the unchanged body. Every claim not in the material stays in [brackets] and is listed under "Confirm before briefing". The brief becomes an Ad Pipeline card in the Idea column and can be read on both pages. It runs only on a click, once per suggestion (the same click later returns the card); a test call took 31 seconds and cost $0.08. Not yet: reserving the next ad ID and the finished ad name (needs strategist and editor, phase 3), choosing among several proposals, briefs for losers (need a teardown).

**Angles.** Per product line: angle, then sub-angle, then the ads. Spend, share of the product line, ROAS against campaign, breakthroughs.

**An ad, on click.** Any ad in the overview opens a side panel: why it has its label, its numbers against the account average with what stands out (15% better or worse), what the ad is (summary, first line, on-screen text, first frame, its tags), its ads and landing pages. The written diagnosis (issues, hypothesis) comes with the teardown step.

## Rule changes

- **Label name.** "Warm spender" is shown as "Spend winner". The two outcomes stay apart in the rules (a spend winner above the frequency limit is still no model for new ads); the frequency is in the list and the tooltip.
- **Test status.** A test is judged against its own campaign, not the account's ROAS: "beats" = ROAS against campaign of 1.00 or more with 3+ purchases. Promo campaigns no longer hide good evergreen tests.

## Code

- `shared/performance/pulse.ts` (new, pure, tested): label groups with shares, cut list, numbers against the account, test batches and summary, hit rate per week, suggested iterations, angle tree.
- `shared/performance/creatives.ts`: label groups, `beatsCampaign`, `testStatus` without the account ROAS.
- `client/src/components/creatives/`: `OverviewTab`, `LabelLists`, `TestsBoard`, `IterationsList`, `AngleTree`, `AdPanel`, `BriefView`.
- Write brief: `shared/performance/iterationBrief.ts` (request, cleaning Claude's answer, planned record), `server/lib/performance/iterationBrief.ts` (instructions, the request text, the card), `POST /api/performance/creatives/brief`, `GET /api/performance/creatives/briefs`. The brief is kept in the card's `brief.iteration`; no new table or column.
- `client/src/components/CreativesView.tsx`: tabs; today's sections move into Explore and Records.

The overview itself makes no Claude calls and changes no data; only Write brief does, on a click.

## Not in this build

Teardowns, watching the video in the panel, new-customer ROAS per ad (waits for a data source).
