import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "./lint-fixture.ts";
import { coreFiles, importLogic, logicTest } from "./lint-test-helpers.ts";

const logic = (name: string) =>
  importLogic + `export class ${name}Logic extends Logic {}\n`;

test("allows UI Logic and LogicPlugin files without paired tests", async (context) => {
  const problems = await lint(context, {
    ...coreFiles("client"),
    "client/src/features/notes/ui/notes-logic.ts":
      importLogic + "export class NotesLogic extends Logic {}\n",
    "client/src/features/notes/ui/notes-logic.test.ts": logicTest,
    "client/src/features/notes/ui/archive-logic.ts":
      importLogic + "export class ArchiveLogic extends Logic {}\n",
    "client/src/features/notes/ui/draft-plugin.ts":
      'import { LogicPlugin } from "../../core/logic/logic-plugin.js";\nexport class DraftPlugin extends LogicPlugin {}\n',
    "client/src/features/notes/ui/notes-page.tsx":
      "export const NotesPage = () => null;\n",
  });

  assert.deepEqual(problems, []);
});

test("allows pure units and backend entries without a UI Logic fixture", async (context) => {
  const problems = await lint(context, {
    ...coreFiles("client"),
    "client/src/features/notes/utils/normalize.unit.test.ts":
      'import { expect, it } from "vitest";\nit("normalizes a title", () => expect(" note ".trim()).toBe("note"));\n',
    "client/src/features/core/tests/backend-entry.test.ts":
      'import { createTestBackend } from "server/testing";\nexport const setupTest = createTestBackend;\n',
    "client/src/features/notes/ui/notes-logic.unit.test.ts":
      'import { expect, it } from "vitest";\nit("checks a pure invariant", () => expect(Number.isFinite(Infinity)).toBe(false));\n',
  });

  assert.deepEqual(problems, []);
});

test("rejects internal doubles in API and backend integration entries", async (context) => {
  const problems = await lint(context, {
    ...coreFiles("client"),
    "client/src/features/core/tests/api-entry.test.ts":
      'import { vi } from "vitest";\n' +
      'import { createFullApplication } from "./full-application.js";\n' +
      'vi.spyOn(globalThis, "fetch");\nexport const setupTest = createFullApplication;\n',
    "client/src/features/core/tests/backend-entry.test.ts":
      'import { vi } from "vitest";\n' +
      'import { createTestBackend } from "server/testing";\n' +
      "vi.fn();\nexport const setupTest = createTestBackend;\n",
    "client/src/features/core/tests/fake-entry.test.ts":
      'import { createFullApplication } from "./full-application.js";\n' +
      'import { FakeNotesStorage } from "../../notes/storage/fake-notes-storage.js";\n' +
      "export const internals = [createFullApplication, FakeNotesStorage];\n",
  });

  assert.deepEqual(problems, [
    "client/src/features/core/tests/api-entry.test.ts: testing(logic-tests)",
    "client/src/features/core/tests/backend-entry.test.ts: testing(logic-tests)",
    "client/src/features/core/tests/fake-entry.test.ts: testing(logic-tests)",
  ]);
});

