---
name: write-integration-test
description: Protect cross-layer outcomes through real UI Logic, API, or backend entries with isolated application fixtures. Use for integration regressions and persistence or authorization behavior. Use a pure unit instead when the invariant needs no application.
---

# Write an integration test

Read `docs/agents/testing.md` before editing a test. It owns the risk rubric,
bug-fix trigger, outcome assertions, setup rules, replay boundary, and proof
requirements. Read the applicable existing fixture usage, not all product tests.

## Choose the entry and outcome

Name the plausible failure and the outcome that would expose it. Use a pure
unit test if the invariant is stateless and needs no application. Otherwise
reuse the real application:

- UI Logic integration (`setupLogicTest` in
  `client/src/features/core/tests/full-application.ts`) is the default for any
  behavior reached through the UI. Do not bypass UI Logic with a backend entry
  test when a UI Logic path exists.
- Cross-layer HTTP or backend-only cases (`createFullApplication` or
  `createTestBackend` from `server/testing`) are only for paths with no UI
  Logic entry point: HTTP middleware contracts, schema checks, operator
  commands, background workers, server-only pipelines, or crafted HTTP
  authorization requests the UI cannot construct.

Inspect the model feature named in `docs/agents/README.md` only when its path
matches the case. Keep an existing useful test rather than adding another
layer for the same defect. There is no required test file per class or method.

## Build the focused regression

Seed unrelated prerequisites through APIs or trusted fixtures. Do not create
the expected result in setup. Keep handlers, Logic, internal parsing, Storage,
and events real. Provider adapter tests run the real adapter with
`createExternalHttpReplay` and real redacted captures; app business-logic tests
may use a fake external provider from the test composition root (such as
`FakeAIService`) and deterministic runtime controls as the testing policy
permits.

Invoke the operation through the selected entry. Assert the relevant persisted
records, relationships, events, projection, refusal, or recovery. Read the
database directly, independently of production Storage. Assert intermediate
state only when timing or optimism is part of the defect. Add only the failure
cases needed by the identified risk.

Use `transport.holdNextRequest()` or `holdNextResponse()` for an in-flight
condition, and await `reached` before checking it. Release the hold before
awaiting the operation. Pass global plugin readers in deps. Let app fixtures
own cleanup; direct backend callers register `onTestFinished` to close theirs.

## Establish proof

For a functional fix, show the relevant assertion failing before the change
and passing after it. Check its sensitivity with a bounded wrong expectation.
Keep those facts distinct. Missing captures or failed startup/setup do not
prove the bug. Report blocked reproduction rather than substituting success.

Run the affected file, not the whole suite. The root command rebuilds backend
and common before app tests:

```sh
pnpm run test:feature src/features/<feature>/<file>.test.ts
```

New database-free tests use `*.unit.test.ts` in the `unit` project. Never load
app fixtures there. Recurring full E2E proof belongs to CI through
`test:e2e:proof`, not a local `test:e2e` prerequisite. Follow task-specific
validation timing if another agent owns final execution.

Report the protected risk, entry, commands, before/after results, and unverified
conditions. Explain a test exclusion by risk and existing protection, not LOC.
