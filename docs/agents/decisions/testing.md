# Testing decisions

The policy is in [testing](../testing.md). These decisions explain the boundaries.

- Select tests by meaningful failure risk and use the cheapest sufficient
  layer. Pure invariants need no app startup. Authorization, persistence, and
  workers can enter through a backend handler or Logic without UI Logic.
- File pairing and coverage quotas reward execution without useful assertions.
  Keep coverage reports as diagnostic information. Preserve existing useful
  tests, but require no test for trivial forwarding already protected by its
  caller. Risk, not line count, decides whether an exclusion is sound.
- Functional bug fixes include focused regression work without another opt-in.
  Question-only requests stay read-only. Cosmetic-only changes use visual
  checks. Unavailable reproduction remains an explicit blocker.
- Integration tests retain real application internals. Substitution inside
  Logic, adapters, parsing, persistence, or events could hide the failure of
  the path the test claims to protect. External raw transport and deterministic
  runtime controls are the substitution boundaries.
- External replay matches ordered requests and keeps capture provenance and
  redactions. Missing or unused captures fail, and there is no live fallback.
  Eval-level `ReplayAIService` output substitution does not meet this contract.
  A capture checks recorded behavior, not the current provider.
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
- Official `e2e` engines own new web and optional native scenarios. Reuse
  accessible locators and useful page objects without requiring a hierarchy.
  Keep specialized browser build checks for distinct risks, including built
  assets, cross-origin cookies, route loading, and error boundaries.
- Recurring browser execution is CI-first on Railway. Local browser debugging
  is explicit, not a development, PR, or sync prerequisite. Draft publication
  and mechanical finalization precede current-head remote proof. A later
  source commit invalidates earlier evidence; pending evidence cannot pass.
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
