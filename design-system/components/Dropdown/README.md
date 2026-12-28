A select for picking one item that has a name, a sub-line and often a thumbnail: products, brands, templates, avatars.

- Trigger looks like an input: `radius-md`, 1px `line-strong`, `bg` fill, a 28px thumbnail, the name in `text` and a mono 11px sub-line in `text-3`.
- Menu: `surface-raised`, 1px `line`, `radius-md`, `shadow-float`, max height about 290px with scroll.
- The selected row gets a 7% lime tint and a check in `accent-text`. Hover raises a row one step; no coloured hover.
- Replaces FormBits `Dropdown` and `DropdownItem`, including their per-app `accentColor`: the check is always `accent-text`.
- The consumer provides the items and the selected id.
