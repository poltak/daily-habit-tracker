# Decisions

The choices of the template, with their reasons. In a project made from the
template, this file comes from the template, and the project's own choices are
in `docs/agents/project/decisions.md`.

Add an entry when a choice has a reason that the code cannot show. Keep each
entry to the choice, the reason, and any rule that follows from it.

"The first project" below is the first application that started from the
template. Some reasons come from what happened in it.

## Use an optimistic UI pattern, not a wrapper

User actions change UI state before async business work. Each action decides
how to correct state on failure. There is no required optimistic helper, and
the Logic core does not change. Show failures at the place of the change.
See [optimistic UI](optimistic-ui.md).

## Leave editable template files undeclared

A template file in no group of `scripts/template-paths.json` is editable
starter code, and a sync merges it with the normal three-way merge. The
template once kept a `sharedStarter` group, and each project had to record a
reason for each starter file that it changed. Each project changes most
starter files, so the reasons repeated a few generic texts. One project had 72
entries with 13 different texts. Each pull request that changed a starter
file needed a new entry. A file in no group already merges in the same way.
The cost is that the declaration check no longer catches a new file that
should be `templateOwned` when the author forgot to declare it.

A project that synced before this change has `template-baseline.json` and
`docs/agents/project/template-changes.json`. The project's "Template-owned
files" job runs the old check from the default branch until a sync merges.
So `finish` removes the reasons. While `origin/main` still has
`scripts/check-starter.ts`, `finish` leaves a baseline with no files, which
the old check accepts. When `origin/main` no longer has it, `finish` removes
the baseline.

## Supply standard audio parts over audiocn logic

`registry/audio/` has waveforms and a controlled player with coss controls.
Vendor hooks and libraries stay unchanged. Pages reuse these parts instead
of keeping separate visual implementations. Paused and off-screen live
waveforms stop continuous painting, but paint once when the theme changes.
Reduced motion limits paint frequency.

## Backend

- **Hono for HTTP routing.** Chosen for its small API, and because the same
  routes run on Node, Deno, Workers, and other runtimes. That covers the routes
  only. A host also needs a root of its own, and [hosting](hosting.md) says what
  that root must do. Register routes by chaining, because the typed client derives its endpoint types from the chained result.
- **Zod 4 with `@hono/zod-validator` for request validation.** Schemas check the
  shape of input and supply its TypeScript types. Hono by itself does not come with
  request validation.
- **Node through `@hono/node-server`.** Node is the default host, as a
  long-lived process. Another host has its own entry file and its own root.
- **PostgreSQL through Kysely, with PGlite in tests.** Each test app gets its
  own in-memory PostgreSQL database, so tests run real queries without a
  database server and cannot affect each other. Kysely chosen for ease of
  switching between real vs in-memory Postgres, without changing interfacing code (Storage classes).
- **One database engine for each project, chosen at the start.** Kysely gives
  portable queries, and not a portable database. Transactions, SQL dialects,
  migrations, and test databases differ between engines. So the template has
  no engine layer and no portable SQL, and each migration is in the dialect of
  the one engine. A layer would cost each project on PostgreSQL, and it would
  still leak: D1 has no interactive transaction, so `transaction()` has no
  equal there. A project on D1 sends lists of statements, and that reaches its
  Logic code, so a project cannot change engines later without a redesign. A
  project on another engine changes `core/database/`, the `transaction`
  function in `compose-app.ts`, and the test database in `core/tests/index.ts`,
  and gives `BetterAuthService` its `databaseType`. PostgreSQL stays the
  default, and a default project sets none of this.
- **Schema migrations are TypeScript files that run plain SQL, in one
  directory.** The schema history is one sequence for the whole database, so
  the files are in `core/database/migrations/` and not in each feature. A
  directory for each feature would still need one list for the order, and
  would have no place for a migration that changes two features' tables. Plain
  `.sql` files are not used, because `tsc` does not copy them to `dist` and
  Kysely's migrator takes modules.
- **A migration's name starts with its creation time in seconds.** Kysely's
  migrator runs migrations in name order, so a new one sorts last. Branches
  merge in any order, so the migrator may apply an older name after a newer
  one ran (`allowUnorderedMigrations`). A branch whose migration depends on
  another already contains that other migration, so this is safe.