test("keeps UI Logic tests on the full application fixture", async (context) => {
  const problems = await lint(context, {
    ...coreFiles("client"),
    "client/src/features/notes/ui/notes-logic.ts": logic("Notes"),
    "client/src/features/notes/ui/notes-logic.test.ts": logicTest,
    "client/src/features/doubles/ui/doubles-logic.ts": logic("Doubles"),
    "client/src/features/doubles/ui/doubles-logic.test.ts":
      'import { vi } from "vitest";\n' +
      logicTest +
      'vi.spyOn(globalThis, "fetch");\nexport const wait = vi.waitFor;\n',
    "client/src/features/parallel/ui/parallel-logic.ts": logic("Parallel"),
    "client/src/features/parallel/ui/parallel-logic.test.ts":
      'import { it } from "vitest";\n' +
      logicTest +
      'it.concurrent("runs", () => undefined);\n',
    "client/src/features/rendered/ui/rendered-logic.ts": logic("Rendered"),
    "client/src/features/rendered/ui/rendered-logic.test.ts":
      'import { render } from "@testing-library/react";\n' +
      logicTest +
      "export const view = render;\n",
    "client/src/features/faked/ui/faked-logic.ts": logic("Faked"),
    "client/src/features/faked/ui/faked-logic.test.ts":
      'import { createApp } from "../../core/tests/index.js";\nexport const app = createApp;\n',
    // Tests outside a feature's ui/ directory are not UI Logic tests.
    "client/src/features/core/logic/use-logic.test.tsx":
      'import { render } from "@testing-library/react";\nimport { vi } from "vitest";\nexport const uses = [render, vi.fn()];\n',
  });

  assert.deepEqual(problems, [
    "client/src/features/doubles/ui/doubles-logic.test.ts: testing(logic-tests)",
    "client/src/features/faked/ui/faked-logic.test.ts: testing(logic-tests)",
    "client/src/features/faked/ui/faked-logic.test.ts: testing(logic-tests)",
    "client/src/features/parallel/ui/parallel-logic.test.ts: testing(logic-tests)",
    "client/src/features/rendered/ui/rendered-logic.test.ts: testing(logic-tests)",
  ]);
});

test("allows accessible client locators and API setup while keeping the black box fixture", async (context) => {
  const fixture =
    'import { test } from "../../core/black-box-tests/black-box-test.js";\n';
  const problems = await lint(context, {
    "client/src/features/core/black-box-tests/black-box-test.ts":
      "export const test = () => undefined;\n",
    "client/src/features/auth/black-box-tests/sign-in-page-object.ts":
      'import type { Page } from "@playwright/test";\nexport const signInPage = (page: Page) => page.getByRole("heading");\n',
    "client/src/features/notes/black-box-tests/notes-page-object.ts":
      'import type { Page } from "@playwright/test";\nexport const notesPage = (page: Page) => ({\n  note: (title: string) => page.getByRole("listitem").filter({ hasText: title }),\n  open: () => page.getByRole("heading", { name: "Edit note" }).waitFor(),\n});\n',
    // A workflow can cross features, so a test may use the page objects of
    // another feature.
    "client/src/features/notes/black-box-tests/notes.spec.ts":
      'import { expect } from "@playwright/test";\n' +
      fixture +
      'import { signInPage } from "../../auth/black-box-tests/sign-in-page-object.js";\nimport { notesPage } from "./notes-page-object.js";\nexport const check = (page: never) => [test, signInPage(page), expect(notesPage(page).note("A"))];\n',
    "client/src/features/markup/black-box-tests/markup-page-object.ts":
      'import { expect, type Page } from "@playwright/test";\nexport const find = (page: Page) => [expect, page.locator(".note"), page.getByTestId("note")];\n',
    "client/src/features/finds/black-box-tests/finds.spec.ts":
      fixture +
      'export const steps = (page: never) => [test, page.getByRole("button"), page.route("**", () => undefined), page.waitForTimeout(100)];\n',
    "client/src/features/calls/black-box-tests/calls.spec.ts":
      fixture +
      'import { createTestBackend } from "server/testing";\n' +
      "export const setupBackend = createTestBackend;\n" +
      'export const seed = (page: never) => [test, page.request.post("/api/notes")];\nexport const run = async ({ request }: never) => request;\n',
    "client/src/features/plain/black-box-tests/plain.spec.ts":
      'import { test } from "@playwright/test";\nimport { PlainLogic } from "../ui/plain-logic.js";\nexport const uses = [test, PlainLogic];\n',
    "client/src/features/placed/ui/placed-page-object.ts":
      "export const placed = true;\n",
    "client/src/features/mixed/black-box-tests/helpers.ts":
      "export const helper = true;\n",
    "client/src/features/mixed/black-box-tests/mixed.test.ts":
      "export const unit = true;\n",
    // The build checks may answer a request themselves, so they are exempt.
    "client/src/features/core/tests/browser/built-app.spec.ts":
      'import { test } from "@playwright/test";\nexport const answer = (page: never) => [test, page.route("**", () => undefined)];\n',
    "client/src/features/core/tests/browser/example-pages.spec.ts":
      'import { test } from "@playwright/test";\nexport const answer = (page: never) => [test, page.route("**", () => undefined)];\n',
  });

  assert.deepEqual(problems, [
    "client/src/features/finds/black-box-tests/finds.spec.ts: testing(black-box-tests)",
    "client/src/features/finds/black-box-tests/finds.spec.ts: testing(black-box-tests)",
    "client/src/features/markup/black-box-tests/markup-page-object.ts: testing(black-box-tests)",
    "client/src/features/markup/black-box-tests/markup-page-object.ts: testing(black-box-tests)",
    "client/src/features/markup/black-box-tests/markup-page-object.ts: testing(black-box-tests)",
    "client/src/features/mixed/black-box-tests/helpers.ts: testing(black-box-tests)",
    "client/src/features/mixed/black-box-tests/mixed.test.ts: testing(black-box-tests)",
    "client/src/features/placed/ui/placed-page-object.ts: testing(black-box-tests)",
    "client/src/features/plain/black-box-tests/plain.spec.ts: testing(black-box-tests)",
    "client/src/features/plain/black-box-tests/plain.spec.ts: testing(black-box-tests)",
  ]);
});

