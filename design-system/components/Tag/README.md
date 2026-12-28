One status label for the whole app, in five tones: neutral, ok, warn, bad and info.

- Mono 11px, weight 500, uppercase, `radius-xs`. Ok is the only filled tone (`success-bg` with `success-text`); warn uses `warn`, bad uses `danger`, info uses `accent-text`, each as text and a 1px border.
- Pill shape is for owners (the AI employee who did the work, in normal case) and for live counts with a dot.
- Replaces StatusBadge, ApprovalBadge, StatusPill, ResearchStatusBadge, SectionStatusChip, RoleBadge and `Chip`. Map old tones: emerald to ok, amber to warn, rose to bad, cyan to info.
- One or two words. Do not add tones or per-app colours.