- **The list of migrations is generated, and explicit.** A scan of `dist` at
  run time would also find the compiled file of a migration that was renamed
  or deleted, because `tsc` leaves old output in place. The create script
  writes `migrations.ts` from the directory instead.
- **The list gives each migration its name.** A name from `import.meta.url`
  fails in a bundle. Wrangler leaves that value undefined, so `new URL()` throws
  when the module loads and the Worker does not start. A bundler that merges
  the files gives each migration the same URL. The create script takes each name
  from the file name, so a name still equals its file. A merged migration keeps
  its `file: import.meta.url` line, because the migration check refuses a change
  to a migration that a deployed database ran. `defineMigration` ignores it.
- **A server does not load the migrations.** The operator commands and the test
  root import the list and give it to `MigrationLogic`, and nothing that
  `server/start.ts` imports reads it. So a server cannot run a migration, and a
  bundle of the server has no migration SQL. The Logic and Storage classes stay
  in the App, because they are small and they hold no SQL of a migration. Only
  the list has to stay out.
- **Migrations only go forward.** There is no `down`. To undo a change, write a
  new migration.
- **The database uses snake_case, and TypeScript uses camelCase.** PostgreSQL
  changes a name with no quotes to lower case, so a camelCase name needs
  quotes in each SQL statement and in each database tool. One Kysely plugin,
  `DatabaseNames`, maps the names. The auth SDK gets column maps with the
  same snake_case names, so the database has one style. The cost
  is that a column has two names: `createdAt` in TypeScript, and `created_at`
  in a migration. The plugin leaves the keys inside a JSON value as they are,
  so a stored document comes back as it went in.
- **Every application table has `id`, `createdAt`, and `updatedAt`, and three
  checks hold this.** The table types extend `BaseTable`, the `Database` type
  does not compile for a table without the columns, and one test reads the
  real schema, because the types cannot see the SQL of a migration. Tables
  that the auth SDK owns are exempt. A table that only gets new records has no
  `updatedAt`, and must be in a named list.
- **A trigger sets `updatedAt`, not the Storage code.** A Storage method cannot
  forget it, and the column's type refuses a value from code. The trigger does
  not fire when an update changes nothing. Its cost is that it also fires in a
  migration that changes many records.
- **A migration writes the standard columns as plain SQL, without a helper.**
  A helper that changes later would change what an old migration does on a new
  database, and the schema test already finds a table that is wrong.
- **Transactions start in backend Logic, and nowhere else.** The composition
  root gives Logic a `transaction` function whose callback receives every
  Storage class, bound to the transaction. One mechanism then covers a write
  to several tables of one feature and a write across features, and one
  operation never has two transactions. A Storage method cannot start one: a
  Storage instance inside a transaction cannot open a second.
- **One function writes the validation messages that users see.** Zod's own
  messages are for developers. A message on each rule in each schema would be
  easy to forget. `userMessage` gives every kind of rule a sentence instead,
  and a schema overrides it for one rule when it needs to. The backend returns
  each message with its field's path, and `executeTask` puts them in
  `<name>FieldErrors`. Rules are not shared with the frontend, so a form shows
  these messages only after it sends the request.
- **A typed first-party API client instead of feature Service wrappers.** Hono's
  client derives request and response types from the backend routes through a
  type-only export. This couples builds to the contract, not browser code to the
  server implementation; another server could implement the same contract.
- **The API types stay in the backend, not in `common`.** TypeScript infers them
  from the route code, so only the backend can produce them; this is why the
  frontend has a type-only import from `server/api`. Writing the contract by
  hand in `common` would remove that exception. Reconsider it when a second
  client or server needs the API, or when responses need runtime validation.
- **All business routes sit under `/api` behind one authentication gate.** Add
  new routes inside the gated app. A route outside the gate is a deliberate
  choice, and it needs a line in `PUBLIC_ROUTES` in `backend-http.test.ts`. That
  test sends a request with no session to each route, so a route cannot be
  exposed by omission. [Route classes](recipes/route-classes.md) has the rules
  for a public route and for a route that a token opens.
