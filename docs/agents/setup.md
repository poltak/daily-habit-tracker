# Setup and commands

## Requirements

- pnpm. pnpm downloads and runs the pnpm version in `package.json`, and the
  Node version that the repository pins, so run Node through pnpm
  (`pnpm run …`, `pnpm exec node …`). To install pnpm on macOS or Linux, also
  on a machine with no Node:

  ```sh
  curl -fsSL https://get.pnpm.io/install.sh | sh -
  ```

  The script adds pnpm to the shell profile, so a new shell finds it.
  [pnpm.io/installation](https://pnpm.io/installation) has the other ways.

- Nothing else for development: `pnpm install` brings a PostgreSQL for it.
  Tests need no database server. Production needs a PostgreSQL database.

## Environment

Backend commands read the root `.env`. Values already set in the process
environment take precedence. Copy `.env.example` to `.env` and keep `.env`
private and untracked.

| Variable                    | Required             | Meaning                                                                               |
| --------------------------- | -------------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`              | Yes                  | PostgreSQL connection URL.                                                            |
| `BETTER_AUTH_SECRET`        | Yes                  | Session secret, at least 32 characters. No default exists.                            |
| `BETTER_AUTH_URL`           | Yes                  | The backend's HTTP(S) origin, without a path.                                         |
| `APP_ACCOUNT_MODE`          | No                   | `single-owner` (default) or `open-sign-up`. See "Account modes" below.                |
| `APP_OWNER_EMAIL`           | In single-owner mode | Email of the one account allowed to use the app.                                      |
| `APP_TWO_FACTOR`            | No                   | `off` (default), `optional`, or `required`. See "Two-factor authentication" below.    |
| `APP_TRUSTED_ORIGINS`       | No                   | Comma-separated frontend origins allowed to call the API.                             |
| `APP_CLIENT_ADDRESS_HEADER` | No                   | Set only behind a proxy: the request header in which it reports the caller's address. |
| `HOST`                      | No                   | Address the server binds to. Default `127.0.0.1`.                                     |
| `PORT`                      | No                   | Port the server listens on. Default `3000`.                                           |
| `LOG_FORMAT`                | No                   | `json` (default) or `pretty`. `.env.example` sets `pretty` for development.           |
| `LOG_LEVEL`                 | No                   | Lowest level to log: `debug`, `info` (default), `warn`, or `error`.                   |
| `VITE_API_BASE_URL`         | No                   | Frontend only. The API's absolute URL, when it is not on the page's origin.           |

Generate a secret with:

```sh
pnpm exec node --input-type=module -e 'import { randomBytes } from "node:crypto"; console.log(randomBytes(32).toString("base64"))'
```

### Account modes

`APP_ACCOUNT_MODE` selects who can have an account. A project selects one mode
and keeps it.

- `single-owner`: one account exists, for `APP_OWNER_EMAIL`. The
  `auth:setup-owner` command creates it. Nobody can sign up, and a session for
  any other email is refused.
- `open-sign-up`: each visitor can make an account at `/sign-up`, and every
  account is admitted. `APP_OWNER_EMAIL` and `auth:setup-owner` have no use.
  This mode does not verify email addresses, and a user cannot reset a
  password without an operator; see [decisions](decisions.md#authentication).

### A lost password

`pnpm run auth:reset-password` sets a new password for an account, and ends
each session of that account. It asks for the password in an interactive
terminal, as `auth:setup-owner` does.

- In single-owner mode, give no argument. The account is the owner's.
- In open sign-up mode, give the email address of the account:
  `pnpm run auth:reset-password person@example.com`.

## Two-factor authentication

The app uses the `twoFactor` plugin of Better Auth. Its secrets stay in the
app's own database. `APP_TWO_FACTOR` sets how the app uses it:

- `off` (default, and the meaning of an empty value): the app shows no setup
  and gates no route. The setup routes answer 403 "Two-factor authentication
  is off". An account that turned it on earlier still gets the code step at
  sign-in. The page is hidden, but the route that replaces backup codes
  still works for that account.
- `optional`: each user can turn it on from "Two-factor authentication" in the
  sidebar, at `/two-factor`.
- `required`: an account without an authenticator app reaches only its profile
  (`/api/me`), its error history, the two-factor routes, and sign-out, until
  it turns the app on. The client shows only the setup page. `/api/me` says
  `twoFactor.setupRequired`.

Any other value stops the server at the start. The plugin is installed in each
mode, so the `twoFactor` table and the `user.twoFactorEnabled` column always
exist, and a change of the setting needs no migration.

At the code step, "Trust this browser" lets the browser sign in for 30 days
with the password only. Each sign-in on the browser starts the 30 days again.

`pnpm run auth:reset-two-factor person@example.com` is for a user who lost the
phone and the backup codes. It turns two-factor authentication off for the
account, forgets each trusted browser, and ends each session of the account.
In single-owner mode with no address, it resets the owner. At the next
sign-in, the user sets up the app again when the setting is `required`.

The setup page shows a QR code, the setup key, and an `otpauth://` link. The QR
code is `QrCode` from `core/ui/registry/qr-code/`. It draws black on white in
both themes, because many phone cameras read only dark modules on a light
ground. The app sends no code by email, because the server sends no email.

## First run

1. Run `pnpm install`.
2. Create `.env` as described above.
3. In single-owner mode, run `pnpm run auth:setup-owner` in a terminal. It
   applies the schema migrations and prompts for the owner's name and
   password. It needs an interactive terminal; a password is never accepted as
   an argument. In open sign-up mode, skip this step.
4. Run `pnpm run dev`, then open `http://localhost:5173`. In open sign-up
   mode, make the first account there.

## Development

`pnpm run dev` builds `common` and the backend once, then keeps four processes
running: a TypeScript compiler in watch mode for `common`, another for the
backend, the backend server, and the Vite dev server.

- A change in the backend restarts the server.
- A change in `common` restarts the server and reloads the page.
- A change in the frontend updates the page without a reload.

The Vite dev server forwards `/api` to the backend. It reads `HOST` and `PORT`
as the backend does, from the process environment and then from the root
`.env`, so a changed port needs no other setting. It holds each API request
until the backend answers its health route, so a request during a restart
waits for up to 10 seconds and does not fail.

A change to `.env` needs a restart of `pnpm run dev`.

### The branch at the start of an agent session

When a Claude Code or Codex session starts,
`.agents/hooks/check-branch-is-current.ts` fetches `main` from the remote
that the branch tracks, or from `origin` for a branch that tracks none. When
the branch is behind that `main`, the hook tells the agent and you how many
commits it is behind, and what to do. So a template branch in a project's
repository compares with the template's `main`. The hook says nothing when the
fetch fails, as it does with no network. Codex runs it only after you trust
the hooks of the repository.

### Slow commands of an agent

After each shell command of a Claude Code or Codex agent,
`.agents/hooks/warn-slow-commands.ts` tells the agent how long the command
took, if it took more than 1 minute. After 5 minutes, the message is stronger.
The message tells the agent to run only the checks of the code that it
changed, and to run the full checks one time at the end. Without it, an agent
can run minutes of tests after each small change, because it does not see the
time that a command takes. The message goes only to the agent. It does not
stop the command.

Claude Code gives the hook the time of the command. Codex does not, so the
hook writes the start time of each command to a file in the temporary
directory of the system, and deletes the file when the command ends. A
background command of Claude Code ends at once, so the hook does not see its
time.

### The development database

`pnpm run dev`, `pnpm run db:migrate`, and `pnpm run auth:setup-owner` make
sure that a database answers at `DATABASE_URL` before they do their work:

- When the URL names this machine and nothing answers on its port, they start
  the embedded PostgreSQL there and stop it when the command ends. Its data is
  in `.data/postgres/`, which Git ignores, so each checkout and each Git
  worktree has its own data. Its log is in `.data/postgres.log`.
- When a PostgreSQL already answers there, such as one from Homebrew or
  Postgres.app, they use it. To use your own, put its URL in `.env`.
- This also applies to a second checkout while the first one runs
  `pnpm run dev`. The second one finds the first one's PostgreSQL on the port,
  and uses that database with no message. To run two checkouts at the same
  time, give each one its own port in `DATABASE_URL`.
- A URL for another machine is used as it is.

`pnpm run dev` also applies the schema migrations first, but only to a database
on this machine. `pnpm run db:reset` deletes the embedded database, for a new
start.

The embedded PostgreSQL comes from the `embedded-postgres` package. The
database user and password in `.env.example` are for this local database only.

### The pre-commit hook

`pnpm install` installs a Git pre-commit hook that runs `lint-staged`. Its
configuration in `package.json` runs three commands on the staged files:

1. [`scripts/check-staged-secrets.ts`](../../scripts/check-staged-secrets.ts)
   stops the commit when the staged changes have an obvious secret: a file of
   environment variables such as `.env.production`, a private key file, or a
   token in a well-known format. It reads only the lines that the commit adds,
   and it shows the file and the line, not the value. The script lists the
   formats.
2. [`scripts/check-staged-file-size.ts`](../../scripts/check-staged-file-size.ts)
   stops the commit when it adds a file over 5,000 tokens, or makes such a
   file larger. It counts a token for each 4 bytes. A file that is over the
   limit can get smaller or keep its size. The message says how to split a
   file. The check skips binary files, and the files that `.gitattributes`
   marks as `linguist-generated`, such as `pnpm-lock.yaml`. Mark generated
   code there also. CI runs the same rule with `check:file-size`, because a
   commit can go around the hook. See [CI](ci.md#checks-with-a-baseline).
3. Prettier formats the staged files.

When a value that the check finds is not a secret, such as a key that only a
test uses, commit again with `SKIP_SECRET_CHECK=1` in the environment, and add
the line `Not-a-secret: <reason>` to the commit message. An agent asks its
person first. The agent review of each pull request looks for the secrets and
private data that the check cannot find. See
[Agent review of pull requests](agent-review.md).

Git does not run this hook when `core.hooksPath` is set, and it gives no
message. So `pnpm run check`, and CI with it, runs the same check on each commit
that the branch adds to `main`. It finds a value that a later commit deleted,
because that value stays in the history. It leaves out a commit with a
`Not-a-secret:` line, and it prints a warning when `core.hooksPath` is set.

## Database migrations

- `pnpm run db:migration:create <name>` creates a migration file in
  `server/src/features/core/database/migrations/` and adds it to the list.
  The rules for its content are in
  [database](database.md#database-schema).
- `pnpm run db:migrate` applies every migration that the database in
  `DATABASE_URL` does not have yet. It prints the database name and host first.
- To migrate another database, set the URL for that one command:
  `DATABASE_URL=postgresql://… pnpm run db:migrate`. The other required
  variables still come from `.env`.
- `pnpm run check` fails when a migration that the branch adds changes a table
  that another migration of the branch creates. `pnpm run db:migration:create`
  names the migrations that the branch adds already.
- `hasDeployedDatabase` in `server/src/features/core/database/deployment.json`
  is `false` until a database with data runs the migrations. While it is
  `false`, a branch can change a migration that is on `main`, and each
  developer runs `pnpm run db:reset` after the merge.
- A database keeps a hash of each migration that it ran. When the file of
  such a migration changed or is gone, `pnpm run db:migrate` and
  `pnpm run dev` apply no migration, and name the files. For a development
  database, run `pnpm run db:reset`.

## Changes from the template

Use the [sync guide](sync.md) for version records, sync commands, and project
configuration. The `sync-template` skill gives the workflow.

### Rules of one project

See [rules of one project](sync.md#rules-of-one-project).

### Exact versions

See [exact versions](sync.md#exact-versions).

### Swamp

See [swamp](sync.md#swamp).

### Files that come from the template

See [files that come from the template](sync.md#files-that-come-from-the-template).

### Lint rules of a project

See [lint rules of a project](sync.md#lint-rules-of-a-project).

### Paths that a project takes over

See [paths that a project takes over](sync.md#paths-that-a-project-takes-over).

## Agent review of pull requests

[Agent review](agent-review.md) describes the review of each pull request by
models in CI: its rules, its labels, and the secrets of its models.

## Beads issue tracker

[Beads](beads.md) describes the issue tracker: its version, how to join a
project that uses it, and how to turn it on in a new project.

## Production

The template has no deployment files. These facts hold on the default host,
a long-lived Node process. [Hosting](hosting.md) has the rules for each
other host.

- Build with `pnpm run build`. Start the backend with
  `pnpm --filter server start`.
- Leave `LOG_FORMAT` unset. The backend then writes one JSON object for each
  log line to standard output.
- Point the host's liveness check at `GET /health` and its readiness check at
  `GET /health/ready`.
- Behind a proxy or load balancer, set `APP_CLIENT_ADDRESS_HEADER` to the
  header in which it reports the caller's address, such as `x-forwarded-for`.
  Without it, every caller has the proxy's address and shares one sign-in rate
  limit.
- Use an HTTPS `BETTER_AUTH_URL`. Session cookies are then `Secure`.
- Run `pnpm run db:migrate` before the first start and before the start of
  each new version. The server does not migrate by itself.
- Before the first deploy of a database with data, set `hasDeployedDatabase`
  to `true` in `server/src/features/core/database/deployment.json`.
  `pnpm run check` then fails on a change to the SQL of a migration that is
  on `main`. A change that sends the same SQL, such as a comment, passes.
- When a user lost the password, run
  `pnpm --filter server run auth:reset-password` on the host, in an
  interactive terminal and with the server's environment.
- The backend does not serve the frontend build, and the page has no content
  security policy. Decide both with the hosting.

### Error tracking

The template captures request and render failures through the `errorCapture`
Core Service. It shows toasts and stores signed-in users' error history in
`tracked_error`. See [error tracking](error-tracking.md) for capture, retry,
and retention rules. The logger keeps diagnostic output separate.

## Commands

| Command                               | Purpose                                             |
| ------------------------------------- | --------------------------------------------------- |
| `pnpm run dev`                        | Start the backend and the frontend in watch mode.   |
| `pnpm run check`                      | Local static, build, and infrastructure checks.     |
| `pnpm run ci:checks`                  | The same checks. Product suites run separately.     |
| `pnpm run typecheck`                  | Type-check all workspaces.                          |
| `pnpm run build`                      | Build all workspaces.                               |
| `pnpm run test`                       | Hook tests, then every workspace's tests.           |
| `pnpm run lint`                       | Lint the workspaces.                                |
| `pnpm run format`                     | Format every file with Prettier.                    |
| `pnpm --filter server dev`            | Start only the backend in watch mode.               |
| `pnpm --filter server start`          | Start the built backend server, without watch mode. |
| `pnpm run db:migrate`                 | Apply the schema migrations to the database.        |
| `pnpm run db:migration:create <name>` | Create a schema migration file.                     |
| `pnpm run db:reset`                   | Delete the embedded development database.           |
| `pnpm run template:sync plan`         | List the new commits of the template.               |
| `pnpm run issues:init`                | Turn on the beads issue tracker in a new project.   |
| `pnpm run auth:setup-owner`           | Create the owner account.                           |
| `pnpm run auth:reset-password`        | Set a new password for an account.                  |
| `pnpm run auth:reset-two-factor`      | Turn off two-factor authentication of an account.   |
| `pnpm --filter client dev`            | Start only the frontend dev server.                 |
| `pnpm --filter client test`           | Run the frontend unit and application projects.     |
| `pnpm run test:feature <path>`        | Build, then run the app tests in one path.          |
| `pnpm run test:browser`               | Run the Playwright build checks.                    |
| `pnpm run test:browser:install`       | Download the browser for Playwright tests, once.    |
| `pnpm run test:e2e`                   | Run the black box scenario suite with `@e2e-dev`.   |
| `pnpm run test:e2e:install`           | Download the browser for E2E black box tests, once. |
| `pnpm run check:black-box-coverage`   | Validate `testing/e2e/black-box-coverage.json`.     |
| `pnpm run test:live-start`            | Start the built backend on a real PostgreSQL.       |

Full `test:e2e` black box runs default to scheduled CI and stay optional
locally. The PR preparation commands (`pnpm run pr:ready draft`,
`pnpm run pr:ship`, `pnpm run pr:push`) mirror `ci.yml` locally using the
shared input hashes in `scripts/ci-inputs.ts` (`ci:checks` or `ci:checks:fast`,
plus `test:app`, `test:browser --forbid-only`, and `test:live-start` whenever
their inputs changed from `origin/main` and earlier passed hashes) before
pushing to CI.

Frontend development, type checks, and tests build the backend and `common`
first, because the commands take the backend's API types and the shared code
from the build output in `dist`.

An editor needs no build. Each `tsconfig.json` names the other workspaces in
`references`, so the editor's TypeScript server reads their source. It shows
correct types after a clone, a checkout, or a pull, also when `dist` is old or
absent.
