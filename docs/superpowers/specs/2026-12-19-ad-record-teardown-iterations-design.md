# Creatives page: the ad record, teardowns, iterations and renaming

Date: 2026-12-19 · Branch: `performance-dashboard` · Status: approved by Marcus on 19 Dec 2026. **Phases 1 and 2 are built** (local, uncommitted, not deployed); see "Built" at the end

Builds on [the first Creatives spec](2026-12-10-creative-reporting-dashboard-design.md). Where the two disagree, this one wins: it replaces Parts 3D–3F, 4 and 5 there. The ad-level sync, Top creatives, Recent tests and Landing pages stay.

Method: Marcus's skills `ad-teardown`, `ad-iterations` and `creative-coverage-audit`. All three use the same ad record (tag schema 1.0).

## In short

Every ad gets one **ad record**: who it speaks to, how it is made, what it says, how it is crafted. Claude fills the record by watching the ad and reading its landing page. A person checks the ads that matter most. Everything else on the page reads from that record:

1. **Breakdown**: a table by any field, sorted by spend, with the performance numbers.
2. **Matrix**: any two fields against each other, for example valence × intensity.
3. **Awareness**: which of the 12 levels the spend is on, and which are empty.
4. **Opportunities**: what to scale and which gaps to test next.
5. **Teardown**: a full diagnosis of one ad.
6. **Iterations**: the next briefs, sent to the Ad Pipeline already tagged.
7. **Names**: new names for existing ads, by sheet now and directly in Meta once Marcus provides a write token.

## Decisions (Marcus, 19 Dec 2026)

| Topic | Decision |
| --- | --- |
| Video files | The original file, through the ad's Instagram media ID. Works with the current read-only token, so no Page access is needed |
| Depth | Full record for every ad with at least 1,000 lifetime spend. Issues and hypothesis only when a teardown is opened |
| Strategist and editor | Assigned in Inana for existing ads, carried in the ad name for new ads |
| Iterations | Run in Inana. Chosen briefs become Ad Pipeline cards |
| Winner rule | Breakthrough = at least 15% of campaign spend and a 7-day frequency of 1.3 or less (20 Dec 2026, share lowered from 20% to 15% on 21 Dec; first version compared Meta ROAS) |
| Ad name | ID plus key fields |
| Renaming | Sheet now. Direct renaming is built too, but off until there is a write token. Both start with a few test ads that Marcus checks in Ads Manager |
| Unchecked tags | Count in the tables at once, with the unchecked share shown |

## 1. The ad record

The fields and values are exactly those of the skills' `tag-schema.md`, so a record made in Claude and one made in Inana can be compared.

| Section | Fields |
| --- | --- |
| **Who** | angle, sub-angle, customer profile, awareness level 1–12, stage (derived from the level), desire, sophistication |
| **How** | script structure, visual format, creator (name, type, gender, age band, count), media type, length |
| **Message** | mechanism, proof types, authority and its timing, enemy, urgency, stakes, valence, intensity, offer, price shown |
| **Craft** | hook (text, devices, mode, emotion, curiosity, stakes, …), bridge, body, pitch |

Inana adds four fields the skills do not have:

- **Strategist** and **editor**: people from a short list per brand, each with initials.
- **Origin** and **parent ad**: ideation, imitation or iteration, and the ID it iterates on. Replaces "net new vs iteration".
- **Landing page fit**: does the page continue the ad's angle, profile and offer? `yes`, `partly` or `no`, with one line why.

### What it replaces

| Before | Now |
| --- | --- |
| ICP | Customer profile |
| Format (UGC, Founder, Mini VSL, Podcast, Static) | Script structure, with fixed values |
| Visual style | Visual format, with fixed values |
| "Holiday promo" as an angle | The offer field |
| "Founder" as a format | Creator type `founder`, and the structure `founder_story` where it applies |
| "Mini VSL" as a format | Its real structure and visual format |
| Format guessed from words in the ad name | Removed. Those words said how an ad was made, not its structure |

The list Claude proposed on 11 December (9 angles, 7 ICPs) was never confirmed. It is discarded and proposed again from the full records.

