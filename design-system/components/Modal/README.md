A dialog for one decision or a short form, and a side drawer for inspecting one item without leaving the list.

- Both: `surface`, 1px `line`, a header with the title and a close mark, a body, and a footer with actions right-aligned. Hairlines separate the three parts.
- Modal: `radius-lg`, 420 to 560px wide, centred over a 60% ink scrim, `shadow-float`. The primary action is on the right; cancel is a ghost button.
- Drawer: full height, 320 to 480px, attached to the right edge with a left hairline and no scrim, so the list stays readable.
- Enter by fading up 12px over 250ms; escape and a click outside close a modal.
- Replaces the 16 hand-built `fixed inset-0` overlays (CreateBrandDialog, ManusDialog, BriefModal, CardDetailModal, ManageWorkspacesModal) and `UnitDrawer`.
