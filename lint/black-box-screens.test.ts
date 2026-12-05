import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "./lint-fixture.ts";

const fixture =
  'import { test } from "../../core/tests/browser/browser-test.js";\n';

test("requires the browser test fixture in a screens file, which may seed through the screens helper only", async (context) => {
  const problems = await lint(context, {
    "client/src/features/core/tests/browser/browser-test.ts":
      "export const test = () => undefined;\n",
    "client/src/features/core/tests/browser/screens.ts":
      "export const captureScreens = () => undefined;\nexport const seedThroughApi = () => undefined;\n",
    "client/src/features/notes/screens/notes.screens.ts":
      fixture +
      'import { captureScreens, seedThroughApi } from "../../core/tests/browser/screens.js";\nexport const run = [test, seedThroughApi(), captureScreens()];\n',
    "client/src/features/peeks/screens/peeks.screens.ts":
      fixture +
      'export const run = (page: never) => [test, page.getByRole("button"), page.request.post("/api/notes")];\n',
    // It does not take `test` from the fixture.
    "client/src/features/loose/screens/loose.screens.ts":
      "export const run = true;\n",
    "client/src/features/leaks/screens/leaks.screens.ts":
      fixture +
      'import { session } from "../ui/session.js";\nexport const run = [test, session];\n',
  });

  assert.deepEqual(
    problems.filter((problem) => problem.endsWith("testing(black-box-tests)")),
    [
      "client/src/features/leaks/screens/leaks.screens.ts: testing(black-box-tests)",
      "client/src/features/loose/screens/loose.screens.ts: testing(black-box-tests)",
    ],
  );
});
