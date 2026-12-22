# Creatives page: creative reporting dashboard

> Parts 3D–3F, 4 and 5 are replaced by [the ad record spec of 19 Dec 2026](2026-12-19-ad-record-teardown-iterations-design.md) (draft).

Date: 2026-12-10 · Branch: `performance-dashboard` · Status: approved by Marcus on 2026-12-10 ("okay let's go") with three corrections: angles and ICPs are discovered from the transcripts, not fixed up front; `LDR` is laundry and JP is Jackie Prince, the founder; the format list holds only formats GoE runs (no demo, skit or listicle, since "Listicle" in ad set names is the landing page). Steps 1 and 2 were built on 10–11 Dec 2026 (uncommitted, not deployed). See "Built (10–11 Dec 2026)" at the end for what differs from this spec.

Source for the method: Denis Kim, "I was the creative lead at IM8 with $10M ad spend in 5 months", https://www.youtube.com/watch?v=_XsBJHAeE3w. I read the full transcript (41 minutes) and the three screenshots Marcus sent.

First brand: Guests on Earth (GoE). All account numbers below come from a read-only pull of GoE's Meta account on 10 Dec 2026, covering 10 Nov – 10 Dec 2026, in CAD.

## Goal

One page per brand that answers, from Meta's own numbers:

1. Which creatives carry the account, and are they getting stronger or weaker?
2. How are the recent tests doing, and how many tests turn into scaled ads?
3. Where does the spend go by angle, format, ICP, creator and landing page, and how does each perform?
4. What have we not tested yet?

The page is the base for the weekly decision "what do we brief next".

## Part 1: what the video says to measure

Kim's argument: Meta picks one ad per person from everything you run, so spend grows with the number of distinct ad-and-audience combinations that work. A creative team's job is to place the right bets, and that needs performance broken down by the parts of an ad.

| # | What he looks at | His rule | Can we show it now? |
|---|---|---|---|
| 1 | **Market diversity**: angle → sub-angle (the mechanism) → ICP | More markets means more reachable demand | Only once creatives are tagged (Part 4) |
| 2 | **Executional diversity**: script structure (format), visual style, creator | An account usually hangs on about five formats | Format and creator partly from today's names, fully once tagged |
| 3 | **Mix table** per dimension: ads, spend, share of spend, ROAS, NC ROAS, NC CPA, % new visitors | 65–70% of spend in one value is a concentration risk | Ads, spend, share, Meta ROAS and CPA: yes. NC ROAS, NC CPA, % new visitors: need Triple Whale |
| 4 | **Incrementality**: % new visitors per ad | Under 40% bottom of funnel, 40–60% middle, over 60% top. A top-of-funnel ad 10–20% under target ROAS still deserves the bet | No. Needs Triple Whale |
| 5 | **Weekly launch mix** (the four donuts): of this week's concepts, how many per angle, format, ICP, and net new vs iteration | Reviewed every week before briefing | Yes, once tagged |
| 6 | **Ascension rate**: of the ads launched, how many reach each spend level, per strategist, format and angle | A low rate means wrong bets or weak execution | Yes |
| 7 | **Coverage** ("battleship"): which angle × ICP × format combinations are unlocked | Multiply a winner across the untested cells | Yes, once tagged |
| 8 | **Performance by creator and by visual style** | Start a new script in styles already proven | Yes, once tagged |

Left out on purpose: team structure, the QC role and market research across other brands. They are process, not reporting.

## Part 2: what I found in GoE's account

**Size.** 669 ads had spend, CA$541k in total, across 7 campaigns and 146 ad sets. Meta reports 7,960 purchases and a ROAS of 2.24.

**Concentration.** The 669 ads use 565 different video or image files. The top 10 files take 44% of spend, the top 20 take 60%, the top 50 take 81%. 81 files spent CA$1,000 or more and cover 89% of spend.

**What today's names give us.**

