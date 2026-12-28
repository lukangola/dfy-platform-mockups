# Inana

**The acquisition engine your brand owns.** Inana is an acquisition OS for eCommerce brands: AI employees that run research, copy, creative, funnels and media buying inside the brand's own tools. This system is extracted from the marketing site (`inana-website/styles.css`) so the Inana app and dashboards can look like the same product.

The look in one line: **near-black ink, warm paper, one lime accent, mono labels, pill buttons, hairline borders.** It should read as a precise operating system, not a colourful SaaS dashboard.

## Principles

1. **One accent.** Lime (`accent`, #c8f25a) is the only brand colour. Everything else is ink, paper and greys. If a screen has more than one lime element competing, remove one.
2. **Lime is a fill, never text on light.** On paper or white it has 1.3:1 contrast. Use it as a button fill, a highlight behind ink text, a dot, a chart area. For lime-family text on light use `accent-text` (#3d6b00).
3. **Dark is the default.** The hero, nav and the app's default theme are ink. Light (paper and white) is used for reading-heavy sections and light-mode dashboards.
4. **Borders, not boxes.** Panels are separated by 1px `line` hairlines and a one-step surface change (`ink` to `ink-2` to `ink-3`). Shadows are long and soft and only on floating things.
5. **Mono for labels and numbers.** JetBrains Mono, uppercase, 0.08em tracking for eyebrows, column heads and tags. Figures use `tabular-nums`.
6. **Plain words.** Sentence case everywhere. Buttons are a verb and an object ("Book an acquisition audit", "Review briefs"). Currency is always dollars.

## Colour

| Role | Dark | Light | Token |
| --- | --- | --- | --- |
| Page | #16161d | #f7f5f0 | `bg` |
| Card | #1d1d26 | #ffffff | `surface` |
| Popover, hover | #262632 | #ffffff | `surface-raised` |
| Text | #f3f2ee | #1b1b22 | `text` |
| Secondary text | #b4b3bd | #45454f | `text-2` |
| Tertiary text | #8e8d99 | #6b6b78 | `text-3` |
| Hairline | white 9% | ink 11% | `line` |
| Primary action | #c8f25a | #16161d | `primary` |
| Text on primary | #16161d | #f3f2ee | `on-primary` |
| Focus ring | #c8f25a | #16161d | `focus` |

Raw brand colours (`ink`, `ink-2`, `ink-3`, `paper`, `white`, `accent`) are the same in both themes; use them when something must stay fixed, such as the always-dark sidebar.

**Status.** Five tones and no more: neutral (hairline), ok (pale-lime fill, `success-bg` with `success-text`), warn (`warn`), bad (`danger`) and info (`accent-text`). Only ok is filled; the rest are text and a 1px border. `warn` is the single warm tone, for "needs review", "over budget" and "off target". There is no blue, cyan, purple or teal anywhere in the brand.

**No per-app colours.** Apps and tools are told apart by their name and icon, never by an accent colour of their own. Old screens map like this: cyan to `primary` or info, emerald to ok, amber to warn, rose to bad, and violet, orange, purple and pink to neutral.

**Highlight.** To stress words in a heading, put lime behind ink text: `background: linear-gradient(transparent 62%, #c8f25a 62%)` for a marker underline, or a full lime block for a quote.

## Type

| Family | Use | Weights |
| --- | --- | --- |
| Inter Tight | headings, numbers, card titles | 500, 600 |
| Inter | body, buttons, UI | 400, 500, 600 |
| JetBrains Mono | eyebrows, labels, tags, figures | 400, 500 |

All three are Google Fonts: `Inter+Tight:wght@400;500;600`, `Inter:wght@400;500;600`, `JetBrains+Mono:wght@400;500`.

Headings are weight 500 with tight tracking (-0.025em, -0.04em on the hero) and tight leading (about 1.0). Never bold a heading to 700. Body is 16px/1.6 on the site and 14px/1.5 in the app. The four `app-*` styles are derived for product screens; the site itself has no dashboard-density type.

## Shape and space

- **Radius:** 16px cards, 12px inner panels and app controls, 8px tiles, 6px tags, full pill for every button.
- **Buttons:** 48px tall on marketing, 36 to 40px in the app, always pill. Hover lifts 1px; press drops 1px and scales to 0.98.
- **Grid:** 1280px max width, 80px gutters (16px on phone), 12 columns with 24px gaps, 16px gaps between cards.
- **Grid ground:** dark hero sections carry a 64px line grid at `line` strength, faded out with a radial mask. Use it on empty states and login, not behind data.

## Motion

- One easing: `cubic-bezier(.2, .7, .2, 1)`. Durations 150 to 250ms for hovers, 450 to 900ms for reveals and bar fills.
- Things arrive by fading up 12 to 18px, in sequence (90ms apart). Bars and lines draw in. Numbers count up.
- Live activity is shown by a lime pulse travelling along a hairline, or a lime dot with a soft ping. Nothing bounces, spins fast or tilts.
- Everything stops under `prefers-reduced-motion`.

## Components

Every element below has a live preview and guidelines in `design-system/components/<Name>/` and on the hosted reference. Each guideline ends by naming the hand-built pieces in the app it replaces.

| Group | Elements |
| --- | --- |
| Actions | Button |
| Status | Tag |
| Type | Eyebrow |
| Forms | Field, Dropdown, ChoiceCard, UploadSlot |
| Layout | Sidebar, PageHeader, Card |
| Progress | Stepper, ProgressBar, Waiting |
| Feedback | Toast, EmptyState, Modal |
| Data | StatCard, DataTable |
| Content | MediaTile, KanbanCard, AdCard, ChatPanel |

The app does not use a shared component library today: its screens hand-build these elements inline, mostly in cyan, emerald, amber and rose. When you touch a screen, rebuild its elements to match these previews rather than restyling them one class at a time.

Not covered yet: the performance dashboard's charts and KPI layout (on its own branch), and the ad template previews inside message testing, which are customer creative and keep their own look.

## Logo

The mark is an eight-point star (Inanna's star) in lime, followed by "inana" in Inter Tight 600, lowercase, -0.03em. On dark it sits on ink; on light the wordmark is ink and the star keeps its lime on an ink rounded square (the favicon). See the Logos assets. Do not recolour the star or set the wordmark in capitals.

## Where it lives in this repo

- **Colour, radius and fonts:** the `:root` and `.dark` blocks and `@theme inline` in `client/src/index.css`. Change a brand value there and nowhere else.
- **Raw tokens for anything outside the app:** `design-system/tokens.json` and `design-system/tokens.css`.
- **Logo:** `design-system/logo/`.
- **Hosted reference:** https://claude.ai/artifact/Nb21Qs5KHZ7torwPE4yhJw, refreshed from this repo as `design-system/SYNC.md` describes.

How the shadcn variables map:

- `--background` / `--card` / `--popover` are `bg` / `surface` / `surface-raised`.
- `--primary` is lime in dark and ink in light; `--ring` follows `focus`.
- `--brand` and `--brand-foreground` give the lime fill in either theme: `bg-brand text-brand-foreground`.
- `--success` and `--success-foreground` are the OK tag.
- The sidebar is always ink with a lime active item.
- `--radius` is 0.75rem; buttons should be `rounded-full`.
- `font-sans` is Inter, `font-display` is Inter Tight (headings and metrics), `font-mono` is JetBrains Mono.
- Charts: lime, off-white and greys in dark; ink, grey and a lime area in light; `--chart-5` only for negatives.

## Converting old colours

`node design-system/codemod.mjs` rewrites the old palette classes and chrome hex values in `client/src` to these tokens (`--dry` only reports). It is safe to run again, so run it after merging any branch that was written before the rebrand. It skips the unrouted mock-up pages, the `ui` kit and ad template colours. The performance charts keep their categorical palette on purpose.

`node design-system/restyle.mjs` is the second pass, for everything that is not colour: body text from mono to Inter, headings to Inter Tight 500, buttons to sentence-case pills with a solid primary fill, 12px controls, and no neon glows. Uppercase mono labels and `tabular-nums` figures stay mono. Run it after the colour pass; it is also safe to run again.

## Rules for new UI

- Use the semantic classes (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, `bg-brand`, `text-destructive`). Do not add Tailwind palette classes (`blue-500`, `emerald-400`, `amber-300` and so on) or hex values in components.
- Older screens still carry hard-coded palette classes and hex values. Replace them with semantic classes whenever you touch a file.
- A new shared component goes in `client/src/components/ui/` and gets an entry on the hosted reference (see `design-system/SYNC.md`).
