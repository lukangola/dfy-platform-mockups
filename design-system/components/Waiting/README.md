How the app shows that something slow is running.

- Waiting row: a 14px spinner (a `line-strong` ring with a lime top), what is being made in plain words, an optional expectation in `text-3`, and elapsed seconds in mono.
- Say what is being made ("Writing 10 lines for the afternoon crash angle"), not "Loading" or "Please wait".
- Jobs list: one row per job with a spinner while it runs, a lime dot when done and a `danger-fill` dot when failed, plus a Tag on the right.
- The spinner is the only spinning element. Under reduced motion it stops and the text carries the state.
- Replaces `Waiting`, `JobsIndicator`, `JobRow`, `Spinner` and the 200-odd inline cyan `Loader2` icons.
