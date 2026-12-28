Shows where someone is in a guided flow.

- A row of numbered 24px circles joined by hairlines. Done steps are lime with an ink check and a lime line behind them; the current step has a lime ring; later steps are `text-3`.
- Step names are one word where possible. Under about 640px wide, show only "Step 3 of 5" in the `label` style.
- Done steps are clickable to go back; later steps are not.
- Replaces `Stepper`, `StageStrip` and `Rail`, which use cyan for the current step and emerald for done.
- The consumer provides the step names and the current index.
