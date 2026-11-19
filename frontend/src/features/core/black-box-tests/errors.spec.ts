import { expect } from "@playwright/test";
import { test } from "./black-box-test.js";
import { ErrorsPageObject } from "./errors-page-object.js";
import { NotesNavigationPageObject } from "../../notes/black-box-tests/notes-navigation-page-object.js";

test("a failed request shows a toast and can be dismissed from stored history", async ({
  page,
}) => {
  const errors = new ErrorsPageObject(page);
  const notes = new NotesNavigationPageObject(page);
  await errors.failRequestOffline();
  await expect(errors.toast).toHaveCount(1);
  await expect(errors.openCount).toHaveText("1");
  await errors.open();
  await expect(errors.rows).toHaveCount(1);
  await errors.openDetails();
  await expect(errors.details).toContainText("GET");
  await expect(errors.details).toContainText("stack");
  await errors.dismissFirst();
  await expect(errors.empty).toBeVisible();
  await expect(errors.empty).toBeFocused();
  await errors.filter("state", "Dismissed");
  await expect(errors.rows).toHaveCount(1);
  await expect(errors.dismissedBadge).toBeVisible();
  await errors.close();
  await expect(errors.openCount).toHaveCount(0);
  await notes.goto("/notes");
  await errors.reload();
  await errors.open();
  await errors.filter("state", "Dismissed");
  await expect(errors.rows).toHaveCount(1);
});

test("a later successful request resolves an offline failure and removes the sidebar count", async ({
  page,
  context,
}) => {
  const errors = new ErrorsPageObject(page);
  const notes = new NotesNavigationPageObject(page);
  await notes.goto("/notes");
  await notes.addNote("Error recovery", "A note that can be saved again.");
  await notes.editNote("Error recovery");
  await context.setOffline(true);
  await notes.saveNote("Changed offline");
  await expect(notes.saveError).toContainText("No connection");
  await expect(notes.saveFailureToast).toHaveCount(1);
  await expect(errors.openCount).toHaveText("1");
  await context.setOffline(false);
  await notes.saveNote("Changed online");
  await expect(notes.heading).toBeVisible();
  await expect(errors.openCount).toHaveCount(0);
  await errors.open();
  await expect(errors.empty).toBeVisible();
  await errors.filter("state", "Resolved");
  await expect(errors.rows).toHaveCount(1);
  await expect(errors.resolvedBadge).toBeVisible();
  await errors.close();
  await errors.reload();
  await errors.open();
  await errors.filter("state", "Resolved");
  await expect(errors.rows).toHaveCount(1);
});

test("the gallery filters each error level and shows the empty state", async ({
  page,
}) => {
  const errors = new ErrorsPageObject(page);
  await errors.gotoGallery();
  await expect(errors.rows).toHaveCount(3);
  await errors.filter("level", "Info");
  await expect(errors.rows).toHaveCount(1);
  await expect(errors.rows).toContainText("A newer copy is available");
  await errors.filter("level", "Warning");
  await expect(errors.rows).toContainText("The connection is slow");
  await errors.filter("level", "Error");
  await expect(errors.rows).toContainText("Notes could not load");
  await errors.filter("time", "Last 24 hours");
  await expect(errors.rows).toHaveCount(1);
  await errors.filter("state", "Resolved");
  await expect(errors.empty).toBeVisible();
});

for (const position of [0, 1]) {
  test(`dismiss moves focus to the ${position === 0 ? "next" : "previous"} row`, async ({
    page,
    context,
  }) => {
    const errors = new ErrorsPageObject(page);
    const notes = new NotesNavigationPageObject(page);
    await notes.goto("/notes");
    await notes.addNote("Focus example");
    await notes.addNote("Second example");
    await notes.editNote("Focus example");
    await context.setOffline(true);
    await notes.saveNote("Failed save");
    await expect(notes.saveError).toContainText("No connection");
    // The edit page loads its note each time it opens, so this load fails.
    await notes.openNotesList();
    await notes.editNote("Second example");
    await expect(errors.openCount).toHaveText("2");
    await context.setOffline(false);
    await errors.open();
    await expect(errors.rows).toHaveCount(2);
    await errors.dismissAt(position);
    await expect(errors.rows).toHaveCount(1);
    await errors.waitForHistorySaved();
    await expect(errors.dismissButton(0)).toBeFocused();
    await errors.dismissFirst();
    await expect(errors.empty).toBeFocused();
  });
}

test("a failed dismissal restores focus and permits another announcement", async ({
  page,
  failDismissal,
}) => {
  const errors = new ErrorsPageObject(page);
  await errors.failRequestOffline();
  await errors.open();
  await expect(errors.rows).toHaveCount(1);
  for (let attempt = 0; attempt < 2; attempt++) {
    const release = await failDismissal();
    await errors.dismissFirst();
    await expect(errors.dismissalStatus).toHaveText(
      "Dismissed The request did not complete",
    );
    await expect(errors.empty).toBeFocused();
    release();
    await expect(errors.dismissButton(0)).toBeFocused();
    await expect(errors.dismissalStatus).toHaveText("");
  }
});

test("dismiss keeps focus in a populated list with All states selected", async ({
  page,
}) => {
  const errors = new ErrorsPageObject(page);
  await errors.failRequestOffline();
  await errors.open();
  await errors.filter("state", "All states");
  await errors.dismissFirst();
  await expect(errors.rows).toHaveCount(1);
  await expect(errors.debugButton).toBeFocused();
});

test("a failed dismissal keeps focus on the filter the user selected", async ({
  page,
  failDismissal,
}) => {
  const errors = new ErrorsPageObject(page);
  await errors.failRequestOffline();
  await errors.open();
  const release = await failDismissal();
  await errors.dismissFirst();
  await expect(errors.empty).toBeFocused();
  await errors.focusLevelFilter();
  await expect(errors.levelFilter).toBeFocused();
  release();
  await expect(errors.rows).toHaveCount(1);
  await expect(errors.dismissalStatus).toHaveText("");
  await expect(errors.levelFilter).toBeFocused();
});