- **Two health routes sit outside `/api` and need no session.** `GET /health`
  answers when the process runs. `GET /health/ready` also queries the database
  and answers 503 when it does not respond. A host uses the first to restart a
  stuck process, and the second to send traffic only to an instance that can
  serve it. The request log leaves both out, because probes arrive every few
  seconds.
- **Every response has security headers, and request bodies have a size
  limit.** Hono's `secureHeaders` sets its defaults on every response. The
  limit is 100 kB, set in `http-app.ts`, and a larger body gets
  `PAYLOAD_TOO_LARGE`. A route that takes more sets its own limit with
  `routeBodyLimit`. That limit runs after the session gate, so a higher limit
  on one route does not let a caller without a session send a large body. A
  content security policy for the page belongs to whatever serves the page,
  which is not decided yet.
- **Logging uses no library.** The logger is a Core Service with three
  implementations: readable lines on the console, one JSON object for each
  line on standard output, and entries kept in memory for tests. `LOG_FORMAT`
  selects the first or the second, and JSON is the default so that a production
  host needs no setting. Hono's `requestId` gives each request an ID, which the
  request log and the `X-Request-Id` response header both carry. It keeps an ID
  that the caller or a proxy sent.

## Authentication

- **Better Auth, embedded in the backend behind `AuthServiceInterface`.** It is open
  source, has a native Kysely adapter, and runs against the isolated test
  database. It owns its own user, account, session, and verification tables.
- **The frontend never uses Better Auth's client.** Our own `/api/session`
  routes wrap sign-in and sign-out, so replacing Better Auth changes one backend
  Service. Its own routes are not mounted, which exposes only what we wrap.
- **A user ID is `text`, not `uuid`.** This keeps the schema independent of
  one auth provider. Better Auth can make UUIDs, but some providers have user
  IDs that are not UUIDs, and a `text` column accepts the IDs of all of them.
  Columns that point at a user are `text` for the same reason, while the IDs
  of our own tables are `uuid`.
- **Sign-in and sign-out pass through Better Auth's request handler inside the
  Service.** Its rate limits and origin checks only run on that path; calling
  its server functions directly would skip them. The Service returns only the
  session cookies, so the session token never appears in a response body.
- **Rate limits are always on, and their counts are in the database.** Better
  Auth turns them on only when `NODE_ENV` is `production`, and counts in
  process memory by default. Memory counts are separate in each server
  instance, and all tests in one worker would share them. The limit for
  sign-in is Better Auth's default: 3 attempts in 10 seconds for one caller
  address.
- **The transport decides the caller's address, not the caller.** Better Auth
  reads the address from request headers, which a caller can forge when no
  proxy is in front. A middleware takes the address from the socket, or from
  the header named in `APP_CLIENT_ADDRESS_HEADER` behind a proxy. The
  Service passes it to Better Auth in a private header and removes any value
  the caller sent there. Callers without an address share one count.
- **Session cookies are `Secure` when `BETTER_AUTH_URL` is HTTPS.** Better Auth
  derives this from the base URL, so production needs no extra setting.
- **Better Auth logs through our logger.** Its own messages, such as a wrong
  password, appear in the same format as ours.
- **Two account modes, and a project selects one with `APP_ACCOUNT_MODE`.**
  Some projects need one owner, and most need accounts for many people. Both
  modes are in the code and in the tests, so a
  project changes one setting and no code. The mode is an `AccountPolicy`
  value that the composition root gives to the auth Logic classes.
- **In single-owner mode, one account exists, created from the command
  line.** Nobody can sign up. `auth:setup-owner` creates the account for
  `APP_OWNER_EMAIL` and refuses to replace existing credentials. No default
  password exists.
- **An operator resets a lost password from the command line.**
  `auth:reset-password` sets a new password and ends each session of the
  account. The person who runs it has the server and the database, so it asks
  for no other proof, and it has no route. Without it, the only way back in is
  to delete the account, and that also deletes the records of the user. A
  reset by email needs a Service that sends email, which this repository does
  not have.
