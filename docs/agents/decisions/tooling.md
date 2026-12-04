# Tooling and template sync decisions

- **pnpm runs scripts on a pinned Node version.** `devEngines.runtime` makes pnpm
  download and use the version in `.nvmrc`, whatever `node` is on the PATH.
  Agents, people, and CI therefore run the same version.
- **`pnpm run dev` runs compilers in watch mode, not a TypeScript runner.**
  Node cannot run this source directly: imports name `.js` files, and classes
  use parameter properties. So `tsc --watch` writes `dist`, and `node --watch`
  restarts the server when `dist` changes. Builds are incremental, so the watch
  build that starts after the first build writes nothing, and the server
  starts once. The Vite dev server holds each API request until the backend
  answers its health route, so a request during a restart waits and does not
  fail.
- **React Compiler compiles the frontend, and a component that it cannot
  compile fails the build.** Components keep no memos, so the compiler does the
  memoization. Without `panicThreshold: "all_errors"`, the compiler skips such
  a component and gives no message. In Memex, 105 components lost their
  memoization in this way. The Babel plugin runs through `@rolldown/plugin-babel`,
  because the Rust compiler of `@vitejs/plugin-react` is experimental. It uses
  Babel 7, because `babel-plugin-react-compiler` 1.0.0 fails on default values
  in destructured props when it runs on Babel 8. The cost: `vite build` takes
  about 3.7 s, not 0.75 s.
- **Development uses an embedded PostgreSQL from the `embedded-postgres`
  package.** It needs no setup on a new machine, its version is pinned in
  `package.json`, and its data is in the checkout, so each Git worktree has
  its own data. Docker is not used, because it is slow on the team's Macs.
  PGlite is not used, because the tests already run on it, and development is
  the only place where the `pg` driver runs before production. The costs: all
  releases of the package are marked beta, its binaries come from a
  third-party build, and it needs an install script, which
  `pnpm-workspace.yaml` allows for four platforms.
- **Tests and development run the PostgreSQL major version of production, 18.** A newer major in PGlite or `embedded-postgres` lets SQL pass in tests
  that production rejects, and it makes each deploy upgrade its database.
  `renovate.json` therefore holds `@electric-sql/pglite` below 0.6.0
  (PostgreSQL 19) and `embedded-postgres` below 19. A project that does not
  run Renovate has no `renovate.json`, and gets these updates from the
  template with a sync. Change the major in tests,
  development, and production together.
- **`pnpm run check` builds once, then runs non-browser checks concurrently.**
  After `common` and the backend are built, no step depends on another. Each
  step is a `check:<name>` script. Every step runs to the end even when one
  fails, and the output ends with a list of the steps that failed. Application
  tests run through explicit selections, the `pr:ready` local CI loop, and CI,
  not `pnpm run check`.
- **The choices of how CI runs its jobs are in [CI](../ci.md).**
- **A script takes template changes, and a Swamp workflow runs the script.**
  An agent that followed a skill did this work before, and no two runs were
  the same. `scripts/sync-template.ts` now has each step and each rule, and
  has tests. The workflow in `workflows/` only gives the order of its
  commands. The rules are not in Swamp models, because each Swamp command
  needs an account at swamp-club.com. CI and a person without an account can
  run a Node script, and cannot run Swamp. One step still needs judgment, a
  conflict that no rule resolves, and the script stops there.
- **In a project, a hook stops an agent's edit of a file that comes from the
  template.** `templateOwned` in `scripts/template-paths.json` lists the
  files. An edit in the project makes the next sync conflict, and the rules
  for agents and for the architecture are then different in each project.
  The list has `.oxlintrc.json` also, because it turns each lint rule on and
  sets its options, and an agent can turn off an architecture rule there. It
  also has the shared files of the test fixture. The first project changed its
  copies of them for its own features, so each template change to them conflicted in a
  sync. A project now changes its test app in `core/tests/index.ts`, gives a
  test its inputs through `backendOptions`, and lists its PGlite extensions in
  `core/database/pglite-extensions.ts`, which it owns. The same
  `core/tests/index.ts` holds the test database and the test sign-in, so a
  project on another engine or sign-in method keeps the owned fixture. In
  Claude Code the hook asks the person. In Codex it refuses the edit, because
  Codex does not support "ask" yet. Codex reports such a hook as failed and
  makes the edit. The hook does not see a file that a shell command writes,
  so it stops a mistake and does not lock the files.
- **A project keeps its own rules in `docs/agents/project/rules.md`, and the
  template has no such file.** `AGENTS.md` comes from the template, so a rule
  for each task had no place in a project. One bare line in `AGENTS.md` loads
  the file in both agents. The line has no backticks, because Claude Code does
  not expand an import in a code span. A file that the template shipped would
  reach each project once, and then the project owns it.
  With no file, an absent file is the normal case, and both agents ignore it.
  `AGENTS.override.md` is not an option, because Codex reads it in place of
  `AGENTS.md`.
