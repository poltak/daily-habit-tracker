import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "./lint-fixture.ts";

const fixture =
  'import { test } from "../../core/black-box-tests/black-box-test.js";\n';

test("requires a screens fixture and keeps screenshot helpers out of scenario specs", async (context) => {
  const problems = await lint(context, {
    "client/src/features/core/black-box-tests/black-box-test.ts":
      "export const test = () => undefined;\n",
    "client/src/features/core/tests/browser/screens.ts":
      "export const captureScreens = () => undefined;\nexport const seedThroughApi = () => undefined;\n",
    "client/src/features/notes/black-box-tests/notes.screens.ts":
      fixture +
      'import { captureScreens, seedThroughApi } from "../../core/tests/browser/screens.js";\nexport const run = [test, seedThroughApi(), captureScreens()];\n',
    "client/src/features/peeks/black-box-tests/peeks.screens.ts":
      fixture +
      'export const run = (page: never) => [test, page.getByRole("button"), page.request.post("/api/notes")];\n',
    // It does not take `test` from the fixture.
    "client/src/features/loose/black-box-tests/loose.screens.ts":
      "export const run = true;\n",
    "client/src/features/sneaks/black-box-tests/sneaks.spec.ts":
      fixture +
      'import { seedThroughApi } from "../../core/tests/browser/screens.js";\nexport const run = [test, seedThroughApi];\n',
  });

  assert.deepEqual(problems, [
    "client/src/features/loose/black-box-tests/loose.screens.ts: testing(black-box-tests)",
    "client/src/features/sneaks/black-box-tests/sneaks.spec.ts: testing(black-box-tests)",
  ]);
});
