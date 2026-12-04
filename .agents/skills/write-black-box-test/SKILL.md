---
name: write-black-box-test
description: Protect a stable user workflow with implementation-independent black box E2E tests in testing/e2e/, using shared page objects and the project fixture adapter. Use when adding black box coverage for a stable feature, or when updating or repairing a black box scenario.
---

# Write a black box test

Read `docs/agents/testing.md` ("Black box tests") before you start. Black box
tests are decoupled from internal code so a project can be refactored or
rewritten against the suite. New workflows live in `testing/e2e/scenarios/`,
their shared page objects live in `testing/e2e/page-objects/`, and prerequisite
setup lives in `testing/e2e/fixtures.ts`. Keep the specialized Playwright
build checks in `client/src/features/core/tests/browser/`, and do not repeat
their cases in a scenario. The root `e2e.config.ts` forwards to
`testing/e2e/e2e.config.ts`.

## Define the user-visible specification

Write the specification of the workflow in plain words from the user's view,
not from the code. Cover:

- The main success path, including reload or reopen when persistence is part of
  the contract.
- Each user-visible input rule, using one representative value per equivalence
  group plus boundary edges (for example, 7 and 8 characters for an 8-character
  minimum).
- Each user-facing failure: invalid input, missing session, refused access, and
  connection failure with recovery.

Leave non-deterministic timing races (such as a second click mid-request) and
redundant permutations to integration or unit tests. Ask the person to confirm
any product rule that is unclear, without asking for a second opt-in on a
functional bug fix.

## Build page objects and fixtures

1. **Reuse or add shared page objects under `testing/e2e/page-objects/`.**
   - Each screen gets one `*-page-object.ts` file, reused across every scenario
     that visits that screen. Shared chrome such as the header or sidebar gets
     its own page object (for example, `app-shell-page-object.ts`).
   - Find controls only by accessible role, label, or text. Never use CSS,
     XPath, or test IDs. When a control lacks an accessible name, add one in
     the component.
   - Expose user-goal methods (such as `signIn()`) and named `Locator` getters.
     Page objects never call `expect`.
2. **Isolate prerequisite setup in `testing/e2e/fixtures.ts`.**
   - Call `resetApp(app, browser)` in `beforeEach` so every test starts from a
     clean database copy and cleared cookies.
   - Put authentication or unrelated data seeding behind domain helper methods
     in `testing/e2e/fixtures.ts`. Scenarios never import `server/`, `client/`,
     `common/`, or `server/testing`, and never call `fetch()` directly.
   - Setup must never perform the tested action or create its expected result.

## Write the scenarios and update the manifest

1. Write `<workflow>.e2e.ts` under `testing/e2e/scenarios/`. Call page object
   steps and assert on page object locators with `expect`. Never query raw
   elements directly in a scenario file.
2. Check the destination page before checking that an old element disappeared.
   Wait for an observable condition, never `waitForTimeout`. Keep actions and
   assertions deterministic, with no hardcoded calendar dates unless the clock
   is fixed.
   The E2E engine does not read the value of a password field, so check the
   outcome of the next step instead. For a lost connection, use `goOffline()`
   and `goOnline()` from `testing/e2e/fixtures.ts`.
3. Update `testing/e2e/black-box-coverage.json` under the feature's `workflows`
   object to mark each covered workflow `covered` with its
   `testing/e2e/scenarios/*.e2e.ts` file paths, and close any beads issue that
   tracked missing black box coverage for that workflow.

## Verify

Run `pnpm run check` to validate lint rules and
`testing/e2e/black-box-coverage.json`. Local `test:e2e` runs stay optional
rather than a development, PR, or sync prerequisite; when a local E2E browser
is available and you want local verification, you can also run the scenario you
changed (or the full `pnpm run test:e2e` suite):

```sh
pnpm run check
pnpm run test:e2e testing/e2e/scenarios/<workflow>.e2e.ts
pnpm run test:e2e:mutate testing/e2e/scenarios/<workflow>.e2e.ts --find '.toContainText(value)' --replace '.toContainText("wrong")'
```

For a functional bug fix that needs remote historical and mutation proof,
publish the branch and dispatch `e2e-proof.yml` as `docs/agents/ci.md`
("Focused regression proof") describes. The recurring full suite runs on
Railway on the schedule of `.github/workflows/black-box-schedule.yml`, and on
manual dispatch.
