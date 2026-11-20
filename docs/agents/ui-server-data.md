# Server data in UI Logic

This document is a part of [UI Logic in React](ui-logic.md). Read
[Global UI state](ui-logic.md#global-ui-state) first.

## Server data in global plugins

A global data plugin follows these rules:

- It loads nothing in `onInitialize()`. A page holds the key that it shows and
  calls `ensure…()` on the reader, such as `holdNotes()` and `ensureNotes()`
  in `onInitialize()`, with the release function from the hold given to
  `registerCleanup()`. Data that no page asks for is never fetched, and the
  app start sends no requests for it.
- The data field is `null` until the first load ends. A page shows the spinner
  only while the key has no data. An empty cached list is data: keep `null`
  for "not loaded", and show the empty text for `[]`. On a later visit the
  page shows the cached data at once.
- A plugin that loads data for each key keeps the load state and the error for
  each key, such as `loadErrorByPatientId`. A kept page shows only the state
  of its own key.
- A page that shows cached data while it loads again shows a failed load as an
  inline alert with a retry action, above the data that it keeps.
- `CachedLoad` in `features/core/logic/cached-load.ts` holds all cache and
  concurrency logic for one kind of data. A plugin has one `CachedLoad` for
  each kind of data, such as a list, or a record that a page opens by ID.
  - `hold(key)` gives a release function. A key that a Logic holds is fresh
    after its load, and `ensure(key)` loads it no more: the change envelopes
    of the writes keep it current. A Logic of a hidden route still holds its
    keys.
  - A key that no Logic holds is stale. The next `ensure(key)` loads it again
    in the background, and the value stays in state while the load runs.
  - With `limit`, at most that many keys stay loaded. After a load, the least
    recently used key that no Logic holds is evicted, and `evict` removes it
    from the state. The cache is in memory only. Never put cached server data
    in browser storage, because it can hold private data.
  - `refresh(key)` loads a fresh key again. A form that changes a record uses
    it, so that a save does not overwrite a change from another device. When
    the server answers that the record does not exist, the plugin removes it
    from state and calls `forget()`.
  - `writeMerged()` makes a load that runs during a write fetch again before
    it stores, so an old response never replaces the merged changes.
    `reset()` forgets what was loaded and stops the fetch that runs.
- Each write to the cache goes through `keepUnchanged`, `mergeById` or
  `removeIds` in `features/core/logic/keep-unchanged.ts`. Where the old value
  and the new value are equal, at any depth, the old object stays. A list
  entry with an `id` matches the old entry with the same `id`, wherever it
  was. Tracked state compares by identity, so a component that read an entity
  that did not change does not render again.

## The shape of a cache

Keep the server data of a plugin normalized, by ID:

- One map for each kind of entity, named `<entities>ById`, such as
  `itemsById`.
- One record for each key that a page loads, with the IDs of its entities and
  the values that belong to the key, such as
  `{ patient, itemIds, historyLineIds }`.
- A list reads only the ID list, and renders one row for each ID with the ID as
  its prop. Each row reads its own entity with `useGlobalPlugin`. A change of
  one entity then renders only its own row.
- A component never reads a whole map, such as with `Object.values(itemsById)`.
  Each write to the cache would then render the component again. In a
  production app made from this template, that rendered a whole page for each
  cache write. The lint rule `architecture/cache-map-reads` stops it.

## Writes return their changes

Writes return their changes. Do not refetch after a write.

- A write route that changes data that a client caches returns a change
  envelope: `{ result, changes }`. It has the `returnsChanges` middleware, and
  builds the body with `respondWithChanges(context, result, changes)` from
  `backend/src/features/core/handlers/change-envelope.ts`. A marked route that
  answers a success with no `changes` fails with a 500.
- `changes` has one entry for each kind of entity in `ApiChanges`, in
  `backend/src/features/core/server/api-changes.ts`. A feature with a cache
  adds its kind there, usually as `EntityChanges<Entity>`: whole entities to
  `upsert`, and IDs to `remove`. Give each entity whole, from the same code as
  the read route that gives it. The server computes the derived values, and
  the client computes none of them again.
- The API client sends `changes` on `apiChangeEvents`, an app-wide listen-only
  channel on the App, before the caller reads the response. Each global plugin
  listens in `onInitialize()` and merges its own kinds. The event has the time
  when the request started, and a plugin ignores the changes of a request that
  started before its last reset. A later server push sends the same envelope on
  the same channel.
- A write that changes no cached data, such as a sign-in or an upload of audio
  parts, goes in the no-cache list with the reason: `noCacheRoutes` in
  `lint.project.json`, beside the template's list in
  `lint/api-route-lists.json`.
- The route contract test, `core/tests/api-change-routes.test.ts`, fails for
  each write route that has no `returnsChanges` and is not in the no-cache
  list. The integration tests of a plugin's write methods check the merged
  state, so each envelope route has a test that fails without its changes.
- Lint makes the rules hard. `architecture/api-writes` stops a `$post`,
  `$put`, `$patch` or `$delete` call outside a `*-global-plugin.ts`, except for
  a route of the no-cache list. `architecture/api-reads` stops a `$get` call
  outside a `*-global-plugin.ts`, except in a file of the local-load list.
  `architecture/removed-names` stops `invalidate()`, the removed
  `apiWriteEvents`, and each name in `removedNames` of `lint.project.json`.

The global plugin of [the model feature](README.md#the-model-feature) is the
model. The page Logic classes of that feature keep only the form, the draft,
and the state of the write tasks, and get the reader in `deps`.

## Where server data lives

Server data that a screen loads lives in a global plugin of its feature. A
local Logic loads server data itself only when the data belongs to one short
task (such as an export or a preview), is too large to keep (such as PDF pages
or audio), or changes faster than a cache can follow (such as a live
transcript). The Logic then says which in a comment, and its file goes in
`localLoads` of `lint.project.json`, with the reason. Interaction state stays
in the local Logic: form fields, open flags, selections, and the state of
write tasks.

Interaction state stays in a local Logic for these reasons:

- A page that `KeepAliveOutlet` does not keep starts with a fresh state. A
  form that the user left and that the outlet dropped does not come back with
  old text.
- Each copy of a component has its own instance. Two open forms do not share
  fields.
- The Logic gets inputs from the render, such as a record ID or the first value
  of a field.
- Nothing loads at app start, and the Logic does not exist until its screen
  renders.
- The Logic cancels its work when the screen unmounts, through its `signal`.
