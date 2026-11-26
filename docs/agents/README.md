# Agent documentation

This directory holds project reference documents for coding agents. Keep the
root `AGENTS.md` short so both Codex and Claude Code receive the same core
instructions.

For UI, check coss parts, coss particles, shadcn components, blocks, and
charts in their Base UI version, WorldBrain core parts, project parts, then
local parts. [UI components](ui-components.md) has the rules.

## Documents

- [Code architecture](code-architecture.md): the rules. Read before changing
  code in any workspace.
- [UI Logic in React](ui-logic.md): how a component owns and observes a UI
  Logic. Read before changing how a component uses a Logic.
- [Server data in UI Logic](ui-server-data.md): where server data lives in
  the frontend, and how a global plugin loads it. Read before a Logic loads
  or changes server data.
- [Database](database.md): the rules for transactions and for the schema. Read
  before changing a table, a migration, or a transaction.
- [Testing](testing.md): what a test contains and how to write one. Read
  before writing or changing a test.
- [Error tracking](error-tracking.md): capture, private stored history, retries,
  and the one-line sidebar entry.
- [UI components](ui-components.md): the shared components, the theme, and the
  rules for UI. Read before writing or changing UI in `client/`.
- [Optimistic UI](optimistic-ui.md): change state before async business work,
  correct failures, and show them at the place of the change.
- [UI style guide](ui-style-guide.md): the tokens and classes that each coss
  part uses, generated from coss. Read before writing markup that coss does
  not supply.
- [UI screens](ui-screens.md): the screenshots and measurements of each page
  on fake data. Read before adding a route, or before a UI review.
- [UI review skill](../../.agents/skills/ui-review/SKILL.md): a fresh subagent
  checks each UI change from the person's request, a base ref, and routes.
  The [UI design skill](../../.agents/skills/ui-design/SKILL.md) ends with this
  review. The reviewer reports findings and does not change code.
- [Decisions](decisions.md): the choices of the template and their reasons.
  Read before changing a framework, authentication, the API transport, or test
  setup.
- [Template sync](sync.md): protected files and project configuration.
- [Testing decisions](decisions/testing.md): reasons for the test setup.
- [Tooling decisions](decisions/tooling.md): reasons for tools and template sync.
- [TypeScript decisions](decisions/typescript.md): naming and lint choices.
- [Setup and commands](setup.md): read to run, configure, or check the project.
- [Hosting](hosting.md): what the root of a host must do, and what is tied to
  Node. Read before adding a host, or before running more than one instance.
- [Scripts of agent tasks](agent-scripts.md): the scripts and the Swamp
  workflows that do the fixed steps of agent tasks, and why. Read before you
  add a script for a task step, or change one.
- [Project hooks](project-hooks.md): how a project adds its own agent hooks
  without changing a template file. Read before you add a guard or a check
  that runs before a tool call.
- [Beads](beads.md): the issue tracker, its version, and how to join it or
  turn it on. Read before setting up beads.
- [Agent review](agent-review.md): the review of each pull request by models
  in CI, and the settings that a repository needs for it. Read before a change
  to its rules, its workflow, or its secrets, and before you turn it on.
- [CI](ci.md): how the CI workflows check a pull request, and why. Read
  before a change to `ci.yml`.
- [Evals](evals.md): how to measure a prompt with real models. Read before
  writing or running an eval.
- [Route classes](recipes/route-classes.md): the rules for a route that needs
  no session. Read before adding a public route or a route that a token opens.
- `docs/agents/template.md`: how a project starts from the template, how an
  existing repository adopts it, how a project takes later changes, and how
  dependency updates work. Read before work on the template itself. Only the
  template has this file.
- `template-version.json`: the template that a project started from, and the
  last template commit that it has. The `sync-template` skill reads and
  updates it. Only a project has this file.

## A project's own documents

A project made from the template keeps its own text in `docs/agents/project/`.
The template has no such files, and a sync does not change them. The one
exception is `template-changes.json`, the record of a check that the template
removed. A sync's `finish` step deletes it. A project adds a file when it
needs one:

- `rules.md`: rules that apply to each task in this project. `AGENTS.md` makes
  Codex and Claude Code read this file when it exists. A note for a skill goes
  under a heading with the name of the skill.
