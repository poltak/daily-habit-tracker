---
name: add-feature
description: Add a new feature to the application, with its table, backend Storage, Logic, and routes, its frontend Logic and page, and their tests. Use when asked to add a feature, a new page that stores data, or a new resource with its own table and API routes.
---

# Add a feature

A feature has its own directory in each workspace that it needs:
`server/src/features/<feature>/` and `client/src/features/<feature>/`. The
model feature is the model for every step, and `docs/agents/README.md` says
where to find it. Read `docs/agents/code-architecture.md` and
`docs/agents/testing.md` before you start. This skill is the order of work and the list of files that every
feature must be added to.

## Workflow

1. Name the feature in kebab-case, such as `reading-lists`. Its key in the
   Storage, Logic, and API collections is the camelCase form.
2. Create the table, if the feature stores data.
   - Run `pnpm run db:migration:create create-<table>`.
   - Write the `create table` statement with the three standard columns, and
     the `updated_at` trigger. Copy both from `database.md` (Database
     schema). The migration has the snake_case names of the database, and the
     table type has the camelCase names.
   - Declare the table type in `server/src/features/<feature>/storage/types.ts`.
     Extend `BaseTable`.
   - Add the feature's tables to `DatabaseSchema` in
     `server/src/features/core/database/database.ts`.
3. Write the backend Storage class in `storage/<feature>-storage.ts`. Limit
   each query to the records that the user can read.
4. Write the backend Logic class in `logic/<feature>-logic.ts`. An operation
   with several writes runs them as `database.md` (Transactions) says.
5. Write the routes in `handlers/<feature>-handlers.ts`. Validate each input
   with `validator()`.
6. Add the feature to the backend composition. All three are necessary:
   - `server/src/features/core/types.ts`: the Storage and Logic collections.
   - `server/src/features/core/compose-app.ts`: `createStorage`, and the
     `logic` object.
   - `server/src/features/core/server/http-app.ts`: the route, in
     `createBusinessHttpApp` so that it is behind the session gate. For a
     route with no session, read
     [route classes](../../../docs/agents/recipes/route-classes.md) first.
7. Run `pnpm --filter server... run build`. The frontend takes the API types
   from the build.
8. Write the UI Logic class in `client/src/features/<feature>/ui/`. Select
   non-black-box tests by the risk rubric in `docs/agents/testing.md`. Use UI
   Logic integration (`write-integration-test` with `setupLogicTest`) as the
   default for UI-driven behavior, and pure unit tests for stateless helpers.
   No file-pairing or code-coverage quota requires a test beside every class.
9. Write the page component, and add its route and its navigation link in
   `client/src/features/core/ui/routes.tsx`.
10. Give the feature a global plugin. Lint stops each API call outside a
    `*-global-plugin.ts`. Follow the `notes` feature, and read
    `docs/agents/ui-server-data.md`:
    - Write `ui/<feature>-global-plugin.ts` with a `CachedLoad` for each kind
      of data. It loads nothing in `onInitialize()`, and its data field is
      `null` until the first load.
    - Add it to `client/src/features/core/ui/global-plugins.ts`.
    - Export the type of its reader from the feature's `types.ts`.
    - Give the reader to the page's Logic in `deps`, with
      `useGlobalReader("<feature>")`. The page's Logic keeps only form, draft,
      and write-task state, and holds and ensures its keys on the reader.
    - Give each write route the `returnsChanges` middleware, and add the
      feature's kind of entity to `server/src/features/core/server/api-changes.ts`.
      A write that changes no cached data goes in `noCacheRoutes` of
      `lint.project.json`, with the reason. The route contract test fails for
      a write route that has neither.
    - A Logic that loads its own data needs one of three reasons: the data
      belongs to one short task, it is too large to keep, or it changes faster
      than a cache can follow. Say which in a comment, and add its file to
      `localLoads` of `lint.project.json`, with the reason.
11. If the feature has a frontend Storage or Service class, add it to
    `client/src/features/core/types.ts`, and construct it in
    `core/live/index.ts` and in `core/tests/index.ts`.
12. Update `testing/e2e/black-box-coverage.json` for the new user-facing
    feature. Ask the person to name the feature's user-facing workflows and
    whether each one is stable:
    - If stable, write black box tests with `write-black-box-test` and record
      each workflow as `covered` under the feature's `workflows` object.
    - If still changing (or if workflows are not signed off yet), file a beads
      issue to add black box tests later and record the feature or workflow as
      `unstable` with that issue ID so it stays in coverage warnings.
13. Run the local checks and focused regressions for the changed behavior:
    ```sh
    pnpm run check
    ```
    Pull request CI runs the browser build checks and live-start check on
    Railway. The full black box suite runs on the schedule of
    `.github/workflows/black-box-schedule.yml`. Do not require a full local
    browser run.

## Gotchas

- A new external system needs a Service, not a call from Logic. Add its
  interface to the Service collection in `core/types.ts`, and construct the
  live implementation in `core/live/index.ts`. Test the provider adapter with
  `createExternalHttpReplay` and real redacted captures following
  `docs/agents/testing.md`; the test composition root may supply a fake
  external provider for app business-logic tests.
- `database-schema.test.ts` fails when a new table lacks a standard column or
  the trigger. Its message names what is missing.
- A table that only gets new records has no `updatedAt`. Extend
  `AppendOnlyTable`, and add the table's name to `APPEND_ONLY_TABLES`.
- Lint rejects a class in the wrong directory, a Logic that imports another
  feature, and a class that a composition file did not construct. Read the
  message: it cites the rule in `code-architecture.md`.
- Do not edit `server/src/features/core/database/migrations.ts`. The
  migration command writes it.
- Keep `testing/e2e/black-box-coverage.json` valid. Missing or `unstable`
  features trigger non-blocking CI warnings and a sticky PR comment so gaps
  stay visible without blocking iteration.
