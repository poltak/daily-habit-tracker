# TypeScript, naming, and lint decisions

- **The workspaces are TypeScript project references.** The frontend takes
  types from the backend and from `common` through their package `exports`,
  which point at `dist`. Without references, an editor showed false errors
  after each checkout until a build ran. With `composite` in the two libraries
  and `references` in the projects that use them, the editor's TypeScript
  server maps each `dist` declaration file to its source file. `tsc -p` still
  reads `dist`, so every script builds first, as before.
- **The Node types are a root dependency, as TypeScript is.** One declaration
  serves each workspace. When only the backend declared them, the frontend
  used a copy that it got as a peer of Vite. An update of the backend's copy
  then left the frontend with the old one, and two copies in one type check
  are an error.
- **TypeScript checks beyond `strict`.** `noUncheckedIndexedAccess` requires
  callers to handle missing indexed values. `noImplicitOverride` catches a
  renamed base method instead of leaving a method that never runs.
  Backend and common also use `exactOptionalPropertyTypes`. An optional
  property can be absent, but needs an explicit `| undefined` to hold that value.
- **No code uses the `any` type.** `strict` rejects an `any` that TypeScript
  would infer, and the lint rule `typescript/no-explicit-any` rejects one that
  code writes. Use `unknown` and narrow it. An `any` that comes out of a
  library, such as the result of `JSON.parse`, is not rejected: the rules for
  that need type-aware linting, which is not set up.
- **The project's name is in three locations.** They are `APP_NAME` in
  `common/src/features/core/utils/app-name.ts` for the name that users read,
  `name` in the root `package.json`, and the database name in `.env.example`.
  Everything else uses a neutral name: the `@app` package scope, the `APP_`
  prefix of environment variables, and the `app.test` host in tests. A project
  made from this repository then changes three lines, and a later change can
  move between the two repositories without a conflict on the name.
- **Prettier chosen for formatting** with Agent hooks, format-on-save for popular editors,
  and pre-commit hooks set up. Main reason is for consistently formatted code for ease of reading.
- **oxlint chosen for linting.** One blank-line rule comes from the stylistic ESLint
  plugin, loaded through oxlint's JS plugin support.
  `unicorn/require-post-message-target-origin` is off in `workers/` only: a
  worker sends only to its page. A Service can send to a pop-up, so it gives
  a transfer list: `worker.postMessage(data, [])`.
- **Architecture rules are a local lint plugin, not a separate tool.** The rules
  in `lint/` use the standard ESLint rule API, so one mechanism covers imports,
  naming, and layout, each error cites the architecture document, and ESLint
  could run the same rules. Rules about technology choices sit in their own
  plugin, apart from rules about the architecture's shape. oxlint marks its JS
  plugin support as alpha, so recheck these rules when upgrading oxlint.

- **The path-parameter rule checks values it can trace.** It follows constant
  aliases in the same scope and checks object spreads when their object is
  known. It does not infer values returned by a method or an unknown spread.
  Those helpers must encode their own values. Explicit parameter values still
  need encoding beside an unknown spread.