- `reversals.md`: each decision of the template that this project reverses.
  `AGENTS.md` loads this file too. See [Reverse a decision](#reverse-a-decision)
  below.
- `decisions.md`: the project's own choices, with their reasons. Read it when
  you read [decisions](decisions.md).
- `setup.md`: how to run or configure what the project adds. Read it when you
  read [setup and commands](setup.md).

## Where to start reading the code

| To understand                                          | Start at                                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| How the backend is assembled                           | `server/src/features/core/compose-app.ts`, `…/core/types.ts`                                              |
| Live and test backend setup                            | `server/src/features/core/live/`, `…/core/tests/`                                                         |
| Backend routes and startup                             | `server/src/features/core/server/`                                                                        |
| Errors and request validation                          | `server/src/features/core/errors/`, `…/core/handlers/`                                                    |
| How the frontend is assembled                          | `client/src/main.tsx`, `client/src/features/core/`                                                        |
| Stock coss parts and the theme                         | `client/src/features/core/ui/coss/`, `…/core/ui/theme.css`, `…/component-library/`                        |
| Pages and routing                                      | `client/src/features/core/ui/routes.tsx`                                                                  |
| Calling the backend                                    | `client/src/features/api/client/`                                                                         |
| Logic and events                                       | `common/src/features/core/`                                                                               |
| Logging and Core Services                              | `common/src/features/core/services/`, `client/src/features/core/services/`                                |
| Request log and request IDs                            | `server/src/features/core/handlers/`, `…/core/server/`                                                    |
| A complete backend feature                             | `server/src/features/health/`                                                                             |
| The architecture lint rules and their options          | `lint/`, `.oxlintrc.json`, `lint.project.json`                                                            |
| How a project takes template changes                   | `scripts/sync-template.ts`, `workflows/`                                                                  |
| What stops an edit of a file from the template         | `.agents/hooks/guard-template-owned-files.ts`, `scripts/check-template-owned-files.ts`                    |
| What runs a project's own agent hooks                  | `.agents/hooks/run-project-hooks.ts`, `docs/agents/project-hooks.md`                                      |
| What tells an agent that a command was slow            | `.agents/hooks/warn-slow-commands.ts`                                                                     |
| The test fixture                                       | `client/src/features/core/tests/full-application.ts`                                                      |
| The build checks in a real browser                     | `client/src/features/core/tests/browser/built-app.spec.ts`                                                |
| The E2E black box fixtures, page objects, and manifest | `testing/e2e/fixtures.ts`, `testing/e2e/page-objects/`, `testing/e2e/black-box-coverage.json`             |
| Legacy black box fixture and specs                     | `client/src/features/core/black-box-tests/black-box-test.ts`, `client/src/features/auth/black-box-tests/` |
| The eval harness and the model service                 | `server/src/features/core/evals/`, `…/core/scripts/eval-command.ts`, `…/ai/services/`                     |

### The model feature

A project has one feature that is the model for a new feature: its table, its
routes, its pages, and its tests. In a new project this is `notes`, and the
`README.md` in its frontend directory says what each of its files is a model
of. After the `remove-example` skill, `docs/agents/project/rules.md` names the
model feature.

## Where to add information

Do not describe what the code does; the code, its comments, and its tests do
that. Record only what a reader cannot get from the code:

- A rule that applies to any project built this way goes in
  [code architecture](code-architecture.md).
- A rule about tables, migrations, or transactions goes in
  [database](database.md).
- A rule about what tests contain goes in [testing](testing.md).
- A choice of the template, with its reason, goes in
  [decisions](decisions.md).
- How to run or configure something goes in [setup and commands](setup.md).
- Unfinished work and temporary behavior go in beads. `AGENTS.md` ("Issue
  tracking") has the rules.

In a project made from the template, each item of that list goes to the
template first, and the project gets it with a sync. A rule, a choice, or a
setup step of the project itself goes in `docs/agents/project/`, as
[A project's own documents](#a-projects-own-documents) says.

Add information to an existing document. Make a new document in
`docs/agents/`, or in a directory in it, only when the person asks for one.
Then add it to the list of documents at the top of this file, in the same
change, because an agent finds a document through that list. In a project,
`docs/agents/project/rules.md` has that list, and the files that
[A project's own documents](#a-projects-own-documents) names need no request.

When a change makes a fact in another document wrong, change that document in
the same change. Do not write that one document is correct where two
documents disagree. A reader then has to compare the two, and the other
document stays wrong. The one exception is the file in the next section.

### Reverse a decision

A rule or a decision of the template fits most projects. When it is wrong for
one project, first ask the person if the template must change, because that
helps each project. When only this project needs the change, add an entry to
`docs/agents/project/reversals.md`:

- The rule or decision, with its file and heading.
- What replaces it.
- The reason.
- The person who approved it.

Use a list and not a table, so that a new entry changes one line. A person
approves each change to this file, as for a file from the template.

Keep always-needed instructions in the root `AGENTS.md`, or in
`docs/agents/project/rules.md` in a project. Do not create another `AGENTS.md`.
Do not put rules in a `CLAUDE.md`, because Claude Code then stops reading
`AGENTS.md`. A `CLAUDE.md` that has only the line `@AGENTS.md` is safe. Use one
when a session cannot read `AGENTS.md` directly. Put repeatable task workflows
in skills. Codex discovers repository skills in `.agents/skills/`; Claude Code
discovers them in `.claude/skills/`.

A workflow whose steps need no judgment is a script in `scripts/`, and a Swamp
workflow in `workflows/` runs it. Its skill names the workflow, and has only
the steps that need judgment. [Setup](setup.md#swamp) describes Swamp.