Demonstration and movie skit are in the fixed values, although Marcus ruled them out as GoE formats on 10 December. They are general values from the newer skill. The tables only show values that occur.

### Fixed lists and brand lists

- **Fixed:** awareness level, structure, visual format and all message and craft values. They are the same for every brand, so brands can be compared.
- **Per brand, confirmed by a person:** angles with sub-angles, customer profiles, desires, mechanisms, creators; strategists and editors from phase 3.
- When nothing fits, Claude writes `new:<name>`. Those values are listed for a person to add or map. When a field cannot be decided it is `unclear`, with the reason. Neither is hidden: every table has an "Unclear" row.

## 2. How an ad gets its record

1. **Read.** For each ad with at least 1,000 lifetime spend, biggest first:
   - the video file, transcribed with timings;
   - frames: one per second for the first 4 seconds, then one every 2 seconds, at most 24 per ad;
   - the image, for statics;
   - the ad copy and headline;
   - the text of the landing page, read once per page.
   The video and its frames are deleted after reading. Transcript and record are kept; evidence names the second in the video.
2. **Record.** Claude fills the whole record in one pass, with a few words of evidence per field. Angle, sub-angle and profile are free text at this point.
3. **Propose.** Claude reads all records together and proposes the brand lists, with example ads.
4. **Confirm.** A person merges, renames or drops entries and confirms.
5. **Map.** Claude maps each record onto the confirmed list. This uses text only, so changing the list later does not mean watching the ads again.
6. **Check.** The review queue shows the biggest unchecked ads first until 80% of spend is checked. One click accepts a record; any field can be changed. A person's value always wins and is never overwritten.

New ads are read and recorded after the daily sync without anyone starting it.

**Cost.** The first run does 5 ads, shows what they cost, and waits for a click before doing the rest.

**Where a value comes from, highest first:** a person in Inana, the ad name, the planned record of its Ad Pipeline card, Claude.

### Video files

**No new token is needed** (tested on 19 Dec 2026). Meta refuses the Facebook video and post by their IDs, but each ad's creative also has an Instagram media ID (`effective_instagram_media_id`). Reading `media_url` on that ID works with the current `ads_read` token.

- 185 of GoE's 186 videos with at least 1,000 lifetime spend return a file, covering 99.9% of their spend.
- Three files were downloaded and checked: full length, 720×1280, with sound.
- The links are read fresh each time and not stored.
- An ad without an Instagram version gets its record from copy and a frame, marked "read without video", with hook, bridge, body and pitch left `unclear`. A file can also be uploaded for it.

## 3. Outcome labels

Counted per ad and campaign, for the selected date range. An ad that runs in several campaigns takes the label from the campaign where it spent the most.

| Label | Share of campaign spend | What decides |
| --- | --- | --- |
| Breakthrough | 15% or more | 7-day frequency of 1.3 or less |
| Warm spender | 15% or more | 7-day frequency above 1.3 |
| Spend winner | 15% or more | Frequency not known |
| KPI winner | Under 15% | Meta ROAS at or above the campaign's |
| Loser | Under 15% | Meta ROAS below the campaign's |
| Too early | Any | Live for less than 7 days, under 1,000 spend, or a campaign without purchases |

**Why frequency and not ROAS (Marcus, 20 Dec 2026).** Ads that find new people rarely have the best ROAS, but they make the account scalable. On GoE, people who already engaged bought at 2.53x and new people at 2.10x, so ROAS favours ads shown to warm people. Low frequency alone proves nothing, since every small ad has it; it counts only together with high spend.

- **7 days, not 30.** Over 30 days almost no ad stays under 1.3, and Black Friday distorts it further.
- **Which 7 days:** the last window in the range in which the ad spent at least half of its usual week. An ad paused after one day would otherwise look fresh.
- **Where it comes from:** Meta's reach per ad, read once a day for the 7 days to yesterday, plus one window per Sunday for the history. Reach cannot be added up over days, so windows are stored as they are (`performance_ad_reach`). People who see two ads with the same creative count twice, so the true frequency can be a little higher.
- Share and frequency are settings per brand, edited next to the label filters.
- An arrow shows that campaign spend rose by 10% or more in a week when the ad held a winner's share.
- On GoE, 20 Nov to 19 Dec: 3 breakthroughs (10% of spend), 2 warm spenders (18%), 28 KPI winners, 42 losers.