| Dimension | Where it is today | Share of spend it covers |
|---|---|---|
| Product line and country | Campaign name (`LVRG_CBO_GGK_CA`, `…_LAUNDRY_US`, `…_PROMO_CA`) | About 97% (all but `LVRG_CBO_CC_Scaling`) |
| Landing page | The ad's link, read from Meta. No naming needed | 97% (660 of 669 ads), 10 pages |
| Format | Words in ad set and ad names (UGC, STATIC, MINI VSL, PODCAST, FOUNDER). "ITW" always appears next to PODCAST and marks interview clips with the founder ("What makes your detergent different"), so it counts as Podcast. "Listicle" in ad set names is the landing page, not a format | 82%. 18% is "video, unknown" |
| Creator | A first name in the ad set or ad name (BRYN, CB, HOLLY, …). JP and JACKIE are the same person: Jackie Prince, the founder | 59% |
| Angle | A few words in a few names ("Sensitive Skin", "finally ditch toxic", "DISHWASHER") | 13% |
| ICP | Nowhere | 0% |
| Net new vs iteration | Nowhere. "– Copy" and "VARIATION" hint at it | Not usable |

**The angle is not in the ad copy either.** The 669 ads share 19 primary texts. One text ("What if your laundry smelled better than your favorite candle?") runs on 136 ads. So the angle sits in the video or image itself.

**Names do not identify a creative.**
- 360 different ad names for 565 files.
- 178 names cover more than one file. "Hook 1" is at least three different videos.
- The same file runs under different names, and the same video uploaded twice gets two Meta ids.

**Recent tests.** 373 ads were created since 10 Sep. 72 passed CA$500 in the 30-day window, 47 passed CA$1,000, 10 passed CA$5,000 and 4 passed CA$10,000. Only 8 ads were created in the last 14 days (holiday period).

**Landing pages already tell a story.**

| Page | Share of spend | Meta ROAS | Purchases per landing page view |
|---|---|---|---|
| /collections/all-products | 28.8% | 2.98 | 8.1% |
| /pages/11-reasons-why-laundry | 25.3% | 1.61 | 3.2% |
| /pages/11-reasons-why | 21.2% | 1.70 | 2.7% |
| /pages/five-reasons-why | 8.9% | 1.83 | 3.1% |
| /collections/the-holiday-sale | 7.7% | 3.72 | 7.7% |

The two collection pages carry the holiday offer, so page and offer are mixed here. 38% of all spend in the window was promo or holiday. The page needs an "evergreen only" switch, or promo ads will make every comparison look better than it is.

**Media is readable.** Meta returns the video files and images through the ad account's media library with the token Inana already holds (read-only). Looking up a single video by its id is refused, so the sync has to go through the library list. I checked three videos and two images, not the whole library.

**Tracking gap for later.** Only 9 of 669 ads carry URL tags (`tw_source`, `tw_adid`). Triple Whale needs them on every ad to report NC ROAS and % new visitors per ad.

## Part 3: the page

A new menu point **Creatives**, below Retention. Same access rule as Performance and Retention.

**Filters at the top:** date range, country, product line, campaign, "evergreen only / promo only / all", active ads only, minimum spend.

**Unit.** Everything is counted per **creative**: one video or image file with all the ads that use it. A creative's row adds up its ads across ad sets, campaigns and countries.

### A. Overview strip

Spend · Meta ROAS · CPA · active creatives · creatives launched in the period · share of spend in the top 5 creatives · share of spend that is still untagged.

### B. Top creatives

A table sorted by spend, with a thumbnail.

Columns: name · tags (angle, format, creator) · spend · share of spend · Meta ROAS · CPA · AOV · CPM · hook rate · hold rate · outbound CTR · purchases per landing page view · age in days · trend (last 7 days against the 7 before: spend and ROAS).

A click opens the creative: the video or image, the transcript, its tags (editable), every ad that uses it, a daily chart, and its landing pages.

### C. Recent tests

Creatives whose first spend falls in the last 7, 14 or 30 days, grouped by launch batch (the ad set).

- Each creative gets a status from fixed rules: **Scaling** (passed the top spend level at or above target ROAS), **Promising** (above target ROAS, still small), **Not picked up** (live for 5+ days under CA$100), **Stopped**.
- **Ascension ladder:** of the creatives launched in the period, how many passed each spend level. Levels are a per-brand setting. Proposed for GoE: CA$500, 1,000, 5,000, 10,000.
- The ladder can be split by angle, format and strategist.

### D. Mix tables

One table per dimension: **Angle** (opens into sub-angles), **Format**, **ICP**, **Visual style**, **Creator**, **Product line**.

