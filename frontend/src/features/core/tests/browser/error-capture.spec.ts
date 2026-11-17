import { expect, test, type Page } from "@playwright/test";
import { signIn, startVisit } from "./built-app-visit.js";

let visit: Awaited<ReturnType<typeof startVisit>>;
let page: Page;

test.beforeAll(async ({ browser }) => {
  visit = await startVisit({ browser });
  ({ page } = visit);
});

test.afterAll(() => visit.end());

test("captures window errors and rejected promises without an outside error service", async () => {
  await page.goto("/a-page-that-no-route-has");
  await signIn({ page });
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await page.evaluate(() => {
    globalThis.dispatchEvent(
      new ErrorEvent("error", {
        message: "A browser operation failed",
        error: new Error("A browser operation failed"),
      }),
    );
    globalThis.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", {
        promise: Promise.resolve(),
        reason: new Error("A background operation failed"),
      }),
    );
  });
  await expect(
    page.getByRole("dialog", {
      name: "An unexpected error occurred",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", {
      name: "An action did not complete",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({
      has: page.getByRole("button", { name: /^Error history, [1-9]\d* open$/ }),
    }),
  ).toHaveText("2");
  await page
    .getByRole("button", { name: "Error history, 2 open", exact: true })
    .click();
  const history = page.getByRole("dialog", {
    name: "Error history",
    exact: true,
  });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history).toContainText("A browser operation failed");
  await expect(history).toContainText("A background operation failed");
  await page.reload();
  await page
    .getByRole("button", { name: "Error history, 2 open", exact: true })
    .click();
  await expect(history.getByRole("listitem")).toHaveCount(2);
  expect(visit.uncaughtErrors).toEqual([]);
});
