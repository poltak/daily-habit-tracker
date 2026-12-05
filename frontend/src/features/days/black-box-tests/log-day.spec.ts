import { expect } from "@playwright/test";
import { test } from "../../core/black-box-tests/black-box-test.js";
import { LogPageObject } from "./log-page-object.js";

const GYM = { group: "Health", name: "Gym" };
const WALK = { group: "Health", name: "Walk" };
const SLEEP = { group: "Health", name: "Sleep" };
const MUSIC = { group: "Leisure", name: "Music" };

test.describe("log a day", () => {
  test("should auto-save the entry once a mood is picked, keeping earlier activities", async ({
    page,
  }) => {
    const log = new LogPageObject(page);
    await log.goto();
    const today = await log.currentDate();
    await expect(log.heading).toHaveText("How was your day?");
    await expect(log.saveTitle).toHaveText("Pick a mood to log this day");
    await expect(log.deleteButton).toBeHidden();
    await expect(
      log.saveDetail(`${LogPageObject.friendlyDate(today)} · 0 activities`),
    ).toBeVisible();

    await log.toggleActivity(WALK);
    await log.toggleActivity(MUSIC);
    await expect(log.selectedCount("2 selected")).toBeVisible();
    await expect(log.selectedActivity("Walk")).toBeVisible();
    await expect(log.selectedActivity("Music")).toBeVisible();
    await expect(log.saveTitle).toHaveText("Pick a mood to log this day");
    await expect(log.deleteButton).toBeHidden();

    await log.chooseMood("Good");

    await expect(log.saveTitle).toHaveText("Your entry is saved");
    await expect(log.deleteButton).toBeVisible();
    await expect(
      log.saveDetail(`${LogPageObject.friendlyDate(today)} · 2 activities`),
    ).toBeVisible();
  });

  test("should keep a saved day after a reload", async ({ page }) => {
    const log = new LogPageObject(page);
    await log.goto();
    await log.logDay({ mood: "Meh", activities: [WALK, MUSIC] });

    await log.goto();

    await expect(log.chosenMood("Meh")).toBeVisible();
    await expect(log.chosenMood("Good")).toBeHidden();
    await expect(log.selectedActivity("Walk")).toBeVisible();
    await expect(log.selectedActivity("Music")).toBeVisible();
    await expect(log.deleteButton).toBeVisible();
    await expect(log.saveTitle).toHaveText("Your entry is saved");
  });

  test("should keep an activity tap before a mood is chosen, then save when a mood is picked", async ({
    page,
  }) => {
    const log = new LogPageObject(page);
    await log.goto();
    await log.toggleActivity(GYM);
    await log.selectedActivity("Gym").waitFor();

    await log.goto();

    await expect(log.selectedActivity("Gym")).toBeVisible();
    await expect(log.doneGoalSwitch("Move your body")).toBeVisible();
    await expect(log.saveTitle).toHaveText("Pick a mood to log this day");
    await expect(log.deleteButton).toBeHidden();

    await log.chooseMood("Rad");
    await expect(log.saveTitle).toHaveText("Your entry is saved");
    await expect(log.deleteButton).toBeVisible();

    await log.goto();
    await expect(log.chosenMood("Rad")).toBeVisible();
    await expect(log.selectedActivity("Gym")).toBeVisible();
    await expect(log.saveTitle).toHaveText("Your entry is saved");
  });

  test("should keep activities that the owner taps one after the other without waiting", async ({
    page,
  }) => {
    const log = new LogPageObject(page);
    await log.goto();

    await log.tapActivitiesQuickly([WALK, SLEEP, MUSIC]);
    await log.goto();

    await expect(log.selectedCount("3 selected")).toBeVisible();
    await expect(log.selectedActivity("Walk")).toBeVisible();
    await expect(log.selectedActivity("Sleep")).toBeVisible();
    await expect(log.selectedActivity("Music")).toBeVisible();
  });

  test("should delete a saved day after the owner agrees", async ({ page }) => {
    const log = new LogPageObject(page);
    await log.goto();
    const today = await log.currentDate();
    await log.logDay({ mood: "Rad", activities: [MUSIC] });

    await log.deleteEntry();

    await expect(log.notice("Entry deleted.")).toBeVisible();
    await expect(log.saveTitle).toHaveText("Pick a mood to log this day");
    await expect(log.chosenMood("Rad")).toBeHidden();
    await log.goto();
    await expect(log.chosenMood("Rad")).toBeHidden();
    await expect(log.selectedActivitiesEmpty).toBeVisible();
    await expect(
      log.saveDetail(`${LogPageObject.friendlyDate(today)} · 0 activities`),
    ).toBeVisible();
  });

  test("should keep the day when the owner does not agree to the delete", async ({
    page,
  }) => {
    const log = new LogPageObject(page);
    await log.goto();
    const today = await log.currentDate();
    await log.logDay({ mood: "Rad" });

    const question = await log.declineDeleteEntry();

    expect(question).toBe(
      `Delete the entry for ${LogPageObject.friendlyDate(today)}?`,
    );
    await expect(log.saveTitle).toHaveText("Your entry is saved");
    await expect(log.chosenMood("Rad")).toBeVisible();
  });

  test("should show a back to top button after scrolling down on mobile and return to the top", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    const log = new LogPageObject(page);
    await log.goto();
    await expect(log.backToTopButton).toBeHidden();

    await log.openGroup(WALK);
    await log.openGroup(MUSIC);
    await log.saveTitle.scrollIntoViewIfNeeded();

    await expect(log.backToTopButton).toBeVisible();
    await log.backToTopButton.click();

    await expect(log.backToTopButton).toBeHidden();
    await expect(log.heading).toBeInViewport();
  });
});
