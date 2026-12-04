# Scripts of agent tasks

A task step that needs no judgment is a script in `scripts/`, with tests. A
Swamp workflow in `workflows/` runs the script. The skill keeps the steps
that need judgment. [Setup](setup.md#swamp) explains Swamp.

[Testing](testing.md) owns risk selection, regressions, setup, and proof.
Script wrappers do not add coverage quotas or local browser prerequisites.

## The workflows

| Workflow        | Runs                                     | Run it in                          |
| --------------- | ---------------------------------------- | ---------------------------------- |
| `start-project` | `scripts/start-project.ts`, step by step | The template only                  |
| `sync-template` | `pnpm run template:sync`, step by step   | A project                          |
| `pr-ready`      | `pnpm run pr:ready`, step by step        | A published draft before readiness |
| `pr-ship`       | `pnpm run pr:ship`, step by step         | A draft PR authorized to ship      |
| `issues-join`   | `pnpm run issues:join`                   | The main checkout                  |
| `ui-screens`    | `pnpm run ui:screens`                    | Explicit visual inspection         |
| `check-coss`    | `pnpm run check:coss`                    | A checkout with component changes  |

An agent without Swamp can run the same commands. Keep recurring browser and
native execution in Railway CI, not in a local workflow wrapper.

## Local checks and draft publication

`pnpm run check` uses `ci:checks` for the default local checks. It does not
run the full product suite. Explicit app test commands remain available for
focused regressions and CI fast checks, without mandatory coverage collection.
Diagnostic coverage reports do not gate a change.

Complete the applicable local checks and mechanical finalization before
publishing the final draft head. Record the command, revision, result, and
blockers. Draft publication is how CI can obtain that head's remote evidence;
it does not require evidence that only a published head can produce.

## Readiness and shipping

`pr:ready` consumes local results and the required remote browser proof
for the current head, and surfaces non-blocking warnings for black box
coverage gaps or open scheduled `black-box-failure` issues. A CI run that
skipped the browser job for a head that passed it before uses the pass of the
earlier run. `pr:ship` also requires the applicable agent review and explicit
readiness authority. It reuses a pass of `review:local` and `pnpm run check`
at the same head, and the review pass also needs the same pull request title
and description. Before its push, it posts the sign-off of the local review,
so that the agent review in CI skips its models for that head.
`pr:push` does the same for a new head on a pull request that is ready, with
no remote evidence and no change to readiness. Neither
command substitutes a local browser run for remote proof. Pending evidence
stays pending. Missing, failed, stale, or empty required evidence cannot pass
readiness.

Keep results outside the source tree. Mechanical finalization can change the
source revision, so complete it before remote proof. Later source commits
invalidate earlier proof. Collecting evidence does not make a source commit.
A finalized template sync is not yet remotely verified.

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
app/device. A viewport is not native proof. Specialized Playwright build
checks remain in `test:browser` and run recurrently in CI. Local browser
execution is for explicit debugging, not development, PR, or sync gating.

## Other choices

- The eval runner keeps its `verify` command. It checks eval scores, not
  application test coverage. Do not confuse eval score requirements with a
  test percentage quota.
- Feature composition stays with the agent. Architecture lint names missing
  composition files. Tests protect selected risks and outcomes; passing lint
  does not require generating an example feature's full test suite.
