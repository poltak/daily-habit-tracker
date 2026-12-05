# Error tracking

The frontend has one capture channel at `app.services.errorCapture`. It sends
each report to a stock coss toast and to the signed-in user's history. It does
not change `Logic` or `useLogic`.

```ts
await services.errorCapture.capture({
  level: "error",
  key: "export:report",
  title: "The export failed",
  message: "The server could not make the file. Try again.",
  source: "frontend",
  path: "/reports",
  details: { requestId },
  retry: () => runExport(),
});
```

`level` is `info`, `warning`, or `error`. The history shows these levels with
the stock Badge variants `success`, `warning`, and `destructive`. `source` is
`frontend` or `backend`. `path`, `details`, and `retry` are optional. Use JSON
values in `details`. Never put passwords, session tokens, or credentials there.

A key must name an operation on a route pattern. It must not contain a record id or a feature-specific path.

In a Logic that renders on more than one route, take the frontend route pattern for the `key` from the router match, as `routes.tsx` does with `matchRoutes` for `render:` keys. Do not write the pattern as a fixed string.

Use one stable `key` for one operation on one route pattern. A later capture with the
same key updates the open row's message, level, details, last-seen time, and
count. It updates the same toast ID and restarts its stock timeout. A capture
after resolution or dismissal starts a new row. The history keeps both rows.

After the operation succeeds, call:

```ts
await services.errorCapture.resolve("export:report");
```

`listen(listener)` subscribes to capture and resolution events. It returns an
unsubscribe function. The service carries events; `ErrorsLogic` owns the list,
pending writes, retries, and toast behavior. Capture and resolution return
promises so callers and tests can wait for a send attempt. A failed history
send does not throw into the caller or produce another report.

Keys from all sources are limited to 500 characters at capture and resolution.
A history report rejected with a 4xx response leaves the send queue so later
changes can continue. A failed dismissal restores the row at its place and shows a live toast that
names the error. It needs a new dismissal attempt. Failures of history writes, other than network failures,
show a live toast only. They do not add a history row or change the open count.

## Automatic capture

Automatic request captures cover network failures and 5xx responses. They use a title in plain words and put the method and path in `details`. A 4xx response does not make an automatic capture; the Logic that expects no 4xx calls capture itself.

- A successful request resolves a known open error for its method and route pattern.
  The request does not wait for the history update.
  Aborted requests do not create reports. The history routes never capture
  their own failures, which prevents a send loop.
- `ErrorBoundary` captures rendering failures, including the stack and the
  component stack. Its Try again action starts the failed tree again. Navigation
  removes that retry callback and leaves the history row open.
- `BrowserErrorCaptureService` listens for window errors and unhandled promise
  rejections. The live composition starts it once for the browser session.
- The code that runs a Logic task reports a failure through
  `capture()` and reports success through `resolve()`. Do this at the caller,
  not in the base Logic or the hook. Do not report the same failed request a
  second time. If the Logic reports a request failure, pass
  `{ init: { capture: false } }` as the request options. This turns off
  automatic capture and resolution for that request. Use
  `isReportableApiFailure` from `features/api/client/api-client` before capture.
  It reports network failures and 5xx responses, and excludes aborted requests.
  Expected 4xx refusals, such as validation, not found, and conflict, keep
  their field or form error without a toast or history row. Rethrow the
  failure so `executeTask` sets that error. The Logic must call
  `resolve(operationKey)` after success. Other calls keep automatic capture.
  The client removes `capture` before it calls the transport.
- `AuthGlobalPlugin.checkSession()` turns off automatic capture while signed out.
  The session gate shows a failed initial check on the page. When a signed-in
  user refreshes the session, the request keeps automatic capture and
  resolution, because the session gate keeps the current page open.

A failed [optimistic save](optimistic-ui.md) must correct its UI state. Call
`capture()` only when `isReportableApiFailure(failure)` returns `true`.
Call `resolve(key)` after the same save succeeds. The short code example in
[optimistic UI](optimistic-ui.md#example) shows the request option and the
operation key.

The API client includes the status, error code, and request ID in a response
failure's details. It stores the path without the query string. It never
captures the request body, headers, credentials, or a full URL.

## Sidebar and list

Keep `ErrorTrackingProvider` above the app error boundary and below the toast
provider. It takes the current session's `userId`, or `null` for a visitor.
The provider replaces its Logic when the user changes. Cleanup removes its
listener and closes its toasts. Visitor reports appear as toasts but do not
enter another user's stored history.

A project adds this one line inside its stock coss sidebar:

```tsx
<ErrorsSidebarEntry />
```

Import it from
`features/core/ui/registry/errors/errors-sidebar-entry`. It shows a warning
icon and the number of open records. It opens a stock coss Sheet on phones and
desktop. The Sheet has level, state, and last-seen time filters, expandable
debug details, and Dismiss and Retry actions when available. A retry callback
exists only in the current browser session; the server never stores functions.
The component library shows `ErrorHistory` with fake records for all levels.
Both parts are in `registry.json`.

`ErrorHistory` has no heading. A caller can put it in a `Frame` with a
`FrameHeader` and `FrameTitle`. Set `emptyState="compact"` to show one muted line, with no card, when no rows show. With no errors, it also hides the filters. When filters hide all rows, the filters stay and the line says 'No errors match these filters'.

ErrorsLogic keeps a local display ID when the server assigns the stored ID.
ErrorHistory uses it as the row key so a send does not replace a focused control.

## Storage and privacy

`tracked_error` has one owner per row. All read and write queries include the
authenticated user's ID. A partial unique index permits only one open row for
each user and key. An atomic upsert increments repeat counts. The row has
first- and last-seen times, resolution and dismissal times, JSON debug details,
and the standard creation and update columns and update trigger.

Messages and debug details can contain private data. Only the owning user can
read them. They stay on the application's server and never go to an outside
error service. The API responses use the same private, no-cache headers as
other signed-in data. An account deletion removes its error history.

An offline report stays in memory. When the browser reports that the connection
has returned, the list sends the pending changes again. A network failure adds
no history-save toast. Other history API failures show a toast with Retry history.
A later capture, resolution, or list reload also sends pending changes. Closing the browser discards reports that the server has
not received. A project that needs durable offline delivery must choose its
own local retention and privacy rules.

The template has no scheduled job mechanism. Retention is a project choice.
A project can add a scheduled deletion of resolved or dismissed rows whose
closing time is more than 90 days old. Keep open rows until the work resolves,
the user dismisses them, or the account is deleted.