Columns as in the video's table: creatives · ads · spend · share of spend · Meta ROAS · CPA · hook rate · outbound CTR. Three more columns are reserved for NC ROAS, NC CPA and % new visitors and stay hidden until Triple Whale is connected.

- Cells are coloured against the brand's targets (target ROAS and CPA are per-brand settings).
- A banner names the concentration: "62% of spend is in one angle" when one value passes 50%.
- An "Untagged" row is always shown, so nobody reads a table that silently leaves spend out.

### E. Launch mix

The four donuts from the video, for creatives launched in a chosen week: by angle, by format, by ICP, and net new vs iteration. It counts creatives, not spend. It answers "what did we bet on this week".

### F. Coverage

A grid of angle × format. Each cell shows spend and Meta ROAS, or stays empty when the combination was never run. A switch changes the grid to ICP × format or angle × ICP. Empty cells next to strong ones are the next briefs.

### G. Landing pages

One row per page: ads · spend · share of spend · Meta ROAS · CPA · AOV · landing page views per outbound click · purchases per landing page view. A page gets a type (listicle, sales page, collection, product page) that can be edited. A row opens into the angles and formats sent to that page.

### Metrics, defined

| Metric | Definition |
|---|---|
| Meta ROAS | Meta purchase value ÷ spend, at the account's attribution setting. It counts returning customers, so it is not comparable to NC ROAS on the Performance page. The page says so under every table |
| CPA | Spend ÷ Meta purchases |
| Hook rate | 3-second video views ÷ impressions. GoE account average: 26% |
| Hold rate | ThruPlays ÷ 3-second video views. GoE average: 21% |
| Outbound CTR | Outbound clicks ÷ impressions. GoE average: 1.42% |
| Purchases per landing page view | Meta purchases ÷ landing page views. GoE average: 4.6% |
| Age | Days since the creative's first day with spend |

Frequency is left out of the first version: reach cannot be added up across days.

### What I added beyond the request

- Hook rate and hold rate, to tell a weak opening from a weak body.
- Age and the 7-day trend, to see fatigue before the ROAS drops.
- The ascension ladder and net new vs iteration, from the video.
- The promo switch, because 38% of GoE's spend was promo.
- The untagged row and share, so tagging gaps stay visible.
- Creator as its own table.

## Part 4: tags, and how the angle is defined and extracted

### Definitions

| Tag | Meaning | GoE example |
|---|---|---|
| **Angle** | The main reason to buy that the ad argues | Nontoxic home |
| **Sub-angle** | The specific trigger, mechanism or proof inside that angle | Safe around kids |
| **ICP** | Who the ad speaks to | Mom with young kids |
| **Format** | The script structure | Mini VSL |
| **Visual style** | How it is shot or built | Voiceover with b-roll |
| **Creator** | The person on screen | Bryn |
| **Type** | Net new, or an iteration of another creative | Iteration of C0142 |
| **Offer** | Evergreen or a named promo | Holiday 2026 |

One creative has exactly one value per tag. An ad that argues two things gets the one its hook opens with.

### Where a tag comes from, in this order

1. **A person set it in Inana.** Always wins.
2. **The ad name**, when it follows the naming convention (Part 5).
3. **Old-name rules**: keywords per brand, for example "MINI VSL" → format Mini VSL. This is what gives 82% format coverage for GoE today.
4. **An AI suggestion** from the creative's content. Shown as "suggested" with a one-line reason until a person confirms it.

### How the angle is extracted

1. The sync lists the account's videos and images and matches them to ads.
2. Videos are transcribed with the transcription Inana already uses in the Ad Pipeline. Statics go through the existing static-ad deconstruction, which reads the text on the image.
3. Claude reads the transcript (or the image text), the headline, the ad name and the landing page, and picks one angle, sub-angle, ICP, format and visual style **from the brand's own list**. It may answer "none fits" and propose a new value, but it cannot add one on its own.
4. It also stores the hook line (the first sentence), which makes the review fast.
5. A review queue lists creatives by spend. For GoE, confirming 50 creatives covers 81% of spend, and 81 creatives cover 89%.

Only the transcript, a thumbnail and the tags are stored. The video files are not kept.

### The brand's list

Each brand has its own list of angles, sub-angles, ICPs, formats and visual styles, each with a short code and a one-line definition. It lives in Settings next to product lines.