**Still missing: confirmation on new customers.** Marcus is working on new-customer ROAS and % new visitors per ad, likely through Triple Whale, also to be shown per angle and every other field. Until then no label claims to be confirmed. New-customer ROAS per country and product line exists, but is not used for the label: it describes the whole system, not one ad, and a comparison with the weeks before would mostly measure Black Friday. Once it exists per ad, a breakthrough also has to hold on it, and high spend with low frequency but weak new-customer ROAS becomes "Spend winner".

## 4. Views

All views follow the filters at the top (range, country, product line, campaign, promo, active).

### Comparing fairly

GoE's campaigns differ a lot: 3.45x Meta ROAS in the Canadian promo campaign, 1.27x in US GGK. An angle used mostly in the promo would look good for that reason alone. So every table also has **ROAS vs. campaign**: the purchase value an ad brought in, divided by what the same spend would have brought at its campaigns' average. 1.00 is average, 1.20 is 20% better. Colours and Opportunities use this number.

### Breakdown (main view)

One table for any field: angle, sub-angle, profile, awareness level or stage, structure, format, creator (name, type, age, gender), desire, mechanism, proof, valence, intensity, offer, hook device, bridge, landing page fit, origin, strategist, editor, product line, and the rest of the record.

- Sorted by spend; any column can be sorted.
- Columns: ads, spend, share of spend, Meta ROAS, ROAS vs. campaign, CPA, AOV, CPM, hook rate, hold rate, outbound CTR, purchases per landing page view, 7-day frequency, breakthroughs, unchecked share.
- **Then by:** a second field opens inside each row, for example angle, then profile. A row also opens to its ads.
- Rows with fewer than 3 ads are marked "few ads".
- For fields with several values per ad (proof types, hook devices, stakes), an ad counts in each row, so the shares add up to more than 100%. The table says so.

### Matrix

Any two fields. Ready-made: **valence × intensity**, awareness level × angle, structure × visual format, profile × angle. Each cell shows spend, ROAS vs. campaign and number of ads. Stronger shading means more spend. A click lists the ads.

### Awareness

The 12 levels from coldest to warmest, grouped into the five stages: spend, share, Meta ROAS, number of ads, and the structures that usually fit. Empty levels are marked in the playbook's working order: 7–10 first, then 2–6, then 1, with 11–12 always on.

### Opportunities

Two lists, at most 10 entries each. Both come from fixed rules, so the reason is always visible.

- **Scale what works:** values and pairs with at least 3 ads, at least 2,000 spend and ROAS vs. campaign of 1.10 or more, but under 10% of spend. What still reaches new people (frequency within the limit) comes first; the rest is marked "warm".
- **Close the gaps:** combinations never run that are one field away from a proven ad. Proven means breakthrough, spend winner or KPI winner, in that order; a warm spender is no model. The new value must already work elsewhere in the account: at or above its campaigns' ROAS, or carrying a breakthrough. The order is the coverage playbook's: visual format, profile, sub-angle, structure, angle, then one awareness level colder. Empty warm levels come first.

Every entry names the proven ad, the field to change and why. Its button opens the iteration step with that change filled in.

These lists show where to test, not what will work: a pattern across a few ads is a hypothesis.

### Launch mix

The donuts stay, lower on the page: what was launched in a week, by angle, structure, profile and origin. Strategist is added.

## 5. Teardown

Opens from any ad, on its own page, in the skill's order: verdict, what it is based on, the ad word for word with timings, tags with evidence, copy audit, hypothesis, coverage position. The video plays from Meta when the link allows it.

- Issues (at most 3, ranked) and hypothesis use the skill's outcome rules and the ad's current numbers.
- Each teardown is stored with its date range and numbers. Running it again adds a new one, so a label that moves in week 2 or 3 stays visible.

## 6. Iterations

A button on a teardown or an opportunity. What it writes depends on the outcome, as in the skill: fixes for a loser, a hook set with iterations and rewrites for a spend winner, everything for a breakthrough.

