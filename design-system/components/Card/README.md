The basic container, and its collapsible form.

- `surface` fill, 1px `line` border, `radius-lg`, 20px padding. No shadow on dark; `shadow-card` on light only when the card floats over paper.
- Content order: a mono kicker, an Inter Tight title, then body in `text-2`. Cards in a grid share one height.
- Collapsible: the header row holds the title, an optional tag and a chevron; the body opens under a hairline. The chevron turns; nothing else animates.
- Nest at most one level: a card may hold `radius-md` panels, not other cards.
- Replaces the three local `Card` helpers (which hard-code #13161F), `CollapsibleSection`, `Section` and `GuardPanel`.