**The list is discovered from the creatives, not written up front** (Marcus, 10 Dec 2026). The first pass over a brand works like this:

1. Transcribe the creatives that carry the spend (for GoE: 81 creatives, 89% of spend).
2. Claude reads all of them together and proposes the list: angles, the sub-angles under each, and the ICPs the ads speak to, each with two or three example creatives.
3. Marcus merges, renames or drops entries. The confirmed list gets its codes.
4. Only then is every creative classified against the list.

After that the list grows the same way: a creative that fits nothing is shown as "new angle proposed", and a person decides whether it becomes an entry.

**What the ad copy and names already point to for GoE.** This is a guess to check the first pass against, not the list. It comes from the 19 ad texts and the hints in ad names, not from the videos.

| Angle | Code | Sub-angles seen so far |
|---|---|---|
| Nontoxic home | `NONTOX` | Safe for the family, sensitive skin, "ditch toxic" swap, petrochemicals in detergent |
| Scent and mood | `SCENT` | Smells better than a candle, spa instead of chemical plant |
| Cleaning as wellness | `WELLNESS` | Clear space, clear head |
| Design and hosting | `DESIGN` | High standards, host beautifully |
| Convenience | `EASY` | Pump instead of pouring or pods, one kit for the whole home |
| Made in Canada | `ORIGIN` | Canadian made and owned, founder story |
| Sustainability | `ECO` | Refills, less plastic |
| Offer | `OFFER` | Holiday sale, bundle saving |

ICPs for GoE are not visible in names or copy. They come out of the same first pass over the transcripts.

## Part 5: naming convention

The tags live in Inana, so old ads can be analysed without renaming them. The convention makes sure every **new** ad arrives already tagged and that one creative keeps one identity.

### Rules

1. The **ad name** describes the creative. The **ad set** describes the test batch. The **campaign** stays as it is.
2. Fields are in a fixed order, separated by `_`. Inside a field use `-`. Capitals only, no spaces.
3. Every field is filled. Unknown is `X`. No field is ever skipped.
4. Only codes from the brand's list. A new code is added to the list in Inana first.
5. One creative, one ID, everywhere. When an ad is duplicated, delete "– Copy" and keep the name.

### Ad name

```
{ID}_{PRODUCT}_{ANGLE}-{SUBANGLE}_{ICP}_{FORMAT}_{STYLE}_{CREATOR}_{HOOK}_{TYPE}
```

| Field | Values | Example |
|---|---|---|
| ID | `C` + 4 digits, next free number. One number per script or static design | `C0142` |
| PRODUCT | `GGK`, `LDR` (laundry, confirmed), `BOTH` | `LDR` |
| ANGLE-SUBANGLE | Codes from the brand's list | `NONTOX-SKIN` |
| ICP | Code from the brand's list | `MOM` |
| FORMAT | For GoE: `UGC`, `FOUNDER`, `MINIVSL`, `PODCAST` (includes interview clips), `STATIC`. Per brand, only formats the brand runs. A new format is added to the list when it is first briefed | `UGC` |
| STYLE | `TALK` (talking head), `VOBROLL`, `SPLIT`, `IMG`, `AI` | `TALK` |
| CREATOR | First name, or `NA`. The founder is `JP` | `BRYN` |
| HOOK | `H1`, `H2`, … for hook variants of the same body. Add a `-` suffix for an overlay variant | `H2-BADGE` |
| TYPE | `NEW`, or `ITR-` plus the ID it iterates on | `ITR-C0101` |

Example: `C0142_LDR_NONTOX-SKIN_MOM_UGC_TALK_BRYN_H2-BADGE_NEW`

A new hook on the same body keeps the ID and changes HOOK. A re-edit, a new creator or a new visual style on a proven script is a new ID with `ITR-`. That is what makes "net new vs iteration" and the horizontal scaling from the video countable.

### Ad set name

```
{YYMMDD}_{BATCH}_{LP}_{STRATEGIST}
```

Example: `261214_UGC-BRYN-SKIN_11RL_MZ`. The landing page code is only for people reading Ads Manager. Inana reads the real page from the ad's link.

### Campaign name

Unchanged: `LVRG_CBO_{PRODUCT}_{COUNTRY}`.

