A labelled input or text area with an optional hint, a required marker and an error line.

- Label: the `label` style (mono 11px uppercase, `text-3`), 6px above the control. "required" sits at the right of the label row in `danger`, lower case.
- Control: 38px tall in the app, 48px on marketing, `radius-md`, 1px `line-strong`, `bg` fill. Text areas grow with content and keep the same border.
- Focus sets the border to `focus`. Invalid sets it to `danger` with a 12.5px message underneath that says how to fix it.
- Hint text is 12px `text-3`. Placeholders never replace the label.
- Replaces `inputCls`, the two `Field` helpers and the FormBits card label. The consumer provides label, value, hint and error.
