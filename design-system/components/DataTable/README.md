A table in a card: a title bar, a mono header row and hairline-separated rows.

- Container: `surface`, 1px `line`, `radius-lg`, overflow hidden. Rows are divided by `line`, never zebra-striped.
- Header: the `label` style (mono 11px uppercase, `text-3`). First column in `text`, the rest in `text-2`.
- The highlighted column (what Inana does, or the selected series) gets a 7% lime tint, `accent-text` and a lime dot.
- Hover raises the row to `surface-raised`. Numbers are right-aligned with `tabular-nums`.
- The consumer provides the columns and rows; keep cells to one line.
