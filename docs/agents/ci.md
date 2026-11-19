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
or a token that can write, must stay on GitHub's runners. The agent review
and the "Template-owned files" check stay there for that reason. Do not give
`vars.CI_RUNNER` to a job that gets one.

## Decisions

- **CI runs on self-hosted runners on Railway, and the agent review stays
  on GitHub.** The organization used its 2,000 free minutes of November 2026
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
- **CI runs its jobs at the same time: the checks, four jobs of tests, and
  the browser tests with the live start.** With one job, a run took the sum of
  the three. The tests have four jobs, because the runner of a private
  repository has one core with two threads, and a second Vitest worker made 538
  tests only 4% faster there. Vitest splits the files into shards by a hash of
  each path, which can put the two largest files in one shard. Each test takes
  about the same time, so `vite.config.ts` splits the files by size instead. A
  shard has only part of the coverage, so it does not check the thresholds. The
  "Test coverage" job waits for the four test jobs, merges their results, and
  checks them. The cost is more billed minutes, because each job repeats the
  setup and GitHub rounds each job up to a full minute.
- **CI skips a draft pull request.** Its author still changes a draft, and a
  run for each push used billed minutes for results that nobody needed yet.
  The jobs run when the author marks the pull request as ready, and for each
  push after that. In a project, the "Template-owned files" check still runs
  for a draft. It takes seconds, and when a push to a draft changes an
  approved file from the template, the check must remove the approval at that
  push. The template skips the check, because the template can change each of
  its files, and each run billed a full minute.
- **A pull request skips the tests when the same files passed before.** The
  key is a hash of each file of the checkout, without the Markdown files
  outside `frontend`, `backend`, and `common`. A
  run that passes saves an empty marker with that key in the GitHub cache,
  and the next run of the pull request looks for it. When the marker is
  there, the four test jobs, the coverage job, and the browser job skip. The
  checks job still runs, because it checks the format of Markdown files. A
  change of one character in a code file, also in a comment, makes a new
  key, so that change gets the full run. A comment can change what a check
  does, for example `@ts-expect-error` or a `v8 ignore` comment for coverage.
  A list of paths that the tests read would skip a run after a change to a
  file that someone forgot to put in the list. The full key has no such list,
  only the one exclusion, and no test, build, or live start reads a Markdown
  file outside the app folders. A Markdown file in an app folder still counts,
  because a page can import one. In the first project, no Markdown file is in
  an app folder, so this costs no skip there. A key with no exclusion would skip 5
  of the 130 runs in place of 20, and the plan job would then cost more
  minutes than it saves. A pull request also finds the markers of `main`, so a pull request
  that changes only Markdown files skips the tests from its first run. A push
  to `main` skips the same jobs when a pull request passed the same files. A
  second attempt of a run does not look for a marker, so that "Re-run all jobs" runs every job. From 16 October to 4
  November 2026, up to 20 of 130 CI runs of the first project's pull requests had
  files that had passed before. In the first project, the skipped jobs are 19 of the 22 billed
  minutes of a run, and in the template 6 of 10. The cost is the new plan
  job: one billed minute for each run, and about 12 seconds more before the
  tests start.

## Checks with a baseline

Some checks compare the code with a list of known exceptions in a committed
baseline file. A new exception fails the check. When an exception goes away,
the check passes and asks you to tighten the baseline. `pnpm run check` and
the checks job of CI run each of them, because each is a `check:` script.

- **`check:react-compiler`** runs React Compiler over each source file of
  `frontend/src` and `common/src`, as the build does, and lists each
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

## Private template baselines

No job in `ci.yml` gets `TEMPLATE_READ_TOKEN`. A project's starter reason
check skips with a notice only when its baseline is missing and a fetch
without a token fails. An available baseline still gets the full check.
The protected "Template-owned files" workflow runs on GitHub's runners and
checks pull request reasons with the token, even for approved changes.
Set the `TEMPLATE_READ_TOKEN` repository secret in each project with a private
template. Give it Contents read access to the template repository. See
[Private template access in CI](sync.md#private-template-access-in-ci).