- **`decisions.md`, `setup.md`, and `docs/agents/README.md` come from the
  template, and a project's text goes in `docs/agents/project/`.** In 164
  template commits, these three files took 77 file changes, and the first
  project edited the same files, so a change could conflict in each sync.
  Prettier also padded each table row when a project changed one cell. With no
  project text in them, a template change has nothing to conflict with. A project that already wrote in them makes one commit that
  moves the text. `start-project` also stopped changing `docs/agents/README.md`.
  A row names a file that only the template has, in plain text, so the document
  is true in both places.
- **A project reverses a template decision only in a list that a person
  approves.** Before this list, a project that had a good reason to differ had
  no allowed text. An edit of an owned file conflicts at the next sync, and a
  project file that says that it wins breaks the `override` review rule.
  `docs/agents/project/reversals.md` is the one exception to that rule, so the
  reversal stays visible, with its reason and its approver. The list is for one
  rule at a time. A project on another stack replaces a whole document. The file
  is in `personOnly`, so the hook and the CI check guard it as they guard an
  owned file. The agent review also reports each entry, but the review does not
  run in a project with no secrets, so it cannot be the only guard.
- **A project adds to the lint rules in `lint.project.json`, at the root.** Each
  project with a worker or a shared feature edited `.oxlintrc.json` before. The
  file is outside `lint/`, because the hook and the CI check treat each file in
  that directory as owned. It has no `vendors` key, because a stricter rule needs
  no help from the template: a second oxlint run does it. So each key loosens a
  rule, except `removedNames`, which refuses names that the project deleted.
  `personOnly` makes each change a person's decision. A shared feature
  of a project imports only the template's shared features. Other features import
  it, so an import back can start a cycle, and a list of all features cannot turn
  off the boundary rule.
- **A CI check finds each change to those files in a pull request, and a
  maintainer approves it with a label.** The check sees what the hook does
  not, such as a file that a shell command wrote. Its trigger is
  `pull_request_target`, so it runs as it is on `main`, and an agent cannot
  make it pass with an edit of the workflow in the pull request. The
  maintainers are in a repository variable, which a pull request cannot
  change. A check for admin permission does not work, because in the first project,
  each collaborator is an admin. The approval is a label and
  not a review, because a review event runs the workflow file of the pull
  request, which the pull request can change. A new label starts the check
  again, so the person does not have to. GitHub's code owners
  and branch protection would do the same with no script, but a private
  repository on the Free plan has neither. After a push, the check compares
  the pull request's own diff of each of those files before and after the
  push, and not the two head commits. A compare of the two head commits also
  has each change that came in from `main`. A sync almost always changes
  those files, so the label would go each time a contributor brings `main`
  into the branch.
- **A project takes over a template path with one list in its version file.**
  `ownPaths` in `template-version.json` is the one list that the sync, the
  hook, and the CI check read, so a path that a project replaced or deleted
  stops no sync. A project cannot use `templateOwned` for this, because a sync
  reads the lists from the template. Separate lists for a deleted and a
  replaced path add nothing, because a sync treats both in the same way. An
  entry ends each template update to its path, so it is for a replaced path,
  and not for a small edit that a cherry-pick can merge. The `own` command needs
  a terminal, because the hook does not see a shell command. The list cannot
  name a check that keeps a project on the template, so a fix to such a check
  reaches each project.
- **A hook tells the agent when its branch is behind `main`.** In the first
  project, a contributor's branch started from the `main` of the day
  before. Its pull request then listed a bug as open that `main` had fixed an
  hour before the branch's first commit. `AGENTS.md` asks for a fetch before
  each new branch, and the hook checks the branch at the start of each
  session, in Claude Code and in Codex. It compares with the `main` of the
  remote that the branch tracks, so a template branch in a project's
  repository compares with the template, and not with the project. A CI check
  cannot do this, because GitHub does not run it again when `main` moves, and
  the Free plan cannot require a branch to be up to date.
- **`pnpm run check` fails on a migration of a branch that changes a table that
  another migration of the branch creates.** An agent wrote a new migration
  for each step of its work, so one pull request had migrations that changed
  the tables of its own earlier migrations. The rule names that exact
  problem. A limit on the number of new files does not. Such a limit stops a
  pull request with three features, and it lets one file mix them. The check
  finds the table names in the SQL with patterns, which works because each
  migration is plain SQL. A SQL parser would be a new dependency.
- **A database keeps a hash of each migration that it ran.** Kysely records
  only the names, and does not run a migration again. So a development
  database that ran an older version of a file gives no error, and its schema
  differs from the files. The tests still pass, because each one starts from a
  new database. The hash is of the SQL that the migration sends to a driver
  that sends nothing, so a new compiler or formatter does not change it.
- **The rules for the database are in a file of their own.** `database.md`
  holds the transaction and schema rules, and `code-architecture.md` names no
  database. A rule that is false on another stack is otherwise false text in a
  file that a project cannot change. With one file, a project on another
  database replaces that file, and the other documents stay true for it. The
  cost for the default stack is one more file to read for database work.
