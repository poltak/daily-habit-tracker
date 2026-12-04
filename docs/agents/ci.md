# CI

How the GitHub Actions workflows of the template check a pull request, and
why. `ci.yml` has the jobs, and its comments say what each step does.

## Runners

The jobs of `ci.yml` and `start-project.yml` run on the runners that the
GitHub variable `CI_RUNNER` names, and on GitHub's runners when it is not
set. The label `railway` names the self-hosted runners of
[WorldBrain/ci-runner](https://github.com/WorldBrain/ci-runner), which run
on Railway. Its README tells how they work and how to change them. A
WorldBrain repository turns them on with a variable, and goes back to
GitHub's runners when it deletes the variable:

```sh
gh variable set CI_RUNNER --body railway
gh variable delete CI_RUNNER
```

The jobs on one Railway runner share its disk, so a job that gets a secret,
or a token that can write, must stay on GitHub's runners. Do not give
`vars.CI_RUNNER` to a job that gets one. The model jobs and the verdict job
of the agent review, the "Template-owned files" check, the
`black-box-coverage.yml` PR comment job, and the `notify` job of
`black-box-suite.yml` stay on GitHub's runners for that reason. The `plan` job
of the agent review and the `black-box` test job of `black-box-suite.yml` get only
tokens that read and no secrets, so they use `vars.CI_RUNNER`.

## Decisions

- **CI runs on self-hosted runners on Railway, and each job that gets a
  secret or a token that can write stays on GitHub.** The organization used its 2,000 free minutes of November 2026
  in seven days, and the minutes after that cost about $50 to $80 a month.
  Railway bills the CPU and memory that the jobs use, an estimated $15 a
  month, and the team already has a Railway workspace. Managed runners from
  Ubicloud or Blacksmith cost less or about the same, but those companies get
  admin access to the repositories and see each secret. A VPS costs about the
  same as Railway and needs upkeep. The jobs of one Railway runner share its
  disk, so only jobs that get no secret run there. The variable `CI_RUNNER`
  chooses the runners, so a change of one variable gives a project GitHub's
  runners again.
- **CI installs the test browser without its system packages, and without a
  cache.** On the GitHub runner, `--with-deps` took 21 of the step's 26
  seconds and added only fonts, which no test needs. The download takes 4
  seconds, and a cache of that size takes as long to restore.
- **The jobs that use pnpm have no step that sets up Node, and no dependency
  cache.** pnpm downloads the pinned Node by itself, so a setup step
  downloaded Node a second time and took about 10 seconds. That step also
  kept the dependency cache. The cache gave nothing: a run with a cache hit
  and a run that downloaded each package took the same time. The agent review
  and the template-owned files check install nothing, so they set up the
  pinned Node with `actions/setup-node`. Their scripts are TypeScript, and the
  Node of the runner image can be too old to run them.
- CI runs local fast checks (`ci:checks:fast`), a separate `Script tests` job,
  and five fast app-test shards on ready pull requests. The shards balance
  files by test count and application setup weight (heaviest first) and do not
  collect coverage. There is no coverage artifact merge or coverage quota in
  CI. `check:coss-css` compiles CSS directly through `@tailwindcss/vite`
  without bundling JavaScript or running React Compiler.
- Draft pull requests run the secret-free browser and live-start job on
  `opened`, `synchronize`, and `reopened`, as well as readiness events. A
  readiness event skips the job for a source head that passed it before, as
  a decision below says. A
  workflow dispatch is not needed to bootstrap a new workflow on a feature
  branch. The "Template-owned files" check keeps its independent draft policy.
- Pull requests also run `black-box-coverage.yml`: its read-only `analyze` job
  runs on `vars.CI_RUNNER` (falling back to `ubuntu-latest`) with trusted base
  scripts, and its `comment` job runs on GitHub's `ubuntu-latest` runner with
  `pull-requests: write` to post or update one sticky alert comment whenever
  `testing/e2e/black-box-coverage.json` has missing features (red `[!CAUTION]`)
  or `unstable` workflows (orange `[!WARNING]`). These warnings never fail CI;
  only an invalid manifest fails it.
- The full E2E black box suite is the reusable workflow `black-box-suite.yml`,
  which the template owns. The project owns `black-box-schedule.yml`, which
  calls the suite on a schedule and on manual `workflow_dispatch`, with an
  optional `scenario`. A new project runs it each day at 00:00 UTC (07:00
  UTC+7 and 01:00-02:00 Central Europe, outside both workdays). The template
  runs it at the same time on Mondays and Thursdays only, to use fewer CI
  minutes. A project changes the `cron` line, or deletes the file to stop the
  scheduled runs. The caller gives `contents: read` and `issues: write`,
  because a called workflow gets no more permissions than its caller. The
  concurrency group is in the suite only. The same group in the caller makes
  the run wait for itself. The suite uses `vars.BLACK_BOX_RUNNER` when set,
  or falls back to `vars.CI_RUNNER` (Railway) and then `ubuntu-latest`.
  When a scheduled run on `main` fails, the `notify` job (on `ubuntu-latest`
  with `issues: write`) opens or updates one tracking GitHub issue labeled
  `black-box-failure` with run artifacts and a pasteable agent fix prompt.
  When the suite passes again, the job closes that issue.
- A passed file-tree cache can skip app shards (`ci-passed-<hash>`, excluding
  Markdown outside `client`, `server`, and `common`) and `Script tests`
  (`scripts-passed-<hash>`, excluding feature `src/` and E2E scenario/page-object
  files while keeping `server/src/features/core/`, `client/src/features/core/tests/`,
  and coss CSS sources). The fast checks job (`ci:checks:fast`, which
  includes `check:server-imports`) still runs on ready pull requests. A second
  run attempt ignores both markers. "CI passed" fails on unintended skips,
  cancellation, or failure, and stays blocked on a draft while full checks are
  deferred.
- **A run skips the browser job for a source head that passed it in an
  earlier run of the same pull request.** After a pass on a pull request,
  the browser job saves the cache marker `browser-passed-<head.sha>`. The
  `plan` job looks for it on each pull request event, also on a draft, so the
  run of `ready_for_review` does not run the browser tests of the draft push
  again. The marker stays after a later failure of the same head, such as a
  failed manual re-run. So `plan` also reads the newest browser job of the
  head that did not skip, with the read-only Actions API, and skips only
  when that job passed. "CI passed" accepts the skip only when `plan` found
  both. A
  second run attempt ignores the marker, so a manual re-run always runs the
  browser job. The key names the source head, because the job checks out the
  source head and not the merge with the base branch.

## Draft publication and readiness

Use `pnpm run pr:ready draft` for local preparation, or `report-local` after
the merge, review, and check steps. `draft` runs the local agent review
(`pnpm run review:local`) before `pnpm run check`, so that review findings
come before the first push. Each push starts CI on paid runners, so a branch
loops on `draft` until it passes and is then pushed one time. These commands
permit draft publication without remote evidence. They do not make a pull request ready. `pnpm run check`
runs non-product checks (including `check:black-box-coverage`), not the
complete app suite.

After publishing the final draft head, `pnpm run pr:ready evidence` uses the
person's authenticated `gh` CLI with read-only `GET` requests. It compares
local `HEAD` with the open pull request's `head.sha`. It reads the newest ten
`ci.yml` runs of the pull request. The newest run with a browser job for that
head that did not skip decides. It requires this job to be complete and
successful:

- `Browser tests and live start (<full source HEAD SHA>)`

It also prints non-blocking warnings when `testing/e2e/black-box-coverage.json`
has uncovered or `unstable` features or when an open `black-box-failure` issue
exists on `main`.

The workflow checks out that source SHA explicitly. Its run or check can
refer to GitHub's merge commit, which is not the source head. The consumer
does not substitute a merge SHA for the source SHA. Missing, pending, failed,
cancelled, skipped, stale, and unreadable evidence exit nonzero. Only a run
that skipped the job for the same head uses the pass of an earlier run. A
later run that failed cannot borrow it.

The consumer records `head`, `checks.evidence.sourceHead`, `runId`, and
`runUrl` in the Git directory's `pr-ready.json`. `report` and `ship` read
remote evidence again rather than trusting a saved pass. `pr:ship` and the
Swamp workflow `pr-ship` do not run `review:local` and `pnpm run check`
again when the record has their pass for `HEAD`. The review also needs the
same pull request number and the same hash of the title and the description,
because a review before the pull request existed did not check the
description. Before its push, the ship step posts the sign-off of the local
review, which [the agent review](agent-review.md#sign-off-of-a-local-review)
reads. `browser` is a
compatibility name for `evidence`, not a local browser run. Only an explicit
`pnpm run pr:ship` or `ship` step can mark a draft ready. If a merge or fix
adds a commit, publish that new draft head before asking for readiness again.

`pnpm run test:e2e` runs the full black box scenario suite with the official
runner in `black-box-suite.yml`. That job uses one worker, a run-specific temporary
directory, and a process-group cleanup trap for cancellation. It uploads
`testing/e2e/.artifacts/`, including the report, execution metadata, and
`ci-revision.json`, even after failure. Artifact names contain the source SHA,
run ID, and attempt. Retention is seven days. Cleanup removes run-specific
temporary files and the local evidence after upload.

The browser job retains `pnpm run test:browser --forbid-only` for specialized
Playwright build checks and `test:live-start`. `test:browser:install` installs
the Playwright browser; `test:e2e:install` installs the official runner's
browser.
Each job installs only its own engine. Suitable regression work can also use
`test:e2e:proof` and assertion mutation. A missing assertion or a base that
cannot start is blocked proof, never a successful regression proof. A generic
baseline run does not claim a historical regression was reproduced.

### Focused regression proof

After this workflow is merged to the default branch, dispatch `e2e-proof.yml`
on the published fix branch. It runs only the selected historical proof and
assertion mutation, not the full product suite:

```sh
gh workflow run e2e-proof.yml --ref FIX_BRANCH \
  -f base=FULL_BUGGY_SHA -f scenario=testing/e2e/scenarios/CASE.e2e.ts \
  -f assertion_line=LINE -f find='.toContainText(value)' \
  -f replace='.toContainText("wrong")'
```

The source is the selected branch revision. Both proofs must pass; an empty
selection or a startup/setup error fails the job. Artifacts retain the base,
head, selected assertion, and mutation result for seven days. Inputs pass as
quoted environment values, not shell code. The job has no private credentials.
It cannot replace the required PR-head browser and live-start evidence from
`ci.yml`, which pull request events collect without manual dispatch.

## Project adapters

A project can use an isolated Supabase environment on separate Railway
services, as [Railway's Supabase guide](https://railway.com/guides/supabase)
describes. Its community templates differ; a project must verify its required
services, including Edge Functions, before activation. Docker-in-Docker
inside a shared runner is unavailable. That does
not rule out a separately hosted environment. Provisioning and cleanup that
need private credentials belong outside the shared runner on a trusted path.
Do not deploy or provision one as part of adopting this template. Native
targets likewise need a real trusted device or host before activation. These
are project adapter choices, not blockers for the template's secret-free jobs.

## Checks with a baseline

Some checks compare the code with a list of known exceptions in a committed
baseline file. A new exception fails the check. When an exception goes away,
the check passes and asks you to tighten the baseline. `pnpm run check` and
the checks job of CI run each of them, because each is a `check:` script.

- **`check:react-compiler`** runs React Compiler over each source file of
  `client/src` and `common/src`, as the build does, and lists each
  component or hook that the compiler skips, with the reason.
  `scripts/baselines/react-compiler.json` has the skips that are known. A
  skipped component renders its whole subtree again on each render, and a
  read of a value that does not change under the compiler stays hidden. The
  build stops on a compile error already, but only in a file that a page
  imports. The check also finds a skip in a file that no page imports yet,
  such as the six skips in the chat and composer parts of coss, and a
  function that a `"use no memo"` directive turns off. In Memex, the
  production app made from this template, the check found 196 skips, and
  most of them could be fixed. Change the code so that the compiler compiles
  it. Only a person decides that a skip may stay. Then run
  `pnpm run check:react-compiler --update` and commit the baseline.

- **`check:file-size`** runs the rule of the pre-commit hook in CI: no file
  may go over 5,000 tokens (20,000 bytes), and a file that is over the limit
  may not grow. `git commit --no-verify`, a commit on the GitHub site, or a
  clone without the hooks goes around the hook. It reads the same files as
  the hook. `scripts/baselines/file-size.json` has each file that is over the
  limit, with its size. A large file costs a coding agent context, and it
  hides how much the parts of the file depend on each other. In Memex, one
  file of the dashboard grew to 29,000 lines. The check stops growth and does
  not force a split of each large file at once. When a file shrinks, run
  `pnpm run check:file-size --update`, which only makes the baseline smaller.
  `--update --accept-growth` writes larger sizes and new files. Only a person
  decides that.
