# Testing

Read this before writing or changing a test. Use `write-integration-test` for
cross-layer behavior and `write-black-box-test` for client workflows. A test
protects an outcome that can break. It does not satisfy a file or coverage quota.

## Choose the test by risk

Name the plausible defect, the outcome it would break, and the coverage gap.
Choose the cheapest layer that would expose it:

- Use a pure unit test for parsing, normalization, validation, ordering, or
  another invariant that needs no application or database. New database-free
  cases use `*.unit.test.ts` or `*.unit.test.tsx` in the Vitest `unit` project.
- Use a backend entry test for authorization, handlers, workers, operator
  commands, and persistence that need no UI Logic. Enter through the real
  handler or backend Logic appropriate to the contract. Keep its dependencies
  real and use the isolated test database when persistence matters. The
  existing frontend Vitest host can run these cases in its core test area
  through `server/testing`; a backend entry needs no separate runner.
- Use real-app integration for UI Logic and other cross-layer outcomes. Keep
  the API client, routes, validation, Logic, adapters, Storage, and events real.
- Use E2E when the failure depends on client interaction, navigation, browser
  behavior, or a native runtime. Do not duplicate cheaper checks in E2E.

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

Recurring browser execution is CI-first on Railway. Local exploration and
explicit debugging remain available, but no local browser or native suite is
a prerequisite for development, PR publication, readiness, or template sync.
Local unit/integration checks do not replace remote client proof.

`pnpm run test:e2e` selects official `e2e` scenarios in `testing/e2e/` through
`@e2e-dev/web` and optional `@e2e-dev/mobile`. `pnpm run test:e2e:proof` checks
historical base/head behavior; `test:e2e:mutate` checks assertion sensitivity.
Use the [focused CI workflow](ci.md#focused-regression-proof) for both on Railway.
Use deterministic actions and
assertions, not recurring LLM decisions. A required empty selection fails.
The root `e2e.config.ts` forwards to `testing/e2e/e2e.config.ts`.

Keep `pnpm run test:browser` for the existing specialized Playwright build
checks and useful legacy cases. CI owns their recurring execution too. A
routing, `main.tsx`, Vite, API transport, or error-boundary change selects the
checks that exercise the built client. New product workflows use official E2E,
not a second executor of the same scenario.

### Build checks

The existing `client/src/features/core/tests/browser/` cases protect built
assets, route loading, cross-origin cookies, API base URLs, error boundaries,
and other browser-only infrastructure. Keep checks that reach distinct risks.
The frontend and backend use different origins to expose cross-origin
configuration failures. Legacy files run serially because their built app has
one backend address. A build check may intercept a response only to produce
an otherwise unreachable build failure, not to fake product success.

## Black box tests

A black box case performs the action being tested through the real client and
checks the outcome a user can observe. It may seed unrelated prerequisites
through an API or trusted fixture, but may not create the tested outcome in
setup. Reload or reopen when persistence is the contract.

Choose a workflow because client interaction exposes a meaningful risk, not
because every stable page needs browser coverage. Shared accessible locators
and page objects can reduce repeated UI knowledge. Reuse them when useful;
new official E2E scenarios need no mandatory page-object hierarchy.

### Rules of black box tests

- Keep client actions and assertions deterministic. Find controls by role,
  label, or accessible text. Do not add a selector tied to layout or CSS.
- Assert the relevant visible result. Check the destination page before
  checking that an old element disappeared, since hidden checks can pass
  before navigation finishes.
- Use APIs or trusted fixtures for unrelated data and authentication. The
  tested action stays in the UI, and assertions do not use internal state as
  a substitute for a visible or durable result.
- Keep business logic and persistence real. External replay may replace raw
  provider transport, not the first-party endpoint under test.
- Wait for an observable condition, not a fixed delay. Use run-scoped cleanup.

Legacy Playwright cases continue to take `test` from
`client/src/features/core/black-box-tests/black-box-test.ts`. Its `page`
gets an isolated backend. `authenticated` defaults to true; `accountMode`
selects `singleOwner` or `openSignUp`. Uncaught page errors fail the case.
The fixture handles cleanup. Use existing page objects where they already
encapsulate shared UI knowledge.

## The live start check

`pnpm run test:live-start` keeps its distinct startup contract. It starts the
built live backend and `pg` driver against nonproduction PostgreSQL, checks
readiness, forces a lost connection, and checks recovery and `SIGTERM`.
It reads no `.env` and is not part of `pnpm run check`. CI runs it. Run it
explicitly when changes to startup, live configuration, or the database driver
need that proof. It is not a live-provider sweep.

## Coverage

The existing Vitest scripts can still report and merge frontend and backend
coverage. No function, line, branch, percentage, or per-file quota gates a
change. Read uncovered code as possible risk to consider, not a number to
raise. Coverage shows execution, not that an assertion protected an outcome.

## Enforced by lint

- `testing/logic-tests` keeps UI Logic app cases and fixture-based integration
  on real internals, without test doubles or concurrent app tests. Pure units
  and direct backend entries need no UI Logic wrapper.
- `testing/black-box-tests` keeps legacy workflow files on their isolated
  fixture, accessible locators, and observable client behavior. Programmatic
  prerequisites are allowed. Specialized build checks remain exempt.
- `testing/no-fixed-date-in-expect` requires clock-derived expected dates or a
  fixed test clock in browser cases.

Lint cannot establish whether a regression exposes the right risk or whether
setup manufactured its result. Review those outcomes. Type checking still
enforces the state fields required by `executeTask`.
