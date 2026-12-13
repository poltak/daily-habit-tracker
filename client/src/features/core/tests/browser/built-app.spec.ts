import { expect } from "@playwright/test";
import { test } from "../../black-box-tests/black-box-test.js";

// The Worker must serve the app even for a path with no matching route.
const MISSING_PAGE = "/no-such-page";

test.describe("first visit", () => {
  test.use({ authenticated: false, passkeyDevice: true });

  test("should send a visitor without a session to the sign-in page", async ({
    page,
    signIn,
  }) => {
    await signIn.goto(MISSING_PAGE);

    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page).toHaveTitle("Daymark");
    await expect(signIn.setUpHeading).toBeVisible();
  });

  test("should save the first passkey, and return to the page that the visitor asked for", async ({
    page,
    setupCode,
    signIn,
  }) => {
    await signIn.goto(MISSING_PAGE);
    await signIn.setUp(setupCode);

    await expect(page).toHaveURL(/\/no-such-page$/);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
  });
});

test("should keep the session across a reload", async ({ page }) => {
  await page.goto(MISSING_PAGE);
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await page.reload();

  await expect(page).toHaveURL(/\/no-such-page$/);
  await expect(
    page.getByRole("navigation", { name: "Primary navigation" }),
  ).toBeVisible();
});

test("should open another page from a link without a page load", async ({
  page,
}) => {
  await page.goto(MISSING_PAGE);
  const link = page.getByRole("button", { name: "Go to log" });
  await expect(link).toBeVisible();
  let pageLoads = 0;
  page.on("load", () => (pageLoads += 1));
  await link.click();

  await expect(
    page.getByRole("heading", { level: 1, name: /^How was / }),
  ).toBeVisible();
  await expect(page).not.toHaveURL(/\/no-such-page$/);
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeHidden();
  expect(pageLoads).toEqual(0);
});

test("should sign the owner out, and ask for sign-in again", async ({
  page,
  signIn,
}) => {
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await signIn.goto(MISSING_PAGE);
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(signIn.signInButton).toBeVisible();
});