const spec = (body: string) =>
  'import { expect } from "@playwright/test";\n' +
  "export const check = async (page: never, row: never, shortDayLabel: (date: Date) => string, daysAgo: (days: number) => Date) => {\n" +
  body +
  "};\n";

test("builds each date in an expected value from the clock or the date helpers", async (context) => {
  const problems = await lint(context, {
    "client/src/features/notes/black-box-tests/helper.spec.ts": spec(
      "  await expect(row).toHaveText(shortDayLabel(daysAgo(2)));\n  await expect(row).toHaveText(`${shortDayLabel(daysAgo(2))} saved`);\n",
    ),
    "client/src/features/notes/black-box-tests/month.spec.ts": spec(
      '  await expect(row).toHaveText("Nov 8");\n',
    ),
    "client/src/features/notes/black-box-tests/long.spec.ts": spec(
      '  await expect.soft(row).not.toContainText("November 8, 2026");\n  await expect(row).toHaveText(`8 Nov`);\n',
    ),
    "client/src/features/notes/black-box-tests/iso.spec.ts": spec(
      '  expect(await row).toBe("2026-11-08");\n',
    ),
    "client/src/features/notes/black-box-tests/numeric.spec.ts": spec(
      '  await expect(row).toHaveValue("11/08/2026");\n',
    ),
    // A date outside `expect` is data that the test makes, and `expect` takes
    // text of a locator without a date.
    "client/src/features/notes/black-box-tests/outside.spec.ts": spec(
      '  const label = "Nov 8";\n  await expect(page).toHaveTitle("Notes");\n  await expect(row).toHaveText("Saved 8 notes");\n  expect(label).toBeDefined();\n  void page.getByText("Nov 8");\n',
    ),
    "client/src/features/notes/black-box-tests/frozen.spec.ts": spec(
      '  await (page as any).clock.setFixedTime(new Date("2026-11-08T10:00:00"));\n  await expect(row).toHaveText("Nov 8");\n',
    ),
    "client/src/features/notes/black-box-tests/installed.spec.ts": spec(
      '  await (page as any).clock.install({ time: new Date("2026-11-08T10:00:00") });\n  await expect(row).toHaveText("Nov 8");\n',
    ),
    // Without a `time`, the fake clock starts at the real time.
    "client/src/features/notes/black-box-tests/real-time.spec.ts": spec(
      '  await (page as any).clock.install();\n  await expect(row).toHaveText("Nov 8");\n',
    ),
    "client/src/features/notes/api-tests/export.api-spec.ts": spec(
      '  expect(await row).toEqual("2026-11-08");\n',
    ),
    "testing/e2e/scenarios/dated.e2e.ts":
      'import { expect } from "e2e";\nexport const check = async (row: never) => expect(row).toHaveText("Nov 8");\n',
    // Other test files are not black box tests.
    "client/src/features/notes/ui/notes-logic.test.ts": spec(
      '  expect(row).toBe("Nov 8");\n',
    ),
  });

  assert.deepEqual(
    problems.filter((problem) => problem.includes("no-fixed-date-in-expect")),
    [
      "client/src/features/notes/api-tests/export.api-spec.ts: testing(no-fixed-date-in-expect)",
      "client/src/features/notes/black-box-tests/iso.spec.ts: testing(no-fixed-date-in-expect)",
      "client/src/features/notes/black-box-tests/long.spec.ts: testing(no-fixed-date-in-expect)",
      "client/src/features/notes/black-box-tests/long.spec.ts: testing(no-fixed-date-in-expect)",
      "client/src/features/notes/black-box-tests/month.spec.ts: testing(no-fixed-date-in-expect)",
      "client/src/features/notes/black-box-tests/numeric.spec.ts: testing(no-fixed-date-in-expect)",
      "client/src/features/notes/black-box-tests/real-time.spec.ts: testing(no-fixed-date-in-expect)",
      "testing/e2e/scenarios/dated.e2e.ts: testing(no-fixed-date-in-expect)",
    ],
  );
});

