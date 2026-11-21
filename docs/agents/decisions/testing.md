# Testing decisions

- **Tests are integration tests of UI Logic against the full application.** A
  test that replaces parts of the path can pass while the real path is broken,
  so almost every test runs the whole path and replaces nothing on it. The rules
  are in [testing](../testing.md).
- **A test on a second host is the same test type.** A Durable Object cannot
  run in the Node fixture, so a project with one needs another runtime for
  those tests. The test has the same form there, so the two test types stay
  two, and the backend still has no test runner of its own. The template has
  no second host, because a default project has no use for one.
- **Full-application tests run in one process.** One fixture creates an isolated
  backend, its HTTP app, and a frontend app. Frontend requests call the HTTP app
  directly with standard `Request` objects: no network and no listening socket,
  while validation, handlers, and error mapping still run. A test can then
  assert on UI Logic state and on database rows together.
- **Vitest tests do not render components.** Behavior lives in UI Logic, so a
  rendered test adds little and is slower to write and to read. There are two
  exceptions, because their behavior exists only inside React: the hook that
  owns a Logic's lifecycle, and `KeepAliveOutlet`, which keeps hidden routes
  and their effects. A browser test would be slower and less direct.
- **Tests read the database with direct queries, not through Storage.** Storage
  has methods only for production paths. The operation under test already runs
  the production Storage code, and a direct query checks what it stored.
- **Every test has its own application and database,** so any test can run alone
  and test files run in parallel.
- **Each test database starts from a snapshot.** Starting an empty PGlite
  database, migrating it, and hashing the owner's password takes seconds.
  Vitest's global setup builds one migrated database with the owner in it,
  once for a test run, and every test database starts from a copy. Building
  it in each test file put that time inside the limit of the file's first
  test, which then failed on a slow CI machine. The test time limit is 20
  seconds for the same reason: the first test of each file still starts the
  database engine. The snapshot is taken after a checkpoint. Without one,
  each copy replayed the write-ahead log of the migrations when it started,
  which was about a fifth of its start time. The snapshot also has no
  `template0` and `template1` databases, because no test creates a database.
  Without them, a copy starts about a quarter faster.
- **A test that starts signed in starts from a second snapshot.** The global
  setup signs the owner in once, takes a snapshot that has the session, and
  keeps the session's cookies. Each signed-in test starts from a copy with
  those cookies and does not sign in again. The sign-in hashes the password,
  which was about a fifth of each such test. So that the cookies stay valid,
  every backend of a test run has the same auth secret. A test with
  `authenticated: false` starts from the first snapshot, which has no session.
- **Logic tests run in plain Node, not a simulated browser.** They need no DOM,
  and the simulated browser adds startup time to every test file. The
  rendered tests of the `useLogic` hook and of `KeepAliveOutlet` opt into it.
- **Coverage requires only that every UI Logic function runs in a test.**
  Meeting that takes a test of each operation. We set no line or branch
  thresholds, because they reward tests written to raise a number. The same run
  reports backend coverage, also without a threshold.
- **Each simulated browser has its own cookie-aware transport,** so tests can
  hold separate sessions against one backend. The transport can also hold a
  request or fail as a lost connection, so tests reproduce timing and network
  failures without test doubles.
- **The fixture cleans up through Vitest's `onTestFinished`.** Its callbacks run
  in reverse order, so the Logic is cleaned up before the backend closes and no
  request outlives the database. This needs one test at a time within a file,
  so `it.concurrent` is not used.
- **A few build checks cover what the other tests cannot.** No other test
  loads the build output, the route table, or `main.tsx`, so an update to
  React Router or Vite could pass the check and still break the app.
  Playwright opens the built frontend and makes one visit: sign in, reload,
  change page, see an error boundary, sign out. That file uses no page of a
  feature, because a project removes the example, and each project would then
  rewrite it. The pages of the example have a visit of their own in a second
  file, which leaves with the example.
- **Black box tests check stable workflows through the built app.** Agents
  write and refactor much of the code, and the UI Logic tests know the Logic
  state and the tables, so a refactor changes those tests too. A black box test
  knows only what a user sees. It stays the same through a refactor, so after
  the refactor, a pass shows that the behavior stayed the same.
- **Page objects hold what the black box tests know about each page.** A change
  to a page then changes one file, not each test that uses the page. Lint keeps
  the lookup of elements out of the test files.
- **Black box tests find elements by role and accessible name.** A change of
  style or layout then breaks no test. A missing label fails a test, as it
  fails a screen reader user. CSS selectors and test IDs are not used.
- **Each black box test has its own backend and database,** so the tests share
  no data and any test can run alone. The build has one backend address in it,
  so the tests run one at a time. Each worker builds the database template
  once, which takes more than a second, and each test starts from a copy.
- **The browser tests use the test backend, not the live one.** The live
  composition root needs a PostgreSQL, real secrets, and later the real
  third-party Services. The test root needs none of these, so the tests run
  the same way on any machine. The cost is that they do not run
  `server/start.ts`, the live root, or the `pg` driver. The live start check
  covers those.
- **One check starts the live server, with no browser.** It is a script, not a
  test file, because it has one job: start the built backend against a real
  PostgreSQL and see it answer, lose its database connections, and stop. Its
  first run found that a failed connection in the pool stopped the server.
- **The choices of how CI installs the browser and Node are in [CI](../ci.md).**
- **In a browser test, the frontend and the backend have different origins.**
  The page then calls the API across origins, which also tests the CORS
  settings, the trusted origin check, the cookie across origins, and the base
  URL. A setup with one origin tests none of these. That build is in
  `frontend/.browser-test/`, apart from the build in `frontend/dist`.