### Existing ads

1. Inana tags the creatives first (AI suggestion, then review), starting with the 81 that cover 89% of spend.
2. Inana then writes the new name for each ad and offers a sheet "old name → new name" for Ads Manager's bulk edit. Inana does not write to Meta. Its token stays read-only.
3. Rename active ads only. Paused ads keep their old names and are covered by the tags in Inana.
4. The Creatives page lists every ad whose name does not parse, so drift shows up the same week.

I have not verified against Meta's documentation that renaming an ad leaves its learning phase untouched. That should be confirmed before the bulk rename.

## Part 6: data

- **New sync step**, Meta only: ad-level insights per day and country (spend, impressions, outbound clicks, landing page views, adds to cart, purchases, purchase value, 3-second views, ThruPlays), plus each ad's name, ad set, campaign, status, creation date, link, URL tags and media file.
- **History:** 180 days on the first run, then the last 3 days on every run, like the existing Meta sync.
- **New tables:** ads, ad days, creatives (file, thumbnail, transcript, hook line, tags with their source), and the brand's tag list.
- **Read-only.** The same Meta token and permission as today. No write call to Meta anywhere.
- Google and TikTok creatives are out of scope for this version.

## Part 7: order of building

| Step | What Marcus gets | Depends on |
|---|---|---|
| 1 | Ad-level sync, **Top creatives**, **Recent tests** with the ascension ladder, **Landing pages**. Format and creator from old-name rules | Nothing new |
| 2 | Transcripts, the first pass that proposes the angle, sub-angle and ICP list, Marcus's confirmation of it, then AI suggestions per creative, review queue, name parser, **Mix tables**, **Launch mix**, **Coverage**, the rename sheet | Step 1 |
| 3 | NC ROAS, NC CPA and % new visitors per creative, and the top/middle/bottom-of-funnel label | Paid Triple Whale, and URL tags on every ad |

## Open questions for Marcus

1. **Targets:** target Meta ROAS and CPA for the colouring, and are the spend levels CA$500 / 1,000 / 5,000 / 10,000 right for the ladder? Step 1 ships with these levels as an editable setting.
2. **Renaming:** who does the bulk rename in Ads Manager, and from which date is the convention mandatory? Only needed in step 2.

Answered on 10 Dec 2026: angles and ICPs come from the transcripts; `LDR` is laundry; JP is Jackie Prince, the founder; demo, skit and listicle are not GoE formats.

## Built (10–11 Dec 2026)

Steps 1 and 2 are built on the `performance-dashboard` branch, uncommitted and not deployed. Plan for step 1: `docs/superpowers/plans/2026-12-10-creatives-page-step1.md`. Docs: `docs/performance-dashboard.md` → "Creatives page".

Differences from this spec, on purpose:

- **Meta call budget.** A first, unthrottled backfill from a dev machine used up Guests on Earth's Meta call budget on 10 Dec 2026; the live spend sync failed with "too many calls" for about 40 minutes and then recovered. The ad-level pass now reads Meta's usage headers and runs only below 40% of the account's budget, one 7-day window per run, hourly once caught up. A dev machine can turn its background syncs off with `PERFORMANCE_SYNC_LOOP=off`.
- **Video files.** Meta refuses to read a single video by id with this app's permissions, and the video library ignores an id filter. The transcription step pages the library (newest first, at most 40 pages of 100) to find the files. For GoE none of the top 103 videos is there: the ads run from Facebook Page posts, so the files belong to the Page. (Solved on 19 Dec 2026: the ad's Instagram media ID returns the file with the current token, see the ad record spec.) Until then Claude reads each creative's ad copy and a full-size frame instead of a transcript; the GoE list proposed on 11 Dec 2026 was built that way (115 of 120 creatives readable).
- **Creator** comes from the confirmed list's creator codes and aliases (JP / JACKIE), not from a fixed rule.
- **Targets and ladder levels** are not settings yet: colours compare against the account's own average, the ladder is fixed at 500 / 1,000 / 5,000 / 10,000.
- **Date range** is a choice of the last 7, 14, 30 or 90 days.
- **Landing page type** is derived from the path (collection, product page, listicle, page), not editable.
- **Product code** in new ad names (GGK, LDR) is set per product line in the list editor; ads in no product line get BOTH.
