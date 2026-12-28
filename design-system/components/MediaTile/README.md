One generated image or video in a results grid, in four states: ready, selected, running and failed.

- `radius-md`, 1px `line`, the media on top and a footer with a mono id on the left and one small action on the right.
- A status Tag sits top-left on the media. Video adds a white play disc and a mono duration bottom-right.
- Selected: a 2px lime ring around the whole tile. Running: a centred spinner. Failed: one sentence saying what went wrong, and a Retry button.
- Tiles in a grid share one aspect ratio; let the image crop, never stretch.
- Replaces the result tiles in the B-roll, static ads, message testing and assets screens, and `SheetCard`, `ConceptCard`, `LookExample`.
