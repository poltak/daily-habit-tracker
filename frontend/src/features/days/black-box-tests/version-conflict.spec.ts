import { expect } from "@playwright/test";
import { test } from "../../core/black-box-tests/black-box-test.js";
import { PasskeySignInPageObject } from "../../auth/black-box-tests/passkey-sign-in-page-object.js";
import { LogPageObject } from "./log-page-object.js";

const WALK = { group: "Health", name: "Walk" };

test.describe("two devices change the same day", () => {
  test("should refuse a stale delete, and show the other device's entry after a reload", async ({
    page,
    otherDevicePage,
    setupCode,
  }) => {
    const log = new LogPageObject(page);
    const otherLog = new LogPageObject(otherDevicePage);
    const otherSignIn = new PasskeySignInPageObject(otherDevicePage);
    await log.goto();
    await log.logDay({ mood: "Good" });
    await otherSignIn.goto();
    await otherSignIn.recover(setupCode);
    await otherLog.waitUntilLoaded();

    await otherLog.deleteEntry();
    await otherLog.logDay({ mood: "Bad", activities: [WALK] });
    await log.askToDeleteEntry();

    await expect(
      log.notice("This entry changed on another device."),
    ).toBeVisible();
    await expect(log.saveTitle).toHaveText("Your entry is saved");
    await log.goto();
    await expect(log.chosenMood("Bad")).toBeVisible();
    await expect(log.selectedActivity("Walk")).toBeVisible();
    await expect(log.saveTitle).toHaveText("Your entry is saved");
  });
});
