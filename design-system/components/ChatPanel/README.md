A conversation between the team and the AI employees, inside the app.

- A Card with a header (channel name in mono, who is present), the message list and an input row with one primary Send button.
- Message: a 28px rounded-8 avatar, a weight-600 name, a small grey role badge for AI employees, a `text-3` time, then the text. People get a tan avatar with an initial; AI employees get the lime star on ink.
- Person messages are `text`; AI employee messages are `text-2`, so the request stands out from the replies.
- Deliverables are hairline chips under the message, followed by at most one small primary button.
- Replaces `ChatPanel`, `FeedbackInbox` and `InlineFeedback`. The consumer provides the messages; an AI employee is always named with its role.
