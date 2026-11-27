# Changes from the template

`template-version.json` is in a project that started from the template. It
names the template, and the last template commit that the project has.

`pnpm run template:sync <command>` takes the later commits of the template
into the project. The `sync-template` skill has the order of its commands, and
[`scripts/sync-template.ts`](../../scripts/sync-template.ts) describes each
one. `pnpm run template:sync plan --target <full SHA>` fetches template `main`,
checks that it contains the approved commit, and pins that target in the Git
directory's `template-sync-target.json`. It changes no source file. With no
target and no existing pin, `plan` pins the fetched `main` tip. With an
existing pin, it keeps that SHA, even after another fetch or a `main` update.

`apply`, `verify`, and `finish` use the same pin, including after a conflict
or a script restart. `finish` fetches `main` again to check membership, not to
advance the target. An explicit new target requires the previous sync to
finish at a clean checkpoint. A branch-only commit is not a valid target.

Sync has two phases. First apply the changes, install dependencies, run local
checks, then run `finish`. That step checks ownership and commits any changed
lockfile and the template version. It records the final source head beside
the target and reports remote verification pending. Local finalization is
not remote verification, and cannot require proof for a commit it has yet
to create.

After authorized publication of that final head as a draft, run
`pnpm run template:sync verify evidence`. It invokes the same authenticated,
read-only `gh` consumer as `pnpm run pr:ready evidence`, described in
[CI](ci.md#draft-publication-and-readiness). The compatibility command
`verify browser` also consumes remote evidence, never local E2E. Pending,
failed, skipped, and stale evidence fail verification. The consumer changes
no source file and creates no commit. A later source commit or lockfile
change requires another `finish` and evidence for the resulting head.

`apply` takes the commits one at a time, and the template can have merged
them in another order. A file from the template can then end the sync with a
text that no conflict showed. So `finish` compares each file in
`templateOwned` with the template at the commit that the sync reached. It
stops and names each file that differs, that the template has and the project
does not, or that the project has and the template does not. It skips a path
in `ownPaths`, and a file that `apply` leaves out, such as a file of the
removed example. To go on, take the template's file with
`git checkout <commit> -- <path>` and commit it. When the project must keep
its file, ask the person to run `pnpm run template:sync own <path> "<reason>"`.

### Rules of one project

`AGENTS.md` comes from the template, so a project writes its own rules for each
task in `docs/agents/project/rules.md`. A bare line in `AGENTS.md` loads that
file. Claude Code expands the `@` import when it loads `AGENTS.md`, and Codex
opens the file because the line tells it to. When the file does not exist,
neither agent shows an error.

A `CLAUDE.md`, `.claude/CLAUDE.md`, or `CLAUDE.local.md` in the working
directory or above it stops Claude Code from reading `AGENTS.md`, so it then
reads neither file. This includes a personal `CLAUDE.local.md`. Put the line
`@AGENTS.md` in such a file. Claude Code before version 2.1.277 reads only
`CLAUDE.md` files, so it needs the same line.

### Exact versions

The template pins exact versions of Node, pnpm, TypeScript, and each package.
A pin gives each machine and each CI run the same build. It does not tell a
project which version its host must run.

The template follows the newest patch of the newest Node LTS line, and the
newest TypeScript major version that passes `pnpm run check`. A project gets
these versions with a sync.

A project can stay on an older version when its host or a tool needs that.
Keep the older value, and write the reason in the project's documents. `apply`
stops at each template update of that value, because both sides changed it.
Resolve the stop in favor of the project. For Node, keep `.nvmrc`, `engines`,
and `devEngines.runtime` equal. `scripts/check-node-version.ts` compares those
values with each other, and not with the template.

A project can also remove a package that it does not use. A sync keeps the
package out of the project, and prints its name when the template updates it.

### Swamp

The workflows in `workflows/` run those commands in order, with
[Swamp](https://github.com/swamp-club/swamp). Swamp is optional. Without it, a
person or an agent runs the same commands, and the result is the same.

- Install Swamp one time on each machine:
  `curl -fsSL https://swamp-club.com/install.sh | sh`.
- Each Swamp command needs an account at swamp-club.com, also for a run on
  your own machine. `swamp auth login` signs in, and makes the account the
  first time.
- A clone needs no other setup. `.swamp.yaml` in the repository makes it a
  Swamp repository, and has the ID of the repository for Swamp.
- Run a workflow from the root of the repository:
  `swamp workflow run sync-template`.
- When a step fails, correct the cause. Then run that step again, and each
  step after it, with the command that Swamp prints:
  `swamp workflow resume sync-template --run <run id>`.
- Swamp keeps a record of each run in `.swamp/`, which Git ignores.
  `swamp workflow history get sync-template` shows the last run.
- Swamp's telemetry is off for this repository, with
  `telemetryDisabled: true` in `.swamp.yaml`. With telemetry on, Swamp sends
  usage data for each command to swamp-club.com, with the key of your
  account. The data has the command, the names of the workflow and its steps,
  the duration, and the error when a command fails.

### Files that come from the template

`templateOwned` in
[`scripts/template-paths.json`](../../scripts/template-paths.json) lists the
files that a project takes from the template and does not change, such as
`AGENTS.md`, the documents in `docs/agents/`, the lint rules, and
`.oxlintrc.json`, which turns the lint rules on. A change to one of them goes
to the template first. A project's own text goes in `docs/agents/project/`.

In a project, a hook stops an agent's edit of one of those files. Claude Code
asks you first. Codex refuses the edit, and its agent describes the change to
you. The hook does nothing in the template, and nothing while a sync waits at
a conflict.

Codex runs the hooks of a repository only after you trust them. Codex asks
the first time, and again after each change to `.codex/hooks.json`.

The "Template-owned files" check of CI fails a pull request that changes one
of those files. It passes when a maintainer opened the pull request, or when
a maintainer added the `template-change-approved` label after a review. A
later push that changes the pull request's own change to one of the files
removes the label. A merge or a rebase of `main` into the branch does not
remove it, unless `main` changed lines next to that change. When the check
removes the label, its log names the files and links to the changes of the
push. The check does nothing in the template.

The hook and the check treat the files in `personOnly` the same way. Those
files are the project's own, but they can loosen a rule. `reversals.md` in
`docs/agents/project/` is such a file. See
[Reverse a decision](README.md#reverse-a-decision).

Set the maintainer variable and the approval label on GitHub one time,
after the first push.

```sh
gh variable set TEMPLATE_MAINTAINERS --body "<login>,<login>"
gh label create template-change-approved --color 0e8a16 \
  --description "A maintainer approved a change to a file from the template"
```

`TEMPLATE_MAINTAINERS` has the GitHub logins of the persons who can approve
such a change. A pull request cannot change the variable. Without it, the
check fails each change to one of those files. On the GitHub Free plan, a
failed check does not stop a merge. With a paid plan, make "CI passed",
"Template-owned files", and "Agent review" required in the branch protection
of `main`. Do not require another job of `ci.yml`, because GitHub counts a
skipped job as passed. Do not require a workflow with a path filter, because
most pull requests get no result from it and stay blocked.

### Lint rules of a project

`.oxlintrc.json` and `lint/` come from the template. A project adds to them
without an edit.

For a new rule or a stricter option, run oxlint a second time with a config of
the project. A second run cannot weaken the first. Write
`.oxlintrc.project.json` at the root:

```json
{
  "plugins": [],
  "categories": { "correctness": "off" },
  "jsPlugins": ["./lint/stack-plugin.ts"],
  "rules": {
    "stack/vendor-imports": [
      "error",
      {
        "vendors": [
          {
            "packages": ["stripe"],
            "allowedIn": ["^features/[^/]+/services/"],
            "where": "a Service implementation"
          }
        ]
      }
    ]
  }
}
```

Keep `plugins` and `categories` as they are here. Without them, the second run
repeats oxlint's default rules without the overrides of the first run. A rule
of the project's own goes in a plugin file outside `lint/`, and its path goes in
`jsPlugins`.

Then add this script to the root `package.json`. `pnpm run check` runs each
`check:*` script:

```json
"check:project-lint": "oxlint -c .oxlintrc.project.json --deny-warnings server client common"
```

To allow more, add `lint.project.json` at the root. It adds to the lists of
the template's lint rules, and it cannot remove a value. A project with no
file has the template's rules. Each key is optional:

- `roles`: role directories for each feature.
- `rolesByFeature`: role directories for one feature, such as
  `{ "rides": ["tiles"] }`.
- `srcRootFiles`: files at the top of `src/`, such as a second entry point.
- `compositionFiles`: files that may import and construct across features.
  Three lint rules skip such a file.
- `sharedFeatures`: features that each feature may import. Such a feature
  imports only `core` and `api`.
- `sharedRoles`: role directories whose files may import the same role of each
  feature, such as `["black-box-tests"]` for old page objects that a test of
  another feature uses.
- `noCacheRoutes`: write routes that change no cached data, each with its
  reason. It adds to the template's list in `lint/api-route-lists.json`.
- `localLoads`: frontend files whose Logic loads server data itself, each
  with its reason, as [Server data in UI Logic](ui-server-data.md#where-server-data-lives)
  says.
- `removedNames`: names that the project deleted, which no code may use
  again. This key makes lint stricter.

An unknown key stops lint. The file has no `vendors` key, because a vendor rule
is stricter, and it goes in the second run.

Each key except `removedNames` loosens a rule, so a person decides each
change to the file.
`personOnly` in
[`scripts/template-paths.json`](../../scripts/template-paths.json) lists it. The
hook and the "Template-owned files" check treat it as they treat a file from the
template, and the agent review reports each change.

### Paths that a project takes over

A project can replace or delete a path that the template has, such as the
database files on another engine. Each template change to that path then stops
a sync. `ownPaths` in `template-version.json` ends those stops:

```sh
pnpm run template:sync own server/src/features/core/database/ "D1 on Workers"
```

It records the path and reason in one commit. Put several paths before
`--`: `own <path> <path> -- "<reason>"`. A path that ends with `/` is a
directory. A person runs one command at a time, at a terminal.

After that:

- A sync leaves out each template change to the path. `plan` names the files
  that a commit loses, and `finish` counts them. `finish` does not compare the
  path with the template.
- The hook and the "Template-owned files" check treat the path as the
  project's own.
- The project gets no template fix to the path. So use an entry for a path
  that the project replaced or deleted. A small local edit needs no entry,
  because a cherry-pick merges a template change next to it.
- A file entry does not follow a template rename, because a sync sees a new
  file at the new path. Use a directory entry where the template can move
  files. `plan` shows the new path.

A project cannot take over the checks that keep it on the template. These are
the sync scripts, the lists of paths, the secret check, the check of owned
files with its workflow, and `.agents/hooks/`. Each project must get the fixes
to them, so each sync command refuses an entry that names one.

A person also changes `template-version.json` by hand when necessary. The hook
stops an agent's edit of that file, and the "Template-owned files" check needs
a maintainer or the label for a pull request that changes it. To give a path
back, delete its entry. Later template changes then reach the path, and the
changes that the project left out do not, so copy the file from the template
first.

### Old black box tests of a project

The template removed its Playwright black box specs from
`client/src/features/*/black-box-tests/`, with the `legacy` status of
`testing/e2e/black-box-coverage.json`. Its black box tests are now only in
`testing/e2e/scenarios/`. The template moved the other files of those
directories: the fixture to `client/src/features/core/tests/browser/browser-test.ts`,
each `*.screens.ts` file to its feature's `screens/`, and the component
library specs to `core/tests/browser/`.

A project that migrated its own specs takes these changes as they are. A
project that keeps its old specs for a time does these steps:

1. Ask the person to take the old directories over, before `apply` reaches
   the template commit that removed them:
   `pnpm run template:sync own "client/src/features/*/black-box-tests/**" -- "<reason>"`.
   The sync then keeps the old files, and adds the moved files at their new
   paths.
2. Delete the old copies of the moved files: each `*.screens.ts` file and
   `client/src/features/component-library/black-box-tests/`. Change each old
   spec to take `test` from `core/tests/browser/browser-test.ts`, and delete
   the old `core/black-box-tests/black-box-test.ts`. The old fixture imports
   `server/testing`, and lint allows that import only in
   `core/tests/browser/`. `browser-test.ts` is starter code, so the project
   can add a fixture that its specs need, such as `failDismissal`.
3. Ask the person to add `"roles": ["black-box-tests"]` and
   `"sharedRoles": ["black-box-tests"]` to `lint.project.json`. The template
   does not allow the directory, and its page objects import across features.
   The `testing/black-box-tests` rule does not read a spec or page object
   outside `testing/e2e/`, so no other lint change is necessary. A project
   that wants stricter rules for them adds a second oxlint run, as
   [Lint rules of a project](#lint-rules-of-a-project) says.
4. Remove each `"legacy"` workflow from the manifest, or mark it `"unstable"`
   with a beads issue. `check:black-box-coverage` stops on a `legacy` entry,
   and it reads no spec. Old specs therefore give 0% coverage, and the
   feature shows as missing until it has scenarios.
5. `pnpm run test:browser` still runs each `*.spec.ts` under
   `client/src/features/`, so the old specs run with the build checks.

The project owns `.github/workflows/black-box-schedule.yml`, which calls the
template's `black-box-suite.yml`. Change its `cron` line to run the suite at
another time, or delete the file to stop the scheduled runs. Keep the
`permissions` of its job, because the suite's `notify` job needs
`issues: write`. Do not add a `concurrency` group to it, because the suite
has one.

### Rename of the workspace roots

The template renamed `frontend/` to `client/`, and `backend/` to `server/`.
The packages are now `client` and `server`. Three template commits make the
change. The first brings the new sync rules, so `apply` starts again with
them after it takes that commit. The second commit only moves the files.
`apply` does not cherry-pick it. It moves each old root of the project with
`git mv`, with each file that only the project has, and commits the move as
the pick of that commit. It also changes the old roots in `ownPaths` of
`template-version.json`, and `finish` commits that file. The third commit
changes the references, and `apply` takes it as edits. The first `plan` runs
the old rules of the project, so it does not show the move.

To compare the paths of a commit before the rename with the template's
lists, the sync gives each path the new root first.

The sync does not change a file that the project wrote or owns, such as a
file in `projectOwned`. At its end, `apply` lists each such file that still
names `frontend/`, `backend/`, or one of them in `pnpm --filter`. Change
those references, for example in the project's own scripts, documents, and
CI, and commit them before `verify check`. A project that renamed its roots
before the sync gets no move and no list.

### Old sync checks

The current template has no `template:check-scripts` command or
`template:sync` check in `pnpm run check`. If a project still has those old
checks, remove them when it takes the current scripts and package scripts
through a sync. The protected workflow checks changes to the sync scripts
as template-owned files.