- **`hasDeployedDatabase` decides if a merged migration can change its SQL.**
  Before the first deploy, such a change costs only a new development
  database, and the history stays short. After it, the change never reaches
  the deployed database. A change that sends the same SQL, such as a new code
  comment, is allowed after a deploy too, because the database does not see
  it. The check compares the statements with the same hash as the database.
  The value is in a file that the check reads. When nobody sets it at the
  first deploy, the hash still stops the migration of a deployed
  database that ran an older version of a file.
- **One command turns on beads.** A bare `bd init` sets `core.hooksPath`, and
  Git then does not run the secret check. It also tells agents to file an issue
  before each change. An agent can run it from its own global rules, and the
  flags that stop both are hard to remember. `pnpm run issues:init` holds the
  flags and the clean-up of the commit, so nobody needs the bare command. It
  fails when `core.hooksPath` is set after all.
- **`pnpm run check` runs the secret check on each commit of the branch.** The
  pre-commit hook was the only place that ran it, and `core.hooksPath` turns the
  hook off with no message. A scan only in CI finds a secret after the push, so
  `pnpm run check` runs it, because `AGENTS.md` requires that before a push. It
  reads each commit and not the diff of the branch, because a later commit that
  deletes a value leaves it on GitHub. A person accepts a value with a line in
  the commit message, because CI has no way to get an environment variable from
  one commit, and the line stays with the value through a rebase.
- **Two models review each pull request for rules that no script can check,
  and the check fails on a finding.** In the first project, a pull
  request wrote that its plan doc was correct where the data model doc disagreed, and
  did not correct the data model doc. No static analysis could catch this.
  In a test on that project's pull requests in October
  2026, Claude Opus and Codex found different problems. In the largest pull
  request, all runs together found 16 problems. Opus found 8, Codex Sol found
  7, and the two together found 12. Codex Astra found 9, but costs more. A run
  for each rule found a different set of problems, and not a larger one, for
  almost twice the price, so one run checks all the rules. The general rules come
  from the template, and each project adds its own rules in a file that it
  owns, because the needs of a review differ between projects. The models
  also read the title, the description, and the commit messages of the pull
  request, so that a rule can ask for the reason of a change there. A reason
  for each change in the documents would fill them with history. A model can
  also give up to three notes about a problem that no rule covers. Notes do
  not fail the check, so that a failed check always means a broken rule, and
  a note that comes back often can become a rule. The check fails and does
  not only comment, because a comment is easy to miss on a pull request whose
  checks pass. The trigger is
  `pull_request`, because the reviewers must read the files of the pull
  request. A pull request can then change the workflow, but that change fails
  the template-owned check.
- **Codex runs on a ChatGPT login and not on an API key.** Both models then
  run on a subscription, with no bill for each review. OpenAI's
  `codex-action` takes only an API key, so the workflow runs the Codex CLI
  itself. Codex refreshes the login about every 8 days, and the old refresh
  token then stops working. So the workflow saves the new login in the secret
  after each run, with a personal access token, and runs one Codex job at a
  time. A self-hosted runner would keep the login on its disk with no token,
  but it needs a machine.
- **A sync is a list of cherry-picks, and never a merge.** A project is
  without some of the template's files, and a person can leave one commit
  out. A merge cannot do that, and it marks each template commit as
  taken. A cherry-pick also shows one conflict with the one commit that
  caused it. Git does not record which commits a project took, so
  `template-version.json` does.
- **A sync merges `package.json` by its keys.** Git merges by lines, and the
  dependencies are one line each, in order. A template update of one
  dependency and a dependency that the project added on the next line are
  then a conflict, in each weekly update. By keys, they are changes to two
  different keys, and no conflict.
- **A sync keeps the project's lockfile when the template's change does not
  apply to it.** `pnpm install` then brings the lockfile up to date with the
  direct dependencies. The cost is that the project does not get the
  template's updates of indirect dependencies. A project with dependencies of
  its own has a different lockfile, and no merge of the two files is correct.
- **`pnpm run check` compares each pnpm version with `packageManager`.** pnpm
  runs the version in `devEngines.packageManager`. When that field was
  12.6.0 and `packageManager` was 12.8.2, people and CI ran 12.6.0, and
  nothing reported it. The check also reads the `version` input of each
  `pnpm/action-setup` step in a CI workflow. A cherry-pick can change one of several equal lines and
  report no conflict. A project took the template's three CI jobs before the
  template's pnpm update. The sync then gave the new version to one job of
  three, and the pnpm setup step failed in the other two. Only CI found it,
  because no other check reads a workflow file.
- **Swamp's telemetry is off for the repository.** `telemetryDisabled: true`
  in `.swamp.yaml` applies to each person who runs Swamp here. With telemetry
  on, Swamp sends the names of commands, workflows, and steps to
  swamp-club.com, with the key of the person's account. No part of the
  project needs that data flow, and a project with strict rules for its data
  must be able to name each flow to a third party. Swamp still contacts
  swamp-club.com to check the account.
