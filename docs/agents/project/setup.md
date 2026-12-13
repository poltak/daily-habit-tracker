# Daymark setup

How to run what the project adds. Read this file when you read
[setup and commands](../setup.md).

## The app

The app is one Worker. It serves the API and the built frontend on one origin.
`wrangler.jsonc` at the repository root holds its config.

```sh
cp .dev.vars.example .dev.vars    # then set DAYMARK_SETUP_CODE
pnpm run dev                      # the Worker on a local D1, and Vite with hot reload
pnpm run build                    # the backend, and the frontend for one origin
pnpm run test:live-start          # starts the Worker on an empty local D1 and probes it
```

`pnpm run dev` builds the backend, migrates a local D1, starts `wrangler dev`
on port 8787 (`DEV_WORKER_PORT` in `.env` changes it) and starts Vite. Open
<http://localhost:5173>. Vite proxies the Worker paths, and a change to the
frontend reloads at once. A change to the backend needs a new
`pnpm run dev`. The D1 state is in `.wrangler/state/`, and Git ignores it.
Sign-in needs a passkey, also on `localhost`: type the setup code on the first
visit (see [sign-in](../../sign-in.md)).

`pnpm run deploy` builds, applies the migrations to the remote D1 and deploys.
An agent never runs it. A push to `main` runs it in
`.github/workflows/deploy-production.yml`, after `pnpm run check`.

## The import tool

`scripts/daylio_import.py` turns a Daylio backup into the JSON that
`POST /api/import` takes. It needs Python 3 and no package. The README has the
steps. `pnpm run test:import` runs its tests (`scripts/test_daylio_import.py`),
and `pnpm run check` includes them.

## Local checks

`pnpm run check` builds the app and checks the code, scripts and import tool.
Run the app, browser and live start suites separately.

```sh
pnpm run test:app
pnpm run test:feature src/features/days/ui/calendar-logic.test.ts
pnpm run test:browser --forbid-only
pnpm run test:live-start
```

`test:feature` passes its filters to the same Vitest command as `test:app`.
Both build the server and common packages first. The test backend and device
each start at noon UTC on 15 December 2026. Each has its own clock.
Use `advance` to move one clock and `useTimeZone` to change the device zone.
Each app gets a copy of the SQLite snapshot. The fixture closes it after the test.

## Tests of the template tooling

`pnpm run check` runs only the tests of the scripts that the project owns
(`check:scripts`). The tests of the scripts that the template owns are not in
it, because the template runs them. After a template sync, run
`pnpm run test:scripts`.

## Black-box tests

```sh
pnpm run test:browser:install
cd client
pnpm exec playwright test                                       # the whole suite
pnpm exec playwright test src/features/days/black-box-tests     # one feature
NEXT_BLACK_BOX_PORT=4364 pnpm exec playwright test              # another port
```

`scripts/black-box-next.mjs` starts the Worker on `NEXT_BLACK_BOX_PORT`
(default 4354). It builds the backend and the frontend each time, then runs
`wrangler dev --local` on a fresh local D1 in `.wrangler/black-box/<port>/`.
Playwright saves traces of failed tests in `client/.browser-test/results/<port>/`.
Use a separate worktree and port for each concurrent run. Each worktree has
one build directory. The browser and the Worker use real time.

The Playwright suite includes the API tests. The scheduled `test:e2e` suite
uses the separate scenarios and coverage manifest in `testing/e2e/`.

Run one or a few spec files at a time while you work, and the whole suite once
at the end: the machine is shared. The setup code is `black-box-setup-code`.
A test with `authenticated: true` (the default) starts as the signed-in owner:
the fixture saves the owner's passkey on the sign-in page. A test with
`authenticated: false` starts on an instance with no passkey.