test("enforces black box boundaries in testing/e2e scenarios and page objects", async (context) => {
  const problems = await lint(context, {
    "testing/e2e/fixtures.ts": "export const resetApp = () => undefined;\n",
    "testing/e2e/page-objects/sign-in-page-object.ts":
      'import type { Screen } from "e2e";\nexport const signIn = (screen: Screen) => screen.getByRole("button");\n',
    "testing/e2e/scenarios/session.e2e.ts":
      'import { test } from "@e2e-dev/web";\nimport { expect } from "e2e";\nimport { resetApp } from "../fixtures.ts";\nimport { signIn } from "../page-objects/sign-in-page-object.ts";\nexport const run = [test, expect, resetApp, signIn];\n',
    "testing/e2e/scenarios/coupled.e2e.ts":
      'import { createTestBackend } from "server/testing";\nexport const run = (screen: any, page: any, mod: string) => [createTestBackend, screen.getByRole("button"), screen.locator(".x"), fetch("/api/notes"), globalThis.fetch("/api/notes"), page.request.get("/api/notes"), import(mod)];\n',
    "testing/e2e/page-objects/bad-page-object.ts":
      'import { expect } from "e2e";\nimport { createTestBackend } from "server/testing";\nexport const bad = (screen: any) => [expect, createTestBackend, screen.getByTestId("a"), screen.waitForTimeout(50)];\n',
    "testing/e2e/scenarios/wrong-ext.e2e.js": "export const x = true;\n",
    "testing/e2e/scenarios/helper.ts": "export const helper = true;\n",
    "testing/e2e/page-objects/helper.ts": "export const helper = true;\n",
  });

  assert.deepEqual(
    problems.filter((problem) => problem.includes("black-box-tests")),
    [
      "testing/e2e/page-objects/bad-page-object.ts: testing(black-box-tests)",
      "testing/e2e/page-objects/bad-page-object.ts: testing(black-box-tests)",
      "testing/e2e/page-objects/bad-page-object.ts: testing(black-box-tests)",
      "testing/e2e/page-objects/bad-page-object.ts: testing(black-box-tests)",
      "testing/e2e/page-objects/helper.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/coupled.e2e.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/helper.ts: testing(black-box-tests)",
      "testing/e2e/scenarios/wrong-ext.e2e.js: testing(black-box-tests)",
    ],
  );
});
