---
name: sync-template
description: Bring later changes from the template repository into a project that started from it, and report a gap of the template. Use when asked to update a project from the template or boilerplate, to take the template's dependency updates, to pull one template fix into the project, or to report a change that the template needs.
---

# Take changes from the template

`template-version.json` names the template and the last template commit that
the project has. A sync starts from that record, so a project needs no history
in common with the template.

`scripts/sync-template.ts` takes the new template commits, so each sync has
the same steps and the same result. One step needs your judgment. That step
is a conflict that no rule of the script resolves.

A sync takes commits only from the template's `main`. When the project needs
a change of an open template pull request, merge that pull request first.
Use the approved full SHA with `plan --target <SHA>`. The script persists it
across apply, verification, conflicts, and restarts. Later ref updates do not
advance it. `finish` fetches `main` again to check membership, not to change
the target. [Sync](../../../docs/agents/sync.md) documents the persisted state.

## Workflow

1. Check that the working tree has no changes.
2. Pin the approved template commit, then run the local phase with Swamp:
   ```sh
   pnpm run template:sync plan --target <full approved SHA>
   swamp workflow run sync-template
   ```
   When Swamp is not installed, run the steps of the workflow yourself, in
   this order:
   ```sh
   pnpm run template:sync plan --target <full approved SHA>
   pnpm run template:sync apply
   pnpm run template:sync verify install
   pnpm run template:sync verify check
   pnpm run template:sync finish
   ```
3. Read the plan that the first step prints. It lists each new template
   commit, and what happens to it:
   - `take`: the script cherry-picks it. A line under the commit names each
     file that the project does not get from it.
   - `have`: the project has the change already.
   - `leave out`: it changes only files that the project is without.
   - `skipped`: a person left it out, and the version file has the reason.
4. When `apply` stops at a conflict, resolve it as the next section
   describes. Then retry the failed step with the command that Swamp prints,
   or run `pnpm run template:sync apply` again.
5. When a check fails, correct the code and commit the correction. Then retry
   the failed step.
   `finish` is also a check. It compares each file in `templateOwned` with the
   template, and it stops at a difference. Read the files that it names. A
   file owned by the template must be the same as the template's file. First
   move project code as the next section describes. Then run
   `git checkout <commit> -- <path>` with the commit that `finish` prints,
   commit the result, and run `finish` again. Use `own` only when no template
   input fits and the person agrees.
6. Show the person the final commits and report remote verification pending.
   `finish` must commit the lockfile and version before publication. Push and
   open a pull request only when authorized. Use `pnpm run pr:ship` to run
   local checks, post local review sign-off, push, and mark the pull request
   ready in one pass so CI collects browser and live-start evidence.
7. After CI finishes on that ready pull request, you can consume its remote
   evidence with:
   ```sh
   pnpm run template:sync verify evidence
   ```
   This uses authenticated read-only `gh` checks, not local E2E. Report the
   source head and run URL. Pending, stale, missing, or failed evidence is not
   a pass. A later source commit requires another `finish`, publication, and
   evidence check. Do not add a source commit merely to record remote proof.

## Move project code out of newly owned files

When `finish` reports differences in files that the template now owns, move
project code to the matching input before you restore the template file:

- List project parts in root `registry.project.json` and put their source in
  `client/src/features/core/ui/project-registry/`.
- Put project theme rules in `client/src/features/core/ui/project.css`.
- Pass project gallery examples through `ComponentLibraryPage`'s `sections`
  input. Pass a project header through `header`, or `null` for no header.
- Put project documentation in `docs/agents/project/`.

When the project replaces a project part with a template part, delete the part's example from the project gallery.

Keep the project's behavior. Use `own` only when none of these inputs fits,
after the person agrees. Do not take a path over only to pass `finish`.

## Template versions

Older versions can have a project registry at `client/registry.json`, or
project parts mixed into root `registry.json` and `core/ui/registry/`.
Move project items to root `registry.project.json` in the same registry
format. Move their source from
`client/src/features/core/ui/registry/<group>/` to
`client/src/features/core/ui/project-registry/<group>/`. Update each
`files[].path`, each explicit `files[].target`, and source imports. Remove
`client/registry.json` after the move. Keep template items and source in
root `registry.json` and `core/ui/registry/`. Run `pnpm run check:registry`.
The checker rejects the old layout. It does not load arbitrary registry paths.

## Old black box tests

When a template commit removes `client/src/features/*/black-box-tests/`, or
`check:black-box-coverage` stops on a `"legacy"` entry, ask the person if the
project keeps its old Playwright specs for a time. A project that keeps no old
spec removes each `"legacy"` entry from `testing/e2e/black-box-coverage.json`
or marks it `"unstable"` with a beads issue.

When the person keeps old Playwright specs:

1. Ask the person to take the old directories over before `apply` reaches the
   template commit that removed them:
   ```sh
   pnpm run template:sync own "client/src/features/*/black-box-tests/**" -- "<reason>"
   ```
   The sync keeps the old files and adds the moved files at their new paths.
2. Delete the old copies of the moved files: each `*.screens.ts` file and
   `client/src/features/component-library/black-box-tests/`. Update each kept
   spec to import `test` from `core/tests/browser/browser-test.ts`, add any
   needed project fixture such as `failDismissal` to `browser-test.ts`, and
   delete `core/black-box-tests/black-box-test.ts`.
3. Ask the person to add `"roles": ["black-box-tests"]` and
   `"sharedRoles": ["black-box-tests"]` to `lint.project.json`.
4. Remove each `"legacy"` entry from `testing/e2e/black-box-coverage.json` or
   mark it `"unstable"` with a beads issue.
