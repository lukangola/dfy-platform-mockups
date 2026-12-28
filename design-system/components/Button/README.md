Pill buttons in three kinds: primary (`primary` fill with `on-primary` text), ghost (transparent with a `line-strong` border) and danger (`danger` border and text). One primary per view.

- Sizes: 48px on marketing pages, 36px default in the app, 30px in dense rows and cards. Radius is always `radius-pill`.
- Label is a verb and an object in sentence case: "Generate statics", "Start split test". Never uppercase.
- Loading: keep the label, add a 14px spinner before it and disable the button. Do not swap the label for dots.
- Danger is for irreversible actions only and is never filled.
- Hover lifts 1px; press drops 1px and scales to 0.98.
- Replaces the app's cyan `Btn` and its hand-built `<button>` styles. The consumer provides the label and the handler.
