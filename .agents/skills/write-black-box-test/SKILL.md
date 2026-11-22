---
name: write-black-box-test
description: Protect a user workflow with deterministic official E2E actions and outcome assertions in a real web or native client. Use when interaction or runtime behavior needs client proof, or an existing black box case needs repair. Do not duplicate a sufficient unit or integration check.
---

# Write a black box test

Read `docs/agents/testing.md`, especially its risk selection, prerequisite
setup, black box, and regression proof rules. Use the official scenario and
fixture patterns in `testing/e2e/` for new workflows. Preserve useful legacy
Playwright cases and specialized build checks without duplicating their work.
The root `e2e.config.ts` forwards to `testing/e2e/e2e.config.ts`.

## Define the observable contract

Name the user action, the failure risk, and the outcome. Choose E2E only when
the client interaction or runtime is needed to expose that risk. Infer the
contract from the request and relevant implementation. Ask only for a product
decision that cannot be inferred, not a second opt-in for a functional fix.

## Prepare and exercise

Use APIs or trusted fixtures to authenticate and create unrelated prerequisites.
Setup must not perform the tested action or write its expected result. Keep
real business logic, persistence, and external adapters. A provider capture
replaces raw transport only, with provenance, redaction, and no live fallback.

Perform the tested action through the real client. Find controls by role,
label, or accessible text. Reuse existing locators or page objects when they
help; new scenarios need no mandatory page-object hierarchy. Keep actions and
assertions deterministic, without recurring LLM decisions or fixed waits.

Assert the relevant visible result and reopen or reload when persistence
matters. Check the destination before absence on the old page. Do not replace
the outcome with a mock-call sequence or a read of private client state.
Use run-scoped data and fixture cleanup. A native case needs the actual app
and device, not a mobile viewport.

## Collect evidence in CI

Use the selected Railway execution through the root commands:

```sh
pnpm run test:e2e
pnpm run test:e2e:proof --base SHA --scenario FILE --assertion-line N
pnpm run test:e2e:mutate FILE --find '.toContainText(value)' --replace '.toContainText("wrong")'
```

Use the current runner's selection options for the affected scenario. Publish
the fix branch, then dispatch `e2e-proof.yml` as the focused regression proof
section in `docs/agents/ci.md` describes. This runs both proof commands remotely.
For the recurring baseline, publish
the finalized draft head before collecting remote evidence. Do not run a local
browser suite as a development, PR, or sync prerequisite. Explicit local
debugging remains available. Follow task-specific validation timing when the
parent agent owns final execution.

For a regression, keep historical base/head failure separate from assertion
mutation sensitivity. Verify the same assertion against the separately built
apps. Startup, setup, missing capture, and device failures remain failed or
blocked, not historical reproduction. An empty required selection cannot pass.

Report source and built revisions, selection, target, assertion execution,
failure class, artifact location, and cleanup. Pending or stale proof does not
establish readiness. Later source commits need fresh proof. Private provider,
database, and device credentials must not reach shared runners.