- **Two-factor authentication is a setting, `APP_TWO_FACTOR`, and its default
  is `off`.** The values are `off`, `optional`, and `required`. A project that
  holds no sensitive data needs no second step, and a project that does sets
  `required`. The Better Auth `twoFactor` plugin is installed in each mode, so
  the `twoFactor` table and the `user.twoFactorEnabled` column always exist,
  and a change of the setting needs no migration. With `off`, the setup routes
  refuse, but an account that set it up earlier keeps its code step, because
  dropping a factor that a user set up would lower its protection with no
  action of the user.
- **The gate for `required` is a middleware, and its place is part of the
  decision.** `requireSession` puts the two-factor state on the request.
  `requireTwoFactorSetup` in `http-app.ts` follows the routes that an account
  without an app may open (`/me`, `/errors`, `/two-factor`) and comes before
  all other routes. So each route that a project adds after it is closed to
  that account with no code in the route. A route placed above it is open to
  that account, so put a new route below it.
- **A lost authenticator app is reset by an operator.** `auth:reset-two-factor`
  turns the factor off, forgets the trusted browsers, and ends each session,
  as `auth:reset-password` does for a password. The server sends no email, so
  it has no recovery by email.
- **In open sign-up mode, a visitor makes an account at `/sign-up`.** The
  request goes through Better Auth's request handler, as sign-in does, so the
  same rate limit applies: 3 attempts in 10 seconds for one caller address.
  The new account is signed in at once.
- **Sign-up is refused in two places when the mode does not permit it.**
  `AuthSignUpLogic` decides and gives the caller the reason. Better Auth is
  also configured with sign-up off, so a defect in our code cannot open it.
- **Open sign-up mode does not verify email addresses.** A person can make an
  account with an address that is not theirs, and the sign-up page tells a
  visitor when an address has an account. A public app must add email
  verification, and a password reset that the user starts. Both need a Service
  that sends email,
  which this repository does not have. Roles are also absent: all accounts
  are equal.
- **Admission is checked on every request.** In single-owner mode, a valid
  session for any other email gets 403. The rule is one method,
  `AuthAccessLogic.isAllowed`, so a project with its own rule changes that
  method. Accounts and sessions are ordinary Better Auth records in both
  modes.
- **Each feature decides which records a user can read.** The account mode
  decides who can sign in, and nothing more. The Storage class of the model
  feature limits each query to the signed-in user, which is the model for
  records that are private to one user.
- **The server is the access boundary.** Frontend route guards only improve the
  experience; they are not a security control.
- **Requests that change state must come from a trusted origin.** CORS allows
  only the configured origins, and every `/api` mutation is checked again.
- **Schema migration is an explicit command.** Server startup neither migrates
  nor creates users. `db:migrate` applies Better Auth's schema changes first,
  then the application's migrations, which can refer to the auth tables.
  Review dependency upgrades before migrating a populated database.

## Frontend

- **Stock coss on Base UI.** Pages use coss parts directly. Do not wrap a
  single coss part to rename it, preset its props or restyle it. A composite is
  allowed when it combines several coss parts into a pattern that repeats
  across screens, exposes its own smaller API, adds no visual overrides beyond
  layout, and lives in `registry/` with a `/components` example. Base
  UI only; shadcn after coss. Frontend turns exactOptionalPropertyTypes
  off so generated files compile without edits. Backend and common keep it on.
- **React with Vite.** Chosen for a browser app beside a separate Hono API, and
  for tests that run UI, API, and database code together in a single process.
- **React Router in declarative mode.** Chosen for familiar component routes in
  a small single-page app. Live rendering uses `BrowserRouter` and tests use
  `MemoryRouter`. Framework mode and server rendering are not needed.
- **The error boundary is our own class component.** It handles fallback and recovery
  without a package. Its fallback offers "Try again", which mounts the
  failed part again from a new start. It does not reload the page, because
  only Services and `main.tsx` may use browser globals.

## More decisions

- [Testing](decisions/testing.md).
- [Tooling and template sync](decisions/tooling.md).
- [TypeScript, naming, and lint](decisions/typescript.md).