5. Ask the person where the old specs run:
   - In `pnpm run test:browser`, on each pull request: keep
     `client/playwright.config.ts` rooted at `src/features`.
   - On the schedule only: set `testDir` of `client/playwright.config.ts` to
     `src/features/core/tests/browser`. Add a config such as
     `client/playwright.legacy.config.ts` that spreads the base config, with
     `testDir: "src/features"`, `testMatch: "**/black-box-tests/*.spec.ts"`,
     and its own `outputDir`. Add a `test:browser:legacy` script for it, and
     a job that runs the script to `.github/workflows/black-box-schedule.yml`,
     which the project owns. `check:types` checks the new config, because
     `client/tsconfig.json` includes `playwright.*.config.ts`.
   - A project that already made this choice keeps its own `testDir` when a
     sync gives a conflict in `client/playwright.config.ts`.

See [old black box tests of a project](../../../docs/agents/sync.md#old-black-box-tests-of-a-project)
for the system facts behind these steps.

## Resolve a conflict

`apply` names the template commit and the files. `git show <commit>` shows
what the template changed, and its message gives the reason.

- Resolve each file in favor of the project's own code, and then apply what
  the template commit intended.
- When a file has changed too much for that, do not force the patch. Read the
  template's diff and make the same change by hand.
- Stage each file with `git add`. `apply` refuses a file that still has
  conflict markers, and a change that you did not stage.
- When the project must not get the commit, ask the person. Then leave the
  commit out, with the reason:
  ```sh
  pnpm run template:sync skip <commit> "<reason>"
  ```
- When the project replaced or deleted the file, and must not get any later
  change to it, ask the person to take the path over. Only a person at a
  terminal can run this command. Then run `apply` again:
  ```sh
  pnpm run template:sync own <path> [<path> ...] -- "<reason>"
  ```
  Give all paths in one command. The command asks once. Do not give the person
  several `own` commands to paste at once, because the first prompt reads the
  next pasted line as its answer.

## Report a gap of the template

A gap is a change that the template needs and that a project cannot make, such
as an edit of a file in `templateOwned`, or a sync that stops at the same place
each time. A local workaround hides a gap from each other project, so report
it. First describe it to the person. When the person agrees, open an issue in
the template repository. `template-version.json` has its URL and the template
commit of the project:

```sh
gh issue create --repo <template URL> --title "<the gap>" --body-file <file>
```

In the body, give:

- The template commit, and the path of each file.
- What the project needed, and what stopped it.
- What the project did in place of the change.
- The change that you propose.

The template can have other readers than the project. Do not put the name of
the project, its data, or a secret in the issue.

## The rules of the script

- It takes the commits oldest first, with the author and the date of each
  one. The message of the new commit names its source, as `git cherry-pick -x`
  does.
- After a commit that changes the script, it starts again, so the commits
  after that one follow the new rules.
- It leaves out each change to a file that the project is without. Such a
  file is one that only the template needs, or a file of the notes example
  after the project removed the example. `scripts/template-paths.json` has
  the lists.
- It leaves out each change to a path in `ownPaths` of
  `template-version.json`. The project took that path over from the template.
- It never takes the template's `README.md`.
- It never takes a change to `.beads/`. The template and each project have
  issues of their own there.
- It gives the project a new `projectOwned` file one time, when the project
  does not have a file at that path. The project then owns the file, and the
  script leaves out later template changes to it. A `projectOwned` file that
  the project deleted stays deleted.
- It merges a `package.json` by its keys. A template update of one dependency
  and a dependency that the project added then do not conflict. A conflict
  remains only when both sides changed one key to different values.
- It keeps a dependency out of a project that removed it, also when the
  template updates that dependency, and it prints the name.
- It keeps the project's `pnpm-lock.yaml` when the template's change does not
  apply to it, and `verify install` brings it up to date. The project then does not
  get the template's updates of indirect dependencies.
- It writes the list of migrations again when a commit adds a migration.
- `finish` stops when a file in `templateOwned` is not the same as the
  template at the commit that the sync reached. A file that the project does
  not have is a difference. It skips a path in `ownPaths`, and a file that
  `apply` leaves out, such as a file of the removed example.
- `finish` names each file that stopped `apply` in the message of its commit.
  `git log --grep="^- Conflict at"` lists the stops of past syncs. A file that
  appears often is a reason to report a gap to the template.

## Gotchas

- A commit that applies without a conflict can still be wrong for the
  project, such as one that removes a file that the project uses. Run
  `pnpm run template:sync plan` first when you do not know the new commits,
  and leave a commit out with `skip` before `apply`.
- A project can have a template commit before an older one. The change of
  the older commit can then go to only one of several equal lines, with no
  conflict. After a sync that changed a configuration file, compare the file
  with the pinned template file: `git diff <approved SHA> -- <file>`.
- A template migration has a timestamp. The project's migrator accepts one
  that is older than a migration that already ran, so take it as it is. Do not
  rename it.
- A Better Auth update can change its tables. Compare `AuthTables` in
  `server/src/features/auth/storage/types.ts` and the column maps in
  `server/src/features/auth/services/better-auth-service.ts` with the new
  schema. Required remote evidence includes the live-start check against
  a real database.
- A project's own text in `docs/agents/decisions.md`, `docs/agents/setup.md`,
  or `docs/agents/README.md` conflicts in a sync. Those files come from the
  template. In a separate commit, move that text to `docs/agents/project/`.
- To undo a sync before you push it, use the `git reset` command that `apply`
  prints.
- Do not push a branch of the project to the template's remote. A change for
  the template is a commit of its own, on a branch that starts from the
  template's `main`.
