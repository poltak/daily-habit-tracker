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
- Draft pull requests run no jobs in `ci.yml`. Ready pull requests and pushes
  to `main` run `Checks`, plus `Script tests`, five fast app-test shards, and
  `Browser tests and live start` whenever their input hash has no passed marker.
  The "Template-owned files" check keeps its independent draft policy.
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
- **One shared input-hash script drives selective skipping in both CI and local
  `pr:ready`.** `scripts/ci-inputs.ts` uses only Node built-in modules, so `plan`
  runs it with the pinned Node and no dependency install. It computes SHA-256
  input hashes from Git's file entries for four jobs:
  - `appTests` (`ci-passed-<hash>`): excludes Markdown outside `client`,
    `server`, and `common`, non-app tool directories, Playwright specs and screen
    captures, and `.tsx` and `.css` files under `client/src` except `*.test.tsx`
    and the six core UI files that Vitest loads at runtime. `check:app-test-inputs`
    in `ci:checks:fast` walks the transitive runtime import graph from every
    Vitest entry point and fails if any Vitest test loads an excluded file.
  - `scriptTests` (`scripts-passed-<hash>`): excludes feature `src/` and E2E
    scenario/page-object files while keeping `server/src/features/core/`,
    `client/src/features/core/tests/`, and coss CSS sources.
  - `browser` (`browser-passed-<hash>`): includes `client` except Vitest
    `*.test.ts` and `*.test.tsx` files, `server`, `common`, and shared root
    workflow and toolchain files.
  - `liveStart` (`live-start-passed-<hash>`): includes `server`, `common`,
    `.env.example`, `scripts/check-live-start.ts`, `scripts/dev-database.ts`,
    and shared root workflow and toolchain files.

  A project can extend these lists through an optional project-owned
  `scripts/ci-inputs.project.json` with `exclude` and `include` path lists per
  job. Always-included workflow and lockfile paths stay in every job's hash.
  The `Checks` job (`ci:checks:fast`, which includes `check:server-imports` and
  `check:app-test-inputs`) always runs on ready pull requests. A second run
  attempt ignores all four markers. "CI passed" runs on ready pull requests and
  pushes to `main`, and fails on unintended skips, cancellation, or failure.

- **Browser tests and live start run conditionally inside one job, guarded
  against failed manual re-runs.** The `browser` job runs on the pull request's
  merge checkout so its tree matches the `browser` and `liveStart` hashes from
  `plan`. It runs `test:browser --forbid-only` only when `browser-passed` is not
  `true`, and `test:live-start` only when `live-start-passed` is not `true`, so
  a client-only edit skips `test:live-start` without paying a separate runner
  setup. Because a cache marker stays after a failed manual re-run of the same
  head, `plan` checks the newest non-skipped `Browser tests and live start` job
  of `head.sha` through the read-only Actions API whenever either marker hits,
  and blocks the skip if that job failed or if the API read fails. On a push to
  `main`, `passed` saves all four markers so later pull requests inherit them.

## Draft publication and readiness

Use `pnpm run pr:ready draft` for local preparation, or `report-local` after
the merge, review, and check steps. `draft` runs the local agent review
(`pnpm run review:local`) before the local CI checks, so that review findings
come before the first push. Each push to a ready pull request starts CI on paid
runners, so a branch loops on the local CI checks until it passes and is then
shipped one time.

The `check` step of `scripts/pr-ready.ts` uses `scripts/ci-inputs.ts` to compare
each job's input hash against `origin/main` and against earlier passed hashes
stored in `.git/pr-ready.json`:

- `pnpm run ci:checks` when `scriptTests` inputs changed, or
  `pnpm run ci:checks:fast` when `scriptTests` inputs match `origin/main` or an
  earlier passed hash.
- `pnpm run test:app` when `appTests` inputs changed.
- `pnpm run test:browser --forbid-only` when `browser` inputs changed.
- `pnpm run test:live-start` when `liveStart` inputs changed.
- The optional `ci:local:project` script in `package.json` when a project
  defines one for extra path-filtered PR workflows outside `ci.yml`.

On a new commit or after a partial failure, `pr:ready check` reuses earlier
passed hashes for unchanged jobs so a late UI edit skips `test:app` and
`test:live-start` locally. An explicit `pr:ready check` rerun on a `HEAD` that
already passed re-verifies against `origin/main`.

`pnpm run check` stays fast (`pnpm run ci:checks`) for quick checks during
development and template sync.

Draft pull requests run no CI. To ship a pull request ready for review with
local sign-off, open a draft pull request (zero CI) and run `pnpm run pr:ship`.
`pr:ship` and the Swamp workflow `pr-ship` merge `origin/main`, run
`review:local` and the local CI checks (skipping either when `pr-ready.json`
already holds a pass for `HEAD`, and for review the same pull request number,
title, and description), print any non-blocking black box coverage or open
`black-box-failure` warnings, post the sign-off of the local review (which
[the agent review](agent-review.md#sign-off-of-a-local-review) reads), push
`HEAD`, wait for GitHub to reflect a newly pushed draft commit and (up to 30
seconds, warning and continuing on timeout) finish its draft `ci.yml`
synchronize run, and mark a draft ready so CI runs `Checks` plus any uncached
jobs together in one wave.

`pnpm run pr:ready evidence` (and its compatibility alias `browser`) remains
available to verify remote browser status on a published ready pull request
using read-only `gh` `GET` requests. It compares local `HEAD` with the open
pull request's `head.sha`, reads the newest ten `ci.yml` runs of the pull
request, and requires `Browser tests and live start (<full source HEAD SHA>)`
to be complete and successful, or skipped on a run where `CI passed` succeeded
(or on a head whose earlier run succeeded). A later run that failed cannot
borrow an earlier pass. Missing, pending, failed, cancelled, unverified skipped,
stale, and unreadable evidence exit nonzero. The consumer records `head`,
`checks.evidence.sourceHead`, `runId`, and `runUrl` in the Git directory's
`pr-ready.json`, and `report` re-reads remote evidence rather than trusting a
saved pass.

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
