# Agent instructions

These instructions apply to the whole repository. Use this file for rules that
Codex and Claude Code must follow on every task. Use `docs/agents/` for longer
project information. Read the documents that apply to the task.

Read and follow @docs/agents/project/rules.md and @docs/agents/project/reversals.md when those files exist.

## Repository

- This is a pnpm workspace with `server`, `client`, and `common` packages.
- Put code used by both apps in `common`. Code imported by `client` must work in a browser. Keep server-only code in `server`.
- `server` code never imports from `client`, and vice-versa. Though this has a narrow exception: frontend code may use `import type` from `server/api`.
- Only test files may load `server/testing`. They run on Node, and a project
  can add a second host for the same tests, as
  [testing](docs/agents/testing.md#a-second-test-host) says.
- Use the Node version in `.nvmrc` and the pnpm version in `package.json`.
  pnpm runs scripts on the Node version pinned in `devEngines.runtime`, so run
  Node through pnpm (`pnpm run …`, `pnpm exec node …`), not bare `node`. The
  `node` on your PATH may be a different version.
- In a project made from the template, do not change a file that
  `templateOwned` in `scripts/template-paths.json` lists. Describe the change
  to the person instead. It goes to the template first, and the project gets
  it with a sync. When the person agrees, report the gap as the `sync-template`
  skill says, so that the template learns of it. A path in `ownPaths` of
  `template-version.json` is the project's own. Only a person changes that
  list.
- A project takes template changes only from the template's `main`, with a
  sync. When a project needs a change of an open template pull request, merge
  that pull request first. Do not sync from a template branch, or point the
  sync at one.

## Start of a task

- Before the first task in a checkout, run `pnpm install`. When `pnpm` is
  missing, install it with the command in
  [setup](docs/agents/setup.md#requirements), then run `pnpm install`.
- Before you make a branch, run `git fetch origin`, and start the branch from
  `origin/main`: `git switch -c <name> origin/main`. A branch from an old
  `main` does not have the fixes that `main` got after it.
- When a session starts, a hook tells you if the branch is behind `main` on
  its remote. Do what it says.

## Coding standards

- For a user action, change UI state first. Run the business work asynchronously
  in `executeTask`. Keep the UI optimistic where possible. Correct state on a
  failure and show the error at the place of the change. Follow
  [optimistic UI](docs/agents/optimistic-ui.md). This is a pattern, not a helper.

- Avoid barrel exports. Do not add `index` files that re-export many modules.
  Import from defining modules. Use explicit exports from a `types.ts` when a
  feature needs to expose a public API.
- Avoid depth in function call stacks as much as possible. Unnecessary depth makes for
  very hard-to-grok code.
- Keep each file under 5,000 tokens (20,000 bytes). The pre-commit hook and
  `pnpm run check:file-size` in CI stop a change that adds a larger file or
  makes one grow, and the message says how to split the file. Plan the split
  before a change makes a file too large.
- For non-black-box tests (UI Logic integration, pure unit, and backend/HTTP
  entry tests), follow the risk-based coverage policy in
  [testing](docs/agents/testing.md#choose-the-test-by-risk). Use UI Logic
  integration (`setupLogicTest`) as the default layer for any behavior reached
  through the UI; do not drop to a backend entry test just to skip UI Logic.
  Use pure unit tests for stateless functions and backend/HTTP entry tests
  only for paths with no UI Logic entry point. Integration tests keep real
  application internals. No file pairing or numeric code-coverage quota
  requires a unit or integration test.
- Black box tests follow a separate coverage policy so a project can be
  rewritten or refactored safely against the suite. Every stable user-facing
  workflow must have black box tests, tracked by named workflow in
  `testing/e2e/black-box-coverage.json`. When you finish a change to a
  user-facing feature that is missing from the manifest or has `unstable`
  workflows, ask the person to confirm the feature's named workflows and
  whether each one is stable. If stable, write black box tests with
  `write-black-box-test` and mark each workflow `covered` in the manifest. If
  not stable (or if the person has not signed off on its workflows yet), file
  a beads issue (if none is open), record it as `unstable` with that issue ID
  so it stays visible in coverage warnings, and do not ask again while that
  issue stays open.
- When `pnpm run check`, `pnpm run pr:ready`, or a pull request report warns
  about missing or `unstable` black box coverage, or an open
  `black-box-failure` issue on `main`, tell the person directly in your reply
  without blocking their task.
- A request to fix a functional bug includes a focused regression without a
  second testing opt-in. Reproduce the failure, add or update the check, fix
  the cause, and verify the affected case. Report blocked reproduction.
  [Testing](docs/agents/testing.md#functional-bug-fixes) has the proof rules.
- A question alone is read-only. Explain or diagnose without editing files or
  running mutating commands unless the person also asks for a change.
  Cosmetic-only changes use visual checks, not incidental behavior tests.
- Do not add any new dependencies without explicit user authorization.
- Do not change the data model without the person's approval. A change to the
  data model is a new or changed migration, which implies a new or changed
  table, column, or rule between tables. When a task needs one, stop before you
  write code. Tell the person the change, the reason, the tradeoffs (if any),
  and wait for their answer.
- Write a comment only for what the code cannot say: the reason for a choice,
  a constraint that other code relies on, or what breaks when the code changes.
  Do not write a comment that the name, the types, or the next line already
  say. This applies to JSDoc also.
  - Keep: `// Without this listener, a failed connection stops the process.`
  - Do not write: `/** Create the account. */` on `createAccount()`.
  - When a comment only says what the code does, delete it, or give the code a
    better name.

## Writing

- Always talk and write in ASD-STE100 Simplified Technical English.
- Apply the `unslop` skill to all prose you write: documentation, code comments,
  commit messages, pull request descriptions, and replies to the user.
- Do not give the person an uncertainty that you can clear up yourself with a
  little more time. First look for the answer: read the code and the documents,
  run a command, read the help of a tool, or search the web. Ask the person
  only for a decision that is theirs, or for a fact that only they know. When
  you cannot find the answer, say what you checked. A clear and certain reply
  is more important than a fast one.
  - Do not write: "I must check if Codex supports this hook." Check the
    documentation of Codex, and give the result.

## Checks

- While you work, run `pnpm run typecheck` and `pnpm run lint` after
  TypeScript changes. Run the focused tests that protect the behavior you
  change, such as `pnpm run test:feature src/features/<feature>/<file>.test.ts`.
  This builds `server` and `common` first, because app tests load their build.
  `pnpm run check` uses `ci:checks` for the default local checks, not the full
  product suite. Explicit app test commands remain available for focused work
  and CI. Coverage is optional diagnostic output, not a gate.
- Run `pnpm run check` before you push, and before you tell the person that
  the work is done. Each push to a pull request that is ready for review
  starts CI and the agent review, so a failure that CI finds costs a second
  review.
- Run `pnpm run build` after changes to compiled code or package exports.
- The full black box suite in `testing/e2e/scenarios/` runs in
  `.github/workflows/black-box-suite.yml`, called by the project's
  `.github/workflows/black-box-schedule.yml` on a schedule (each day at
  00:00 UTC in a new project) and on manual dispatch. Local `pnpm run test:e2e`
  runs (one scenario or the full suite) are available whenever someone wants
  to run them, and are not required for PR preparation or template sync.
- Check `git status` before and after edits. Preserve changes unrelated to the task.
- Open a pull request only when the person asks for one. Open it ready for
  review unless the person asks for a draft. Push to `main` only when the
  person asks for that push. Otherwise push work to separate `feature/*`
  branches.
- Draft pull requests run no CI. Complete the local checks and mechanical
  finalization before opening a ready pull request. To ship a ready pull
  request with local agent-review sign-off (so CI skips its models), open a
  draft pull request first (which triggers no CI) and run `pnpm run pr:ship`.
- `pnpm run pr:ship` merges `origin/main`, runs `review:local` (with the pull
  request's title and description), and runs the local CI checks that mirror
  `ci.yml` (`ci:checks` or `ci:checks:fast`, plus `test:app`,
  `test:browser --forbid-only`, and `test:live-start` whenever their input hash
  in `scripts/ci-inputs.ts` differs from `origin/main` and earlier passed
  hashes, plus an optional `ci:local:project` script). It then posts
  the local review sign-off, pushes `HEAD`, and marks a draft pull request ready
  in one pass. CI still runs `Checks`, plus `Script tests`, `Tests` shards, and
  `Browser tests and live start` whenever their input hashes are uncached, as
  the merge gate. `pr:ship` does not run `review:local` or the local CI checks
  again when they passed at the same head (with the same pull request title and
  description for the review).
- `pnpm run pr:ready evidence` remains available to read the CI browser check
  status of a published ready pull request, without replacing CI as the merge
  gate.
- To push a new commit to a pull request that is ready, run
  `pnpm run pr:push`, not `git push`. It runs the merge, the review, and the
  local CI checks, posts the sign-off, and then pushes.
- Only `pnpm run pr:ship`, `pnpm run pr:push`, or the Swamp workflow
  `pr-ship` posts the sign-off of the local review, after `review:local`
  passed at the head.
  Never post or copy its marker (`agent-review-local-pass`) by hand. With the
  sign-off of a maintainer, the agent review in CI skips its models for that
  head.
- When the "Agent review" check of a pull request fails, tell the person about
  each finding. Change the text only where a finding is correct. Do not run
  the review again to get a different result.
- After a fix for an agent review finding is pushed, reply with the commit
  and the checks that passed. The review verifies the fix and records its
  status. Resolving the line conversation after that is optional, because no
  rule requires resolved conversations before a merge.
- Only a configured maintainer approves a finding whose rule permits
  approval. The owner can approve findings in the task thread, by ID or by
  kind, such as "approve F1 and F3" or "accept all new documents". Before the
  owner decides, explain each finding: its rule, the quoted text, and what an
  approval means. After the approval, run `pnpm run review:approve <IDs>` with
  the owner's GitHub login. On a CI review of the head, it checks the boxes
  and adds the `agent-review-accepted` label, so the check reads the boxes
  with no model run. On a local review with no CI review of the head yet, it
  saves the approval locally so `review:local`, `pr:ship`, and `pr:push` can
  pass and carry the approval in the sign-off. Do not edit the master comment
  by hand. Never check a box to report a fix, and never for a finding that the
  owner did not approve. When approving on GitHub, reply on the pull request
  with the IDs and where the owner gave the approval.

## Issue tracking

Each project keeps its issues and its open work in beads, a command-line
issue tracker. [Beads](docs/agents/beads.md) describes it.

- Run it as `pnpm exec bd`. `package.json` pins its version, so all persons
  and agents use the same one. When `bd` says "no beads database found", do
  the steps of
  [Join a project that uses beads](docs/agents/beads.md#join-a-project-that-uses-beads).
- Do not run a bare `bd init`. It sets `core.hooksPath`, and Git then does not
  run the secret check. To turn on beads in a new project, run
  `pnpm run issues:init`.
- This section replaces the agent instructions of beads. Do not run
  `bd prime`, `bd setup`, `bd hooks`, or `bd remember`.
- Run `pnpm exec bd dolt pull` before your first `bd` command in a session.
  Run `pnpm exec bd dolt push` after you create, change, or close an issue.
  These two commands change only the issues, so they need no request from the
  person. When a push fails because the remote has new changes, pull, and then
  push again.
- Never run `bd dolt push --force`. It replaces the issues on the remote, and
  the other persons lose their changes.
- When the project copies its issues to GitHub Issues, beads keeps the
  original. Update GitHub only with `pnpm exec bd github sync --push-only`.
  Then run `pnpm exec bd dolt push`, because the sync writes the GitHub link
  into each new issue. Do not run `bd github sync` without `--push-only`, and
  do not run `bd github pull`. A pull writes the GitHub data over the issues
  in beads, and it replaces their assignees. Give the token in
  `GITHUB_TOKEN`, for example with `export GITHUB_TOKEN=$(gh auth token)`. Do
  not set `github.token` with `bd config set`. That command writes the token
  into `.beads/config.yaml`, and git tracks that file.
- Do not put secrets or private data in an issue. The secret check and the
  agent review do not see issues.
- When you find a problem outside your task, file an issue, and then continue
  with your task. Do not fix the problem in the current branch unless the
  person asks. Give the issue a title and a description that an agent in a new
  session can act on. Tell the person the ID of the issue.

  ```sh
  pnpm exec bd create --title="..." --description="..." --type=bug|task|feature --priority=2
  ```

  The priority is 0 (critical) to 4 (backlog).

- For work that needs more than one session or more than one pull request,
  make an epic with one child issue for each step. Do not write a plan file.
  Give each step a description that an agent in a new session can act on.

  ```sh
  pnpm exec bd create --type=epic --title="..." --description="..."
  pnpm exec bd create --parent=<epic ID> --type=task --title="..." --description="..."
  pnpm exec bd dep add <step> <step that must come first>
  ```

- At the start of work, `pnpm exec bd ready` lists the open issues that
  nothing blocks, and `pnpm exec bd show <ID>` shows one issue. Claim the
  issue that you start with `pnpm exec bd update <ID> --claim`, so that no
  other agent takes it.
- Put a design choice for one step in its issue, with `--design="..."`. A fact
  or a decision that the code depends on goes in `docs/agents/`.
- When your work completes an issue, close it:
  `pnpm exec bd close <ID> --reason="..."`.
- A task that one session finishes needs no issue. The task list of your agent
  tool is enough, and it writes no file.

## Project documentation

- Before changing, adding, moving, or deleting code in any workspace, read [docs/agents/code-architecture.md](docs/agents/code-architecture.md) and follow its rules.
- Before changing a table, a migration, or a transaction, read [docs/agents/database.md](docs/agents/database.md) and follow its rules.
- Before you write or change UI in `client`, read [docs/agents/ui-components.md](docs/agents/ui-components.md) and use the `ui-design` skill.
- Before writing or changing a test, read [docs/agents/testing.md](docs/agents/testing.md) and follow its rules.
- Use [docs/agents/README.md](docs/agents/README.md) to find project reference documents.
- Add stable project facts and decisions under `docs/agents/`, or under `docs/agents/project/` in a project made from the template. Update the relevant document when those facts change.
- A document in `docs/agents/` says how the system works and why. Steps to do, phases, checklists, and the status of work go in beads.
- Use a `SKILL.md` only for a repeatable task workflow. Keep general project rules and reference documents out of skills.
- When each step of a workflow needs no judgment, put the steps in a script in `scripts/`, with tests, and add a Swamp workflow in `workflows/` that runs it. Its skill then names the workflow, and has only the steps that need judgment. The `sync-template` skill is the model, and [setup](docs/agents/setup.md#swamp) describes Swamp.
- Put new repository skills in `.agents/skills/<name>/`. For each skill, add a Git-tracked symlink at `.claude/skills/<name>` that points to `../../.agents/skills/<name>`, so Codex and Claude Code use the same files.
