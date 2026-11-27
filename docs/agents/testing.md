# Testing

Read this before writing or changing a test. Use `write-integration-test` for
cross-layer behavior and `write-black-box-test` for black box client workflows.
Unit, backend entry, and integration tests follow risk-based selection with no
file or code-coverage quota. Black box tests follow a separate full
stable-feature coverage policy so a project can be rewritten safely against
its black box suite.

## Choose the test by risk

For non-black-box tests, name the plausible defect, the outcome it breaks, and
the coverage gap. Match the layer to our architecture:

- **Pure unit test (`*.unit.test.ts` or `*.unit.test.tsx` in Vitest `unit`):**
  stateless parsing, normalization, formatting, validation math, or ordering
  that needs no app or database.
- **UI Logic integration (`setupLogicTest`, default for UI behavior):** any
  behavior reached through the UI. Keep the API client, global plugins, routes,
  validation, Logic, adapters, Storage, and events real. `setupLogicTest` runs
  in-process on the same PGlite snapshot as `createTestBackend`, so never drop
  to a backend entry test merely to skip UI Logic when a UI Logic path exists.
- **Backend or HTTP entry (`createFullApplication` or `createTestBackend`):**
  only paths with no UI Logic entry point (HTTP middleware contracts, database
  schema checks, CLI/operator commands, background workers, server-only
  pipelines, or crafted HTTP authorization requests the UI cannot send). Keep
  dependencies real against the isolated test database.