- Every proposal has its full script, a one-line hypothesis, the field it changes, and a planned record.
- Claims, numbers and quotes that need checking stay in square brackets and are listed. Nothing is invented as proof.
- Chosen proposals become **Ad Pipeline cards** in the Idea column with script, planned record, parent ad, strategist and editor.
- Each card reserves the next ID and shows its finished ad name to copy.
- When an ad with that ID goes live, Inana links it to the card. The teardown then shows planned against actual, field by field.

The skills' reference files are copied into the repository with their version. When Marcus changes a skill, the copy has to be updated; Inana does not read the skill itself.

## 7. Names

### The name

```
{ID}_{PRODUCT}_{ANGLE}-{SUBANGLE}_{PROFILE}_L{LEVEL}_{STRUCTURE}_{FORMAT}_{CREATOR}_{STRATEGIST}-{EDITOR}_{HOOK}_{ORIGIN}
C0512_LDR_SCENT-CANDLE_DESIGNHOST_L8_COMPARISON_CREATOR_BRYN_MZ-AK_H1_NEW
```

- Unknown is `X`; no field is skipped. The last field is `NEW`, or `ITR-C0397` for an iteration of that ad.
- Structures and visual formats get fixed short codes, for example `HEADTOHEAD` and `AIVOBROLL`.
- New hooks on the same body keep the ID and change the hook number. Today every video file gets its own ID, so the database must allow several files per ID. Existing files keep the ID they have.
- The previous name pattern was never used on a live ad and is dropped.

### Renaming existing ads

Both ways start the same: pick the ads, see old and new name side by side, correct what is wrong. The first run is a **test batch of at most 5 ads**. The rest is locked until Marcus has checked those in Ads Manager and confirmed them in Inana.

**By sheet (now).** Marcus exports the ads from Ads Manager and drops the file into Inana. Inana returns the same file with only the ad names changed, and he imports it. Using Meta's own export avoids guessing its format. The next sync compares the names and marks each ad as renamed or not.

**Directly in Meta (built, switched off).**

- Needs a second token with write access, stored encrypted and separate from the read token. Without it the button is disabled.
- The code behind it can do one thing: set the name of an ad that belongs to this brand. It cannot change status, budget, creative or anything else.
- Admins only, and every run is approved with the list of names on screen.
- Runs in small batches under the existing Meta budget guard and stops at the first error.
- Every change is logged with old name, new name, person and time, and can be undone.

Meta documents that an ad's name can be updated. Marcus expects no effect on learning, and the secondary sources I found agree; Meta's reference does not mention it. The test batch records each ad's status before and after, which settles it.

Renaming covers active ads. Paused ads keep their names, since Inana has their tags anyway.

## 8. Data

| Change | For |
| --- | --- |
| `performance_creative_tags`: record, evidence, basis, checked by and when; an ID may cover several files | The record |
| `performance_client_configs`: brand lists with profiles, strategists, editors; winner threshold; encrypted write token | Settings |
| New `performance_teardowns` | Issues, hypothesis, numbers at the time |
| New `performance_iterations` | Proposals with planned records |
| New `performance_ad_renames` | Log, status, undo |
| `ad_pipeline_cards`: planned record, reserved ID, parent ad, strategist, editor | Plan against actual |

Production changes (migrations, the write token, deployment) need Marcus's OK. Nothing so far is committed or deployed.

## 9. Order of building

| Phase | Result | Needs from Marcus |
| --- | --- | --- |
| 1 | The record, reading and tagging, list confirmation, review | Confirming the brand lists |
| 2 | Breakdown, Matrix, Awareness, Opportunities, outcome labels | The confirmed list |
| 3 | Strategist and editor, new names, renaming by sheet | Names and initials of the team; 5 test ads |
| 4 | Teardowns and iterations into the Ad Pipeline | — |
| 5 | Direct renaming, switched off | Later: the write token and a second test of 5 ads |

Each phase works on its own and is shown before the next one starts.

### How it is checked

