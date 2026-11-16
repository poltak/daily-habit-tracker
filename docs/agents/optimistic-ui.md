# Optimistic UI

A user action changes UI state at once. The business work runs after the state
change. Do not make the user wait for a request or background processing.

- Use `executeTask` to track async work and prevent duplicate submissions.
  Change state inside its callback, before the first request.
- Keep optimistic state until a response requires a correction. Use values
  from the backend when it supplies an ID, revision, or normalized value.
- On failure, restore or correct only the affected state. Do not overwrite
  unrelated changes made while the request ran. After partial success, preserve
  work that the backend has completed.
- Show each failure to the user at the place of the change. Say what failed
  and how the user can try again. Do not leave rejected async work unhandled.
  A future template error tracking feature will receive these failures.
- Keep failed input when the user needs it to retry. A project can add durable
  pending work through its Storage. Do not retry a refused change without a
  correction.
- Test state and database rows before, during, and after success and failure.
  Hold a request to prove that state changes before the response.

## Example

For a row deletion, save the row and its position, then remove it from UI
state. Send the delete request inside `executeTask`. If the request fails,
put that row back without replacing the other rows. Show the task error beside
the list, with a retry when it is safe. If the delete succeeds but later cleanup
fails, keep the row removed and show the cleanup error.

Each action decides what it can correct. This is a pattern, not a required
helper. The Logic base class and `useLogic` do not change. The future error
tracking feature, with a stored history, needs a separate PR and data model
approval.
