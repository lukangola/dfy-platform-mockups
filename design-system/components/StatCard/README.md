The dashboard building block: a card with a mono kicker, a row of KPI tiles and one chart.

- Card: `surface` fill, 1px `line` border, `radius-lg`, 20 to 24px padding. No shadow on dark.
- KPI tile: 1px `line` border, `radius-sm`, a 12px `text-2` label above an Inter Tight 500 value with `tabular-nums`.
- Chart: one 2px line in `primary` over an `accent` area at 30 to 35% opacity. No legend when there is one series; no gridlines.
- Money is in dollars with thousands separators. The consumer provides labels and numbers; four tiles per row at most.
- A delta goes in `accent-text` when good and `danger` when bad, written as text ("up 6%"), never as a coloured tile.
