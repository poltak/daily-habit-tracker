# Scripts of agent tasks

A task step that needs no judgment is a script in `scripts/`, with tests. A
Swamp workflow in `workflows/` runs the script. The skill keeps the steps
that need judgment. [Setup](setup.md#swamp) explains Swamp.

[Testing](testing.md) owns risk selection, regressions, setup, and proof.
Script wrappers do not add coverage quotas or require the full E2E black box
suite locally.

## The workflows

| Workflow        | Runs                                     | Run it in                            |
| --------------- | ---------------------------------------- | ------------------------------------ |
| `start-project` | `scripts/start-project.ts`, step by step | The template only                    |
| `sync-template` | `pnpm run template:sync`, step by step   | A project                            |
| `pr-ready`      | `pnpm run pr:ready`, step by step        | Checking local results and CI status |
| `pr-ship`       | `pnpm run pr:ship`, step by step         | A PR authorized to ship              |
| `issues-join`   | `pnpm run issues:join`                   | The main checkout                    |
| `ui-screens`    | `pnpm run ui:screens`                    | Explicit visual inspection           |
| `check-coss`    | `pnpm run check:coss`                    | A checkout with component changes    |

An agent without Swamp can run the same commands. Keep full E2E black box and
native execution in Railway CI, not in a local workflow wrapper.

## Local checks and shipping

`pnpm run check` uses `ci:checks` for the default quick checks during
development and template sync. It does not run the app test suite, browser
build checks, or live-start check. Explicit app test commands remain available
for focused regressions, without mandatory coverage collection. Diagnostic
coverage reports do not gate a change.

Draft pull requests run no CI. Complete the local CI loop and mechanical
finalization before shipping a ready pull request.

`pr:ship` merges `origin/main`, runs `review:local`, and runs the local CI
checks that mirror `ci.yml` (`ci:checks` or `ci:checks:fast`, plus `test:app`,
`test:browser --forbid-only`, and `test:live-start` whenever their input hash
in `scripts/ci-inputs.ts` differs from `origin/main` and earlier passed hashes,
plus an optional `ci:local:project` script in `package.json`), reusing a pass
of review or checks at the same head (and for review the same pull request
title and description). It then surfaces non-blocking warnings for black box
coverage gaps or open scheduled `black-box-failure` issues, posts the sign-off
of the local review so CI skips its models for that head, pushes `HEAD`, and
marks a draft pull request ready so CI runs checks, tests, and browser
verification together in one pass. `pr:push` does the same for a new head on a
pull request that is already ready. Neither command replaces CI verification as
the merge gate.

`pr:ready evidence` remains available to read the CI browser proof of a
published ready pull request. Pending evidence stays pending; missing, failed,
stale, or empty evidence fails the command. Keep results outside the source
tree. Mechanical finalization can change the source revision, so complete it
before pushing. Later source commits invalidate earlier CI proof. Collecting
evidence does not make a source commit. A finalized template sync is verified
by CI once pushed as a ready pull request.

## E2E commands

The root `e2e.config.ts` forwards to `testing/e2e/e2e.config.ts`. New
client workflows use the official E2E runner through these root commands:

```sh
pnpm run test:e2e
pnpm run test:e2e:proof --base SHA --scenario FILE --assertion-line N
pnpm run test:e2e:mutate FILE --find '.toContainText(value)' --replace '.toContainText("wrong")'
```

The proof command checks the selected assertion against separately built base
and head apps. Mutation accepts a JSON literal expectation and requires failure
at the changed assertion. It checks sensitivity, not historical failure.
Startup, setup, assertion, and device failures remain distinct. An unavailable
capture or an empty required selection cannot count as a pass.

Optional `test:e2e:mobile` uses a configured `DeviceProvider` and the actual
app/device. A viewport is not native proof. Specialized Playwright build checks
remain in `test:browser`, run locally in the `pr:ready` loop, and run in CI on
ready pull requests. Full `test:e2e` execution stays optional locally and runs
on a schedule in CI.

## Other choices

- The eval runner keeps its `verify` command. It checks eval scores, not
  application test coverage. Do not confuse eval score requirements with a
  test percentage quota.
- Feature composition stays with the agent. Architecture lint names missing
  composition files. Tests protect selected risks and outcomes; passing lint
  does not require generating an example feature's full test suite.
