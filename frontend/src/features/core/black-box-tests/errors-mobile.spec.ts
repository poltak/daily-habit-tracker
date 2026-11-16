import { expect } from "@playwright/test";
import { test } from "./black-box-test.js";
import { AppShellPageObject } from "./app-shell-page-object.js";
import { ErrorsPageObject } from "./errors-page-object.js";

test.use({ viewport: { width: 390, height: 844 } });

test("the phone sidebar opens error history in a sheet", async ({ page }) => {
  const errors = new ErrorsPageObject(page);
  const shell = new AppShellPageObject(page);
  await errors.failRequestOffline();
  await shell.openNavigation();
  await expect(errors.openCount).toHaveText("1");
  await errors.open();
  await expect(errors.dialog).toBeVisible();
  await expect(errors.rows).toHaveCount(1);
  await errors.dismissFirst();
  await expect(errors.empty).toBeVisible();
  await errors.close();
  await shell.openNavigation();
  await expect(errors.openCount).toHaveCount(0);
});
