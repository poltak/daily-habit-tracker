---
name: babysit-pr
description: Monitor a pull request through review and CI. Use when the user asks to monitor, watch, or babysit a PR.
---

# Babysit PR

Many repos have AI review bots. They're helpful, even if they are not always
right.

## Local loop first

Each push to a pull request starts CI on paid runners. A draft push starts
the browser and live-start jobs, and a push to a ready pull request starts
the full checks and the agent review again. CI is expensive, so find the
problems on this computer first. Push only a head that passed every local
check, and push as few times as possible. A loop on CI costs one CI run for
each round. A local loop costs no CI.

Run `pnpm run pr:ready draft` in the PR's checkout. It merges `origin/main`,
runs the local agent review (`pnpm run review:local`) and `pnpm run check`,
and stops at the first failure. It pushes nothing.

- Findings of the local review: verify each one against the source. Fix the
  real ones, commit, and run it again. When a finding is wrong, or its
  resolution permits approval and you think the text is right, stop and ask
  the user. CI would fail on the same finding. After the owner approves a
  finding whose rule permits approval, run `pnpm run review:approve <IDs>` to
  record the approval locally, then run the step again.
- A failed merge or check: fix, commit, and run it again.
- The local review did not finish: run it again one time. If it fails again,
  stop and report the output. Do not push to get a review from CI.

Do not push while you loop. When it passes, publish that head as a draft one
time, when authorized. CI then collects the Railway browser and live-start
evidence. Use `pnpm run pr:ready evidence` to check that evidence. Pending
evidence is not a failure to repair with a local browser run. A fix after a
failure on CI goes through the local loop again before the next push.

When `pr:ready` or the sticky PR comment warns about missing or `unstable`
black box coverage or an open `black-box-failure` issue on `main`, surface
that warning to the user without blocking the PR. When
`check:black-box-coverage` stops on a `"legacy"` entry, the project still has
an entry that the template removed. Tell the user, and follow the
`sync-template` skill.

## Ship

Run `pnpm run pr:ship` (or `swamp workflow run pr-ship`) in the PR's checkout.
It runs these steps: a merge of `origin/main`, the local review,
`pnpm run check`, current-head remote evidence, and a report. When each step
passes, it posts the sign-off of the local review, pushes the branch, marks
the PR ready, and prints the PR URL. It stops at the first failure, and its
last message says what to do.

The review and the check do not run again when they passed at the same
head. The review runs again when its pass was before the PR existed, because
only a review with a PR checks the rules about the PR description. It also
runs again when the title or the description changed after its pass. When the head has new commits
after the last local review, it reads only those commits, as CI does after
its first review. When it runs again at the head that `pr:ready draft`
reviewed with no PR, it reads all the changes again.

The sign-off is a comment with the marker `agent-review-local-pass`. When a
maintainer's `gh` login posted it, the agent review in CI does not run its
models for that head, and checks only the findings of its scripts. Only
`pr:ship` and `pr:push` post it, after a real pass. Never post or copy the
marker by hand. When the PR description changes after the sign-off, CI runs
the models.

For a new commit on a PR that is ready already, run `pnpm run pr:push`, not
`git push`. A push to a ready PR starts the agent review at once, so the
sign-off must exist before the push. `pr:push` merges `origin/main`, runs the
review and the check when they have no pass at HEAD, posts the sign-off, and
pushes. It needs no remote evidence, because CI collects it for the pushed
head. It refuses a draft, and it refuses when the review did not check the
current title and description.

- Failure of the `review`, `merge`, or `check` step: handle it as in the local
  loop. A fix or a merge makes a new head, and the new head needs new
  evidence. Loop on `pnpm run pr:ready draft` until it passes, then publish
  that head one time.
- Pending `evidence`: wait for the published head's CI. Failed evidence needs
  a fix and a new published draft revision. Stale evidence needs the current
  finalized head, not reuse of an earlier pass.
- "Remote browser evidence pending: publish an open draft pull request first.":
  publish a draft PR when authorized, then run it again after CI supplies
  evidence.
- The command ends with the PR URL: the PR is pushed and ready. Continue with
  the sections below, on GitHub. When CI finds something, fix it, run the
  local loop again, and push with `pnpm run pr:push`.

Keep the PR a draft until the person authorizes readiness. A draft push starts
secret-free evidence jobs, not an agent review or an implicit ready transition.

## Waiting

Never write your own watcher, polling loop, or `sleep` loop. Use one watcher
per PR: `watch_pull_request` in T3 Code, `pr-wait` everywhere else. Never run
both on the same PR. Every watcher on a GitHub account shares one rate limit.

### In T3 Code: `watch_pull_request`

Handle the existing checks and comments first. Then call
`watch_pull_request` and end your turn. T3 Code wakes you with a message when
a check fails, the required checks pass, someone comments or reviews, or the
branch conflicts.

