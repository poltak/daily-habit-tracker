import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "./lint-fixture.ts";

const page = "frontend/src/features/notes/ui/page.tsx";
const theme = "frontend/src/features/core/ui/";
const pageClasses = (problems: string[]) =>
  problems.filter((problem) => problem.endsWith("stack(page-classes)"));

test("spacing utilities accept named tokens from each theme file", async (context) => {
  for (const filename of [
    "coss.css",
    "worldbrain.css",
    "project.css",
    "theme.css",
  ]) {
    assert.deepEqual(
      pageClasses(
        await lint(context, {
          [theme + filename]: `@theme {
            --spacing-safe-top: env(safe-area-inset-top);
            --spacing-safe-bottom: env(safe-area-inset-bottom);
          }`,
          [page]: `export const classes = cn("pt-safe-top md:pb-safe-bottom! hover:!ps-safe-top gap-x-safe-top space-y-safe-bottom");`,
        }),
      ),
      [],
      filename,
    );
  }
});

test("named spacing accepts theme options and tokens after nested keyframes", async (context) => {
  assert.deepEqual(
    pageClasses(
      await lint(context, {
        [theme + "project.css"]: `@theme inline {
          @keyframes pulse { to { opacity: 0; } }
          --spacing-safe-top: env(safe-area-inset-top);
        }
        @theme static { --spacing-2xl: 8rem }`,
        [page]: "export const classes = cn(`pt-safe-top gap-2xl`);",
      }),
    ),
    [],
  );
});

test("undefined spacing names fail even when another token exists", async (context) => {
  assert.deepEqual(
    pageClasses(
      await lint(context, {
        [theme + "project.css"]:
          "@theme { --spacing-safe-top: env(safe-area-inset-top); }",
        [page]: 'export const classes = cn("pb-safe-bottom");',
      }),
    ),
    [`${page}: stack(page-classes)`],
  );
});

test("theme tokens do not permit bracket values or variants", async (context) => {
  for (const classes of [
    "pt-[env(safe-area-inset-top)]",
    "[&:hover]:pt-safe-top",
  ]) {
    assert.ok(
      pageClasses(
        await lint(context, {
          [theme + "project.css"]:
            "@theme { --spacing-safe-top: env(safe-area-inset-top); }",
          [page]: `export const classes = cn("${classes}");`,
        }),
      ).length > 0,
      classes,
    );
  }
});

test("spacing tokens outside theme blocks or inside comments and strings fail", async (context) => {
  for (const css of [
    ":root { --spacing-safe-top: 1rem; }",
    "/* @theme { --spacing-safe-top: 1rem; } */",
    '@theme { --content: "--spacing-safe-top: 1rem;"; }',
    '@theme { --content: "}"; } :root { --spacing-safe-top: 1rem; }',
    "@theme { /* --spacing-safe-top: 1rem; */ }",
    "@theme { @keyframes pulse { to { --spacing-safe-top: 1rem; } } }",
    "@theme { --other--spacing-safe-top: 1rem; }",
    "@theme-other { --spacing-safe-top: 1rem; }",
  ]) {
    assert.deepEqual(
      pageClasses(
        await lint(context, {
          [theme + "project.css"]: css,
          [page]: 'export const classes = cn("pt-safe-top");',
        }),
      ),
      [`${page}: stack(page-classes)`],
      css,
    );
  }
});

test("numeric theme tokens do not extend the permitted numeric scale", async (context) => {
  assert.deepEqual(
    pageClasses(
      await lint(context, {
        [theme + "project.css"]: "@theme { --spacing-5: 1.25rem; }",
        [page]: 'export const classes = cn("p-5");',
      }),
    ),
    [`${page}: stack(page-classes)`],
  );
});

test("project theme resets remove named spacing tokens", async (context) => {
  for (const reset of [
    "--spacing-safe-top: initial;",
    "--spacing-safe-top: initial /* reset */;",
    "--spacing-*: initial;",
  ]) {
    assert.deepEqual(
      pageClasses(
        await lint(context, {
          [theme + "worldbrain.css"]: "@theme { --spacing-safe-top: 1rem; }",
          [theme + "project.css"]: `@theme { ${reset} }`,
          [page]: 'export const classes = cn("pt-safe-top");',
        }),
      ),
      [`${page}: stack(page-classes)`],
      reset,
    );
  }
});
