A slot for one image: empty, drag-over, uploading and filled.

- Empty: 1.5px dashed `line-strong` border, `radius-md`, a round plus and two short lines saying what to drop.
- Drag-over: the border becomes `accent` with a 7% lime tint. Uploading: a spinner and a percentage.
- Filled: the image covers the slot with a solid `line` border and a round remove button in the top-right corner.
- Slots are a fixed size per grid so a row of them stays aligned. State the accepted type in the empty text, not in a tooltip.
- Replaces `ImageUploadSlot` and the hand-built drop zones. The consumer provides the label and handles the file.