- Tests for the rules: name building and reading, outcome labels, ROAS vs. campaign, opportunities, value priority.
- Tagging: 10 ads are recorded by Inana and compared with a teardown made by the skill. Differences go to Marcus before the full run.
- Table totals must match the spend of the same range in the overview.
- The rename code is tested against a fake Meta server, including the check that it sends nothing but a name.

## Not included

- New-customer ROAS and share of new visitors per ad (needs paid Triple Whale). The columns are prepared.
- Google and TikTok ads.
- Comparing with competitors' ads.
- Ad comments as an input.

## Risks

- **Video route:** it depends on ads having an Instagram version. GoE's do; another brand that runs on Facebook only would need uploads or Page access.
- **Frame extraction on the live server:** the tool for cutting frames is on this Mac but not yet part of the server setup. It is tested there before phase 1 goes live.
- **Wrong tags:** awareness level and intensity are judgments. That is why evidence is shown and the top 80% of spend is checked by a person.
- **Meta's call budget:** shared with the live sync. All new calls use the existing guard.

## Built

**Phase 1, 19 Dec 2026.** Plan: [ad record, phase 1](../plans/2026-12-19-ad-record-phase1.md). What differs from the text above:

- **Desire and mechanism have brand lists**, so they can be used in tables. Free text would give one row per ad.
- **The same video uploaded twice** is recognised by its frames. The copy reuses the record and costs nothing. GoE's two "Hook 1" files are such a pair.
- **The awareness level is judged from the first 10 seconds**, with one question: what must the viewer already know, want or have tried? Judging only the first line gave the same ad level 1, 3, 8 and 9 in different runs.
- **Consistency instead of the planned 10-ad comparison:** 4 GoE ads were analysed 3 times each with the final instructions. Level, structure, intensity and creator were the same every time; visual format, valence and offer in 92% of runs. Least reliable: proof types and objection tools (67%), hook device and authority (75%).
- **Cost:** about $0.10 per ad with Claude Opus 5.5, plus transcription.
- **All 222 GoE ads** with 1,000+ lifetime spend were analysed on 19 Dec 2026: no failures, one read without video, 42 repeat uploads, $16.46.
- **What an angle is (Marcus, 19 Dec 2026):** the main reason people buy, in one to three words. Not the hook, an offer, or an occasion. The sub-angle is the specific promise or proof that makes it convincing. **Each front-end offer has its own angle list**; an angle or sub-angle can belong to one offer or to several.
- **What an avatar is (Marcus, 19 Dec 2026):** a person and their situation, not what they want. Ads that speak to everyone get "nobody specific" instead of a forced avatar; about a third of GoE's spend is like that. A test sort of all ads onto the proposed lists put 89% of spend on the same angle as a hand sorting.
- Names are a preview. Files keep one ID each until phase 3.

**Phase 2, 20 Dec 2026.** ROAS vs. campaign in every table, outcome labels, sorting and "then by" in Breakdown, ads behind every row and cell, Awareness, Opportunities. Marcus accepted all 222 records in bulk and will give feedback on single ads later. What differs from the text above:

- **The campaign is always taken whole.** Only the country and the date range change the comparison, not the product, promo or status filters.
- **An ad that carries its campaign is compared with itself.** At 40% of the spend its value stays close to 1.00. Read it together with the label.
- **No label without purchases:** an ad whose campaign tracked no purchase stays "Too early".
- **The winner threshold** is saved with the brand's lists (no extra column) and edited next to the label filters.
- **The same video uploaded twice counts once** in Opportunities.
- **Pure offer ads are left out** of Opportunities: a discount lifts any creative.
- **One ad is no pattern:** an entry to scale is dropped when a single video holds more than 70% of its spend, or when it is mostly the same spend as an entry above it.
- **"Never run" looks at the whole stored history**, not only the selected dates.
- **Each product line is looked at alone** in Opportunities, since each has its own angles.
- **Accepted stays accepted:** when the lists change later, an accepted ad keeps its values as long as they are still in the lists. Moving it to a new angle is a manual change.
- **Frequency instead of ROAS for breakthroughs** (section 3), with a 7-day frequency column in every table. Migration 0050.
- The button that opens the iteration step comes with phase 4.
