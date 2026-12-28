A card on the ad pipeline board, and the lane it sits in.

- Lane: `surface`, 1px `line`, `radius-lg`, a mono label and a count in the header. Lanes are told apart by their label, not by colour.
- Card: `bg` fill, 1px `line`, `radius-md`, 12px padding: an optional thumbnail, a weight-500 title, one line of `text-2` or mono figures, then Tags.
- The owner pill names the AI employee working on it. A card being dragged lifts with `shadow-float` and a 2px lime ring marks the drop lane.
- Keep cards short enough that six fit in a lane without scrolling.
- Replaces `PipelineCard`, `KeywordLane`, `IdeaCardView`, `FeedCardView` and `WorkflowCardContent`, which colour lanes and stages individually.
