# Inana app

## Design system

The brand rules are in `DESIGN.md`. Read it before building or restyling any UI.

- Colour, radius and fonts come from the variables in `client/src/index.css`. Use the semantic Tailwind classes (`bg-background`, `bg-card`, `text-muted-foreground`, `bg-primary`, `bg-brand` and so on). Do not add palette classes such as `blue-500` or hex values in components; replace the ones you find in files you touch.
- Lime (`brand`) is a fill, never text on a light background.
- Buttons are pills (`rounded-full`), headings use `font-display` at weight 500, labels and figures use `font-mono`.
- Currency is always shown in dollars.
- When you add or change a shared component in `client/src/components/ui/`, or change a brand value, update the hosted design system as `design-system/SYNC.md` describes, or tell the user it needs a sync.
