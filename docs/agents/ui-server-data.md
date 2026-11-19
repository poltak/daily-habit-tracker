# Server data in UI Logic

This document is a part of [UI Logic in React](ui-logic.md). Read
[Global UI state](ui-logic.md#global-ui-state) first.

## Server data in global plugins

A global data plugin follows these rules:

- It loads nothing in `onInitialize()`. A page calls `ensure…()` on the reader,
  such as `ensureNotes()`. Data that no page asks for is never fetched, and
  the app start sends no requests for it.
- The data field is `null` until the first load ends. A page shows the spinner
  only while the field is `null`. On a later visit the page shows the cached
  data at once, and the plugin reloads it in the background.
- A form that changes a record waits for a new load of that record before it
  starts, so that a save does not overwrite a change from another device. When
  the server answers that the record does not exist, the plugin removes it from
  state and calls `forget()` on its `CachedLoad`.
- `CachedLoad` in `features/core/logic/cached-load.ts` holds all cache and
  concurrency logic for one kind of data. `ensure(key)` starts a load and
  keeps the value that the state holds while the load runs. `invalidate()`
  reloads each key that was loaded, and a load that a write overtook fetches
  again before it stores, so an old response never replaces a new one.
  `reset()` forgets what was loaded and stops the fetch that runs. A plugin has
  one `CachedLoad` for each kind of data, such as a list, or a record that a
  page opens by ID.
- It reloads on writes. The API client sends `{ method, path }` on
  `apiWriteEvents` after each successful request that is not a GET, HEAD, or
  OPTIONS request. `apiWriteEvents` is an app-wide listen-only channel on the
  App, like `apiAccessEvents`. The plugin listens in `onInitialize()` and calls
  `invalidate()` for each write to its paths. The writes of every Logic then
  reach the cache, with no event from the Logic that wrote.

The global plugin of [the model feature](README.md#the-model-feature) is the
model. The page Logic classes of that feature keep only the form, the draft,
and the state of the write tasks, and get the reader in `deps`.

## Where server data lives

Server data that a screen loads lives in a global plugin of its feature. A
local Logic loads server data itself only when the data belongs to one short
task (such as an export or a preview), is too large to keep (such as PDF pages
or audio), or changes faster than a cache can follow (such as a live
transcript). The Logic then says which in a comment. Interaction state stays in
the local Logic: form fields, open flags, selections, and the state of write
tasks.

Interaction state stays in a local Logic for these reasons:

- Each visit starts with a fresh state. A form that the user left does not come
  back with old text.
- Each copy of a component has its own instance. Two open forms do not share
  fields.
- The Logic gets inputs from the render, such as a record ID or the first value
  of a field.
- Nothing loads at app start, and the Logic does not exist until its screen
  renders.
- The Logic cancels its work when the screen unmounts, through its `signal`.