Black box E2E tests are decoupled from this rule. See
[Black box tests](#black-box-tests).

Do not add tests that restate a type, a constant, an implementation, or a
mock-call sequence. Trivial forwarding needs no dedicated test when a caller
already protects its outcome. Explain exclusions by risk and existing
protection, not line count. A small access decision or persistence operation
can need a regression. Cosmetic-only work uses visual checks.

Keep useful tests. No rule requires a sibling test for every source file,
success/failure twins for every method, or the same behavior at every layer.
Put focused tests beside the code or in the existing cross-feature fixture
area. Keep the architecture rules in `code-architecture.md`.

## Functional bug fixes

A request to fix a functional bug includes a focused regression. Do not ask
for a second testing opt-in. A question alone permits read-only explanation or
diagnosis, not edits or mutating commands.

1. Reproduce the reported failure at the cheapest sufficient layer. Reuse an
   existing case when it already exposes the defect.
2. Add or correct an outcome assertion before the fix. Show that the relevant
   assertion fails for the reported reason, then fix the cause and run that
   case against the change.
3. Check assertion sensitivity. A deliberately wrong expected value or other
   bounded mutation must fail the assertion. This proves the assertion can
   detect a wrong result; it does not prove historical reproduction.
4. Report the command, selection, revisions, observed failure, and final result.
   If the base cannot start, setup fails, a capture is missing, or a device is
   unavailable, report blocked reproduction. None counts as a regression pass.

For E2E, use the same scenario and assertion against separately built base and
head applications with isolated data through `test:e2e:proof`. A base that
cannot boot is blocked, not a historical failure. Keep startup, setup,
assertion, and device failures separate. Run recurring browser proof in CI.
Do not run a full suite or live provider sweep merely to fix one bug.

## Outcomes and setup

Assert the relevant result, such as persisted records and relationships,
durable events, user-visible projections, authorization, or recovery after a
failure. Read database rows with direct queries on `backend.db`, independently
of the Storage code that wrote them. Do not add production Storage methods
only for assertions.

Use partial assertions for the contract. Assert a full state object or an
intermediate task state only when it is part of the failure being protected.
Use held requests when timing, cancellation, optimistic state, or duplicate
submissions matter. Do not require before/during/after checks for every method.
Failure cases check the relevant refusal, error, and side effects. Do not
assume every failed operation leaves all state unchanged; recovery and an
intentional partial result can be the contract.

Create unrelated prerequisites programmatically through APIs or trusted
fixtures. Use trusted backend operations when no route exists. Write rows
directly only for a condition no application operation can produce. Setup
must not perform the tested action or manufacture its expected result. For a
test of signing in, sign in through the client; for a test of editing a note,
the fixture can authenticate and seed that note first.

## Rules

These rules apply to real-app integration, whether it starts at UI Logic, an
API route, or a backend entry. Pure tests do not need the app fixture.

- Use `setupLogicTest` for UI Logic operations. Use `createFullApplication`
  when a cross-layer case needs the app without a separate UI Logic, or
  `createTestBackend` from `server/testing` for backend-only behavior.
- Keep application internals real. Do not replace business Logic, parsing,
  adapters, validation, persistence, or events with mocks or fake returns.
  No `vi.mock`, `vi.spyOn`, or `vi.fn` in real-app integration.
- Substitute only external HTTP/process transport and nondeterministic
  runtime inputs. Keep existing deterministic clock, browser-capability,
  cookie, and transport controls. External parsing and normalization still
  run for real. [External transport replay](#external-transport-replay) gives
  the capture rules.
- Produce failures through real input, access decisions, database conditions,
  or fixture transport controls. Extend the fixture if necessary. Do not hide
  an unavailable dependency behind success, an empty result, or live fallback.
- Each app test owns its application and database. Tests must run alone and
  must not erase another test's data. Never use production resources or weaken
  schema, RLS, or application interfaces for a test.
- The fixture owns cleanup. Use its `onTestFinished` lifecycle for extra
  resources. Do not use `it.concurrent` with app fixtures, because their
  automatic cleanup requires one test at a time within a file.
- Keep component rendering checks for behavior that exists only in React,
  such as `useLogic` lifecycle and `KeepAliveOutlet`. Product behavior belongs
  in Logic or E2E, not a new rendered component test.

## The fixture

`setupLogicTest` in
[`full-application.ts`](../../client/src/features/core/tests/full-application.ts)
constructs the frontend and backend in one process. Requests use the real typed
API client and HTTP application with `Request` and `Response`, without a
listening server. The embedded auth framework runs against a real isolated
PGlite database. A project supplies its own database implementation.

| Field                                                 | Meaning                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| `logic`                                               | The UI Logic, initialized unless `skipInitialization` is true.     |
| `frontend`                                            | The frontend app and deterministic runtime Services.               |
| `frontend.browserStorage`                             | The backing browser storage for direct inspection.                 |
| `backend`                                             | The backend app, including `backend.db`.                           |
| `backend.services.logger`, `frontend.services.logger` | Loggers with captured `entries`.                                   |
| `owner`                                               | The owner account stored before the case starts.                   |
| `global`                                              | The uninitialized `GlobalLogic`; pass plugin readers through deps. |
| `httpApp`                                             | The real HTTP app for route contracts and backend entry cases.     |
| `transport`                                           | The cookie-aware request controls listed below.                    |
| `restartBackend()`                                    | A new backend on the same database for restart behavior.           |

The owner starts signed in unless `authenticated: false`. The snapshot includes
that session and its sign-in rate-limit row. To test a global plugin action,
initialize `global` and invoke the action. A consuming Logic takes
`global.plugins.<name>.reader`, not another Logic instance.

The backend defaults to `accountMode: "singleOwner"`. Use `"openSignUp"` for
behavior that depends on visitors creating accounts. `backendOptions` passes
project-specific inputs accepted by the backend's test composition root.
Do not use it to inject fake internal application behavior.

App fixtures register cleanup with `onTestFinished`, so Logic stops before the
backend closes. Backend-only callers of `createTestBackend` register
`onTestFinished(() => backend.close())` themselves. A restarted backend shares
its original database and is closed by that fixture.

### The project's side of the fixture

`server/src/features/core/tests/api.ts` owns the shared backend lifecycle. It
gets the database, account setup, and test app from the project's
[`core/tests/index.ts`](../../server/src/features/core/tests/index.ts).

| Export                                         | Responsibility                           |
| ---------------------------------------------- | ---------------------------------------- |
| `createDatabase({ snapshot })`                 | Give each test an isolated database.     |
| `createDatabaseSnapshot({ from, prepare })`    | Prepare and snapshot a database.         |
| `DatabaseSnapshot`                             | Serializable snapshot passed to workers. |
| `migrateTestDatabase({ app })`                 | Apply the schema.                        |
| `createTestOwner({ app, credentials })`        | Create the owner through trusted Logic.  |
| `signInTestOwner({ app, owner, credentials })` | Obtain the owner's session cookies.      |

`createApp` accepts `db`, `authBaseUrl`, `trustedOrigins`, `accountMode`,
`twoFactor`, and `secret`. `twoFactor` is `off` by default; a test of the
`optional` or `required` mode passes it through `backendOptions`, and
`TestApp.authenticator` makes the codes of an authenticator app from a setup
key. Projects can add options and typed test helpers to `TestApp`, as
`schemaTools` does. App composition and provider captures stay project-owned.
Never pass production credentials to a shared CI runner.

### Transport controls

The existing first-party transport calls real handlers. It is not external
provider replay. Its controls reproduce timing and connection conditions:

- `holdNextRequest()` waits before the backend receives the next request.
- `holdNextResponse()` waits after the backend handles the next request.
- Both return `reached` and `release()`. Await `reached` before checking a
  condition that needs the request held, then release it. Cancellation rejects
  a held request as a real transport would.
- `goOffline()` and `goOnline()` control connectivity.
- `failNextRequestAtGateway(status)` returns a plain-text gateway failure
  before the request reaches the backend.

### External transport replay

[`external-http-replay.ts`](../../client/src/features/core/tests/external-http-replay.ts)
provides an ordered, injected `fetch` for external HTTP text captures. It never
contacts a provider. It matches the method, URL, specified headers, and exact
body before returning the raw captured response or captured network failure.
The real Service adapter must consume that response. Do not replace its
already-parsed answer with a fixture object.

Each capture names its source, provider, capture time, and redactions. Review
and sanitize the raw request and response before committing them. Header
redactions use `[REDACTED]`; the helper rejects stored credential headers and
credential-bearing URLs. Body redactions are project-specific and must leave
the behavior under test intact. Provenance metadata does not authenticate an
invented response. Provider expectations require a real capture; small
synthetic exchanges can check the replay helper or adapter contract, but do
not prove recorded provider behavior or durable application outcomes. The
template has no sanitized provider capture or provider-driven persistence
workflow. Projects must supply both before claiming that integration proof.

Call `assertExhausted()` at fixture cleanup. Missing captures, invalid metadata,
unexpected requests, a different order, and unused exchanges fail closed.
An unexpected request remains a failure even if application code catches it.
There is no live fallback. For process replay, apply the same rules to the
command, input, output, exit status, and order; do not invent a process driver
until an application needs one.

The existing `ReplayAIService` is an eval convenience that can call a live
Service and bypasses its parser. It is not this integration replay boundary.
Replay proves recorded behavior, not current live-provider availability.

## A second test host

Node is the default. Add another Vitest project only when part of the backend
needs another runtime, such as a Cloudflare binding available only in
`workerd`. The same risk and outcome rules apply.

- Alias `server/testing` to the host's fixture in that project. Preserve the
  real application path and database semantics needed by the case.
- The Node app project's `global-setup.ts` builds its migrated owner snapshots.
  Another host supplies its own database setup. The `unit` project does not
  run either setup or create a database.
- Prefer Node unless the behavior needs the other host or its database engine.
- A host that cannot clone a database per test can use one per file only with
  distinct IDs and reads scoped to the case. It must not wipe shared data.
- A coverage run with `workerd` uses Istanbul rather than V8. Coverage remains
  diagnostic on either host.

## Browser tests

Recurring browser execution defaults to Railway CI. PR preparation and sync do
not require a full local browser run, though anyone can run `pnpm run test:e2e`
locally (one scenario or the full suite) whenever useful.

`pnpm run test:e2e` runs scenarios in `testing/e2e/scenarios/` through
`@e2e-dev/web` and optional `@e2e-dev/mobile`. The project's
`black-box-schedule.yml` runs the full suite of `black-box-suite.yml` on a
schedule (daily at 00:00 UTC in a new project) and on manual dispatch.
`pnpm run test:e2e:proof` and `pnpm run test:e2e:mutate` run through the
[focused CI workflow](ci.md#focused-regression-proof). The root `e2e.config.ts`
forwards to `testing/e2e/e2e.config.ts`.

`pnpm run test:browser` runs the Playwright build checks. PR CI
runs `test:browser` and `test:live-start` before readiness. Product workflows
belong in `testing/e2e/scenarios/`.

### Build checks

`client/src/features/core/tests/browser/` checks built assets, route loading,
cross-origin cookies, API base URLs, and error boundaries across separate
origins against one backend address. Intercept a response only to trigger an
unreachable build failure.

## Black box tests

Black box tests protect user-visible behavior independently of internal code
so a project can be refactored or rewritten against the suite.

### Coverage policy and manifest

Every stable user-facing workflow must have black box tests. The person signs
off on each feature's named workflows and decides when they are stable; leave
unstable or unsigned workflows marked `unstable` so they stay in warnings.

`testing/e2e/black-box-coverage.json` maps each feature in `client/src/features/`
to one of:

- `workflows`: named workflows, each `covered` (existing
  `testing/e2e/scenarios/*.e2e.ts` list) or `unstable` (`issue` beads ID and
  optional `note`).
- `status: "unstable"` with `issue` (whole feature still changing).
- `status: "not-applicable"` with `reason` (internal UI folders such as `core`
  or `component-library`).

`pnpm run check:black-box-coverage` runs in `pnpm run check` and CI. Invalid
JSON, unknown fields, missing feature folders, nonexistent scenario paths, or
a `legacy` status fail the check. Missing features and `unstable`
items never fail CI; they emit warnings, a step summary, and a sticky PR
comment (`.github/workflows/black-box-coverage.yml`: red `[!CAUTION]` for
missing features, orange `[!WARNING]` for `unstable` items). Agents
report these warnings and open `black-box-failure` issues to the person.
[Sync](sync.md#old-black-box-tests-of-a-project) says how a project keeps
old Playwright specs, which the check ignores.

### What each stable workflow covers

Write cases from the user-visible specification:

- Main success path, including reload or reopen when persistence matters.
- Each user-visible input rule: one value per equivalence group plus boundary
  edges (such as 7 and 8 characters for an 8-character rule).
- User-facing failures: invalid input, missing session, refused access, and
  connection failure with recovery.

Leave timing races and redundant permutations to integration or unit tests.

### Rules of black box tests

- Keep scenarios decoupled from internal code. `testing/e2e/scenarios/` files
  import only `e2e`, `@e2e-dev/*`, `testing/e2e/page-objects/`, and
  `testing/e2e/fixtures.ts`. Never import `server/`, `client/`, `common/`, or
  `server/testing`, and never call `fetch()` in scenarios or page objects.
- Keep prerequisite setup in `testing/e2e/fixtures.ts` so a rewrite updates
  only that adapter. Setup never performs the tested action or creates its
  outcome. Call `resetApp(app, browser)` before each test (`POST /__e2e/reset`)
  for a fresh database copy and cleared cookies.
- Keep one shared page object per screen in `testing/e2e/page-objects/`.
  Locate controls only by role, label, or accessible text, never CSS, XPath,
  or test IDs. Page objects never call `expect`; scenarios never query raw
  elements directly.
- Keep actions deterministic: check the destination page before checking old
  elements disappeared, wait for observable conditions instead of fixed delays,
  and keep business logic and persistence real.

Build checks and screen captures take `test` from
`client/src/features/core/tests/browser/browser-test.ts` (`authenticated`
defaults to true; `accountMode` selects `singleOwner` or `openSignUp`).

## The live start check

`pnpm run test:live-start` starts the built live backend and `pg` driver
against nonproduction PostgreSQL, checks readiness, forces a lost connection,
and verifies recovery and `SIGTERM`. It reads no `.env` and runs in CI.

## Coverage

Vitest reports unit and integration coverage as diagnostic output with no
numeric quota. Black box coverage uses `testing/e2e/black-box-coverage.json`
via `pnpm run check:black-box-coverage`.

## Enforced by lint

- `testing/logic-tests`: real internals in UI Logic and fixture-based tests,
  no test doubles or concurrent app tests.
- `testing/black-box-tests`: black box boundaries in `testing/e2e/` (no app or
  server imports, no raw locators in scenarios, no `expect` in page objects,
  no markup selectors, no `fetch()`, no fixed waits), and screen captures in
  `screens/`. Build checks are exempt.
- `testing/no-fixed-date-in-expect`: clock-derived dates or a fixed clock in
  `*.spec.ts`, `*.api-spec.ts`, and `*.e2e.ts`.

Lint cannot verify risk selection or whether setup manufactured its result.
Type checking enforces the state fields required by `executeTask`.
