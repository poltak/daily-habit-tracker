# Changes from the template

`template-version.json` is in a project that started from the template. It
names the template, and the last template commit that the project has.

`pnpm run template:sync <command>` takes the later commits of the template
into the project. The `sync-template` skill has the order of its commands, and
[`scripts/sync-template.ts`](../../scripts/sync-template.ts) describes each
one. `pnpm run template:sync plan` changes no file. It fetches the template
and lists the new commits.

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

For each changed `sharedStarter` file, record a short reason in
`docs/agents/project/template-changes.json`. Use repository-relative file
paths as keys and reasons as string values, for example:

```json
{
  "frontend/src/features/core/ui/routes.tsx": "Use the project's signed-in navigation."
}
```

`pnpm run check:starter-reasons` compares these files with the template commit
in `template-version.json`. It rejects missing or empty reasons and entries
for unchanged files. `pnpm run check` and the "Template-owned files" CI check
run it. CI reads the pull request's files without running its code, also
when a maintainer approves protected changes. The template itself needs no
record. Read each reason during a sync conflict and update it after the sync.
The sync's `verify` and `finish` steps compare with its target commit before
the version record advances. `start-project` records its setup changes.
New project files need no entry. `templateOwned` files still require a sync
or an approved `ownPaths` entry.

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

The "Template-owned files" check of CI requires matching shared starter
reasons, even when a maintainer opened or approved the pull request.
After that check, it fails a pull request that changes one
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
after the first push. A project with a private template also needs the
`TEMPLATE_READ_TOKEN` repository secret. See
[Private template access in CI](#private-template-access-in-ci).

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
"check:project-lint": "oxlint -c .oxlintrc.project.json --deny-warnings backend frontend common"
```

To allow more, add `lint.project.json` at the root. It adds to the lists in
`.oxlintrc.json`, and it cannot remove a value. A project with no file has the
template's rules. Each key is optional:

- `roles`: role directories for each feature.
- `rolesByFeature`: role directories for one feature, such as
  `{ "rides": ["tiles"] }`.
- `srcRootFiles`: files at the top of `src/`, such as a second entry point.
- `compositionFiles`: files that may import and construct across features.
  Three lint rules skip such a file.
- `sharedFeatures`: features that each feature may import. Such a feature
  imports only `core` and `api`.

An unknown key stops lint. The file has no `vendors` key, because a vendor rule
is stricter, and it goes in the second run.

These keys loosen a rule, so a person decides each change to the file.
`personOnly` in
[`scripts/template-paths.json`](../../scripts/template-paths.json) lists it. The
hook and the "Template-owned files" check treat it as they treat a file from the
template, and the agent review reports each change.

### Paths that a project takes over

A project can replace or delete a path that the template has, such as the
database files on another engine. Each template change to that path then stops
a sync. `ownPaths` in `template-version.json` ends those stops:

```sh
pnpm run template:sync own backend/src/features/core/database/ "D1 on Workers"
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

## Private template access in CI

The protected workflow uses `gh auth git-credential` when it fetches a missing
baseline commit. For a private template, set the project repository secret
`TEMPLATE_READ_TOKEN` to a token with Contents read access to the template.
The fetch uses that token only for Git authentication. Pull request API calls
still use the workflow token. For a public template, no extra token is needed.

Set this secret in each project repository. The token needs Contents read
access to the private template repository. A token fetch changes a GitHub SSH
URL to HTTPS. It does not change the URL in `template-version.json`.

The Checks job in `ci.yml` gets no secret. It runs
`check:starter-reasons` when the baseline is local or a fetch succeeds.
If the baseline is missing and a fetch without a token fails, the command
prints a notice and skips. The protected "Template-owned files" workflow
still checks the pull request's starter reasons with the token. It reads
the pull request as data and never runs its code. A missing token or a
failed fetch makes that protected check fail.

Local checks and sync verification do not skip. Run them with access to the
template. Sync commands also need access to the template remote.
The current template has no `template:check-scripts` command or
`template:sync` check in `pnpm run check`. If a project still has those old
checks, remove them when it takes the current scripts and package scripts
through a sync. The protected workflow checks changes to the sync scripts
as template-owned files.
