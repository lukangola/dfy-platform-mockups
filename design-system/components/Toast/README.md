Short messages about something that just happened: a toast for events, an error row for problems inside a form.

- Toast: `surface-raised`, 1px `line`, `radius-md`, `shadow-float`, bottom-right. A lime dot for success or a `danger-fill` dot for failure, a weight-500 title, one line of `text-2`, and at most one small action.
- Error row: sits inline above the control it concerns, with a 1px `danger` border and `danger` text. No filled red background.
- Say what happened and what to do next. Success toasts leave after about five seconds; failures stay until dismissed.
- Never use a toast for something the person must act on later; put that on the screen.
- Replaces the default sonner styling, `ErrorRow` and `FormError` (rose fill and border).