- **Only the thread that owns the PR watches it.** If you are a delegated
  child task (a reviewer, a Sol round, any `delegate_task` child), never call
  `watch_pull_request`. The parent owns the PR. Do not watch PRs you are not
  working on.
- **A wake is news, not a merge decision.** Check the merge gate yourself.
- **Unwatch when you hand off.** A watched thread stays in Working and out of
  the user's inbox. When you stop (ready, blocked, or asking the user a question),
  call `unwatch_pull_request` first. A merge or close ends the watch on its
  own.
- **"Stopped watching, could not read it"** usually means GitHub's rate limit
  is used up. Run `gh api rate_limit --jq .resources.graphql` before you
  watch again. If `remaining` is near 0, wait for `reset` with one background
  command, then watch again. Never watch again in a tight loop.

### Everywhere else: `pr-wait`

Wait with `.agents/skills/babysit-pr/scripts/pr-wait` (use its absolute path).

```bash
pr-wait <pr> [--repo owner/name] [--until ready|green|any-change]
```

It prints one line per real event. It exits 0 when the `--until` condition is
met or the PR merges, 1 when it needs you (a required check failed, conflicts,
unresolved threads, PR closed), and 2 on bad input.

- `ready` (default): required checks green, Greptile or Macroscope reviewed the
  head, and no unresolved threads. A conversation of an agent review finding
  does not count, because its check reports the finding. Use this to babysit.
- `green`: required checks only. Use it when the repo has no Greptile or
  Macroscope.
- `any-change`: exit on the first event.

In Claude Code, run it with the Monitor tool (`timeout_ms: 3600000`), so each
line wakes you. Without a monitor, run it as one long command. It ends on its
own.

Start it again after you push, after you handle an exit 1, and after a resume.
It remembers what it already reported, so nothing that arrived in between is
lost. If it says another pid already watches the PR, do not start a second one.
Kill the old one only if its events do not reach you.

With either watcher: when an event needs no action, end your turn without a
message. Never post or say "still waiting".

## GitHub rate limits

`gh pr create`, `gh pr view`, and `gh pr checks` use GraphQL. When GraphQL is
used up, the REST limit is separate and usually still has room. Use
`gh api repos/<owner>/<repo>/pulls/<n>` to read a PR, and
`gh api repos/<owner>/<repo>/commits/<sha>/check-runs` for checks.

## Reviews

Only act on checks and comments newer than the latest push. Verify every bot
finding against the source before changing code. When a finding cites a
rule, search the whole diff for the same pattern and fix each instance, not
only the cited line. A model reports only some instances of a rule in each
review, so the next review finds the rest and costs another round. Fix real
findings and CI failures, distinguish repository failures from infrastructure
flakes, and reply with a written reason when dismissing false positives.

If the repo has `.macroscope/check-run-agents/*.md`, read those rules before you
reply to a Macroscope finding. Its findings cite them.

CodeRabbit is advisory. Treat its findings like any other finding, but never
wait for it and never hold a merge for it.

If a review bot leaves feedback you believe is not worth addressing, reply with
a written reason and resolve the comment. A finding of the "Agent review"
check is different. Do not dismiss it with a reply. Fix it, or, when its rule
permits approval, explain it to the user and ask. After the user approves it,
run `pnpm run review:approve <IDs>`, as AGENTS.md says. Resolving its line
conversation is optional. Use the `leaving-pr-comments` skill for every comment
posted on the user's behalf.

Screenshots and videos help as well, when you have a way to upload them.

Keep the PR at the size the user's goal needs. Review loops tend to grow a
PR one cheap-looking fix at a time. Fix real bugs in the intended case.
Decline the rest with a written reason, and list them as follow-ups:
unneeded tests, guards for edge cases that do not matter, extra integration
or compatibility, and small performance costs. Prefer the fix that deletes or
narrows code.

## Base branch and merging

Keep an eye on changes to `main`, and merge it when needed. `pr-wait` reports when
new base commits touch this PR's files, and when the PR becomes BEHIND or DIRTY.
`watch_pull_request` reports conflicts only, so check for BEHIND yourself
before you call the PR ready.
If an overlapping PR makes this one obsolete, stop monitoring, report it to the
user, and ask before closing the PR unless closure was explicitly authorized.

If nothing has changed, stay quiet rather than posting filler comments. Stop
when `pr-wait` exits 0, or in T3 Code when the merge gate passes on the latest
head. Merge only when the user explicitly requested it;
otherwise report that the PR is ready. Right before a merge, run `git fetch` and
check the PR again. Never merge when it is BEHIND or DIRTY, or when base commits
that landed after the last green run touch this PR's files. Run
`pnpm run pr:ready draft` again, which merges `origin/main`, push only after it
passes, and wait for green again.
