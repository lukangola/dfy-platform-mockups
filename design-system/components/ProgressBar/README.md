A thin bar for progress or for a value against a target, plus the cost meter.

- 6px tall, fully rounded, on a `line` track. The fill is `accent`.
- Above it: a mono label on the left and the figures on the right ("7 / 12 shots"), with `tabular-nums`.
- Budget use: when the value is more than 10% off its target, the fill and the figures turn `warn`. Never red; over-budget is a warning, not an error.
- Cost meter: a hairline chip with a mono label and a mono dollar figure to two decimals.
- Replaces `ProgressBar`, `ShotListProgressBar`, `PullProgress`, `BudgetBar`, `CostMeter` and `CostPreview` (cyan fill, amber off-target).
