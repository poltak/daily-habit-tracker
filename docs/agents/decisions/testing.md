# Testing decisions

The policy is in [testing](../testing.md). These decisions explain the boundaries.

- For non-black-box tests, select tests by meaningful failure risk and match
  the layer to our architecture. Pure stateless invariants use unit tests with
  no app startup. Any behavior reached through the UI defaults to UI Logic
  integration (`setupLogicTest`), which runs in-process at the same speed as
  `createTestBackend` while exercising the API client, global plugins,
  handlers, Logic, and database together. Backend/HTTP entry tests stay
  limited to paths with no UI Logic entry point (HTTP middleware contracts,
  schema checks, operator scripts, background workers, and crafted HTTP
  authorization requests).
- Black box tests are decoupled from risk-only selection and aim for 100%
  coverage of stable user-facing features. The main goal is to support a
  complete rewrite or refactor of a project against its black box suite
  without rewriting the tests. Because black box scenarios are not coupled to
  internal architecture, covering every user-visible rule (main path, reload
  persistence, input boundaries, and user-facing failures) makes a rewrite
  verifiable.
- Stability and workflow scope are human product decisions, so black box
  coverage is tracked by named workflow in the project-owned manifest
  `testing/e2e/black-box-coverage.json` rather than enforced as a hard CI
  failure on unstable work. `check:black-box-coverage` fails only on an
  invalid manifest or broken scenario path, while missing features and
  `unstable` workflows emit prominent CI warnings and sticky PR alerts so
  coverage gaps stay visible without slowing rapid iteration.
- The template removed its old Playwright black box specs, their mutation
  script, and the `legacy` status of the manifest. Each workflow that they
  covered now has a scenario in `testing/e2e/scenarios/`. Two suites of the
  same workflows doubled the upkeep, and a `legacy` entry counted a spec that
  a rewrite could break as coverage. A project can keep its own old specs
  outside the manifest. They then count for nothing in the coverage.
- The template owns the suite (`black-box-suite.yml`, a reusable workflow),
  and each project owns its schedule (`black-box-schedule.yml`). A project can
  change when the suite runs, or stop the scheduled runs, without a change to
  a file from the template. The template runs the suite two days a week to
  limit its CI minutes, and `start-project` gives a new project a daily run.
- File pairing and numeric code-coverage quotas for unit and integration tests
  reward execution without useful assertions. Keep Vitest coverage reports as
  diagnostic information. Preserve existing useful tests, but require no unit
  or integration test for trivial forwarding already protected by its caller.
  Risk, not line count, decides whether an exclusion is sound.
- Functional bug fixes include focused regression work without another opt-in.
  Question-only requests stay read-only. Cosmetic-only changes use visual
  checks. Unavailable reproduction remains an explicit blocker.
- Integration tests retain real application internals. Substitution inside
  Logic, internal parsing, persistence, or events could hide the failure of the
  path the test claims to protect. Provider adapter tests use external raw HTTP
  replay with real redacted captures to verify the wire contract, while app
  business-logic tests may use a fake external provider from the test
  composition root (such as `FakeAIService`) alongside deterministic runtime
  controls so prompt edits do not break unrelated feature tests.
- External replay matches ordered requests and keeps capture provenance and
  redactions. Missing or unused captures fail, and there is no live fallback.
  Eval-level `ReplayAIService` output substitution does not meet the provider
  adapter replay contract. A capture checks recorded behavior, not the current
  provider.
- Assert relevant records, relationships, durable events, projections, and
  recovery. Full-state snapshots and intermediate task states need a contract
  reason. Direct database reads check production Storage independently.
- Programmatic prerequisites avoid repeating unrelated UI paths. Setup cannot
  perform the tested action or manufacture its outcome. E2E still performs
  that action through the actual client.
- Real-app integration runs in one process through the real API client and
  HTTP handlers. It needs no listening server, while validation, auth,
  delegation, error mapping, and database behavior still run.
- App tests own their application and isolated database. A migrated PGlite
  snapshot avoids repeating schema setup and password hashing. A second
  snapshot includes the owner session. Projects supply their own engine and
  composition without changing the shared fixture lifecycle.
- The Vitest `unit` project has no database global setup. The `application`
  project retains snapshots and existing tests. Both run on Node unless the
  behavior requires a DOM or another runtime. Another backend host uses the
  same outcome rules and equivalent isolation.
- App fixture cleanup uses `onTestFinished` in reverse registration order, so
  Logic stops before its database closes. App tests run serially within a
  file; separate files can run in parallel without sharing data.
- React-only infrastructure, such as `useLogic` lifecycle and
  `KeepAliveOutlet`, retains rendered checks. Product behavior belongs in
  Logic or client E2E rather than another rendered component test.
- Official `e2e` engines own new web and optional native scenarios. Keep
  scenarios decoupled from implementation: isolate all prerequisite setup
  behind the single project-owned adapter `testing/e2e/fixtures.ts`, require
  one shared page object per screen under `testing/e2e/page-objects/`, reset
  the database before each test via `POST /__e2e/reset` in
  `testing/e2e/start-app.ts`, and enforce these boundaries with lint. Keep
  specialized browser build checks for distinct risks, including built assets,
  cross-origin cookies, route loading, and error boundaries.
- The full E2E black box suite runs on Railway CI on a schedule and stays
  optional locally, while the PR local loop mirrors `ci.yml` through shared
  input hashes in `scripts/ci-inputs.ts` before pushing. `pr:ready draft`,
  `pr:ship`, and `pr:push` run `ci:checks` or `ci:checks:fast`, plus
  `test:app`, `test:browser --forbid-only`, and `test:live-start` only when
  their job input hash differs from `origin/main` and from earlier passed
  hashes in `.git/pr-ready.json`, plus an optional `ci:local:project` script.
  `check:app-test-inputs` verifies that no Vitest test loads an excluded `.tsx`,
  `.css`, screen-capture, or browser-test file at runtime. The project's
  `.github/workflows/black-box-schedule.yml` runs the full black box suite of
  `.github/workflows/black-box-suite.yml` on its schedule and on manual
  dispatch on Railway (read-only), with a GitHub runner follow-up job that
  opens or updates one tracking issue (with an agent fix prompt) on failure and
  closes it on recovery. Ready pull requests run `Checks` plus any uncached
  `Script tests`, `Tests` shards, browser checks, and live-start checks in CI
  as the merge gate; draft pull requests run no CI. Pending evidence cannot
  pass.
- Assertion mutation checks whether the assertion can reject a wrong result.
  It is separate from historical base/head proof. Startup, setup, device, and
  assertion failures have different meanings and must not all count as
  reproduction. Native proof requires an actual app and device.
- Test data and cleanup stay run-scoped. No production resources, global
  database wipe, or private credentials on shared runners. The live start
  check retains its narrow nonproduction startup and connection contract.
- Shared policy and runner mechanics belong to the template. Application
  composition, provider captures, database provisioning, and native targets
  remain project-owned. Missing infrastructure blocks its required proof.
