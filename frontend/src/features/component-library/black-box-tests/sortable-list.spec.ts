import { expect } from "@playwright/test";
import { test } from "../../core/black-box-tests/black-box-test.js";
import { ComponentLibraryPageObject } from "./component-library-page-object.js";

test.use({ authenticated: false });

test("shows the held row above a faded placeholder", async ({ page }) => {
  const gallery = new ComponentLibraryPageObject(page);
  await gallery.goto();
  await gallery.dragStep("Draft", "Publish", true);
  await expect(gallery.draggedStep).toHaveCount(1);
  await expect(gallery.publishingItems.first()).toHaveCSS("opacity", "0.4");
  await expect(gallery.moveHandle("Draft")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(gallery.sortableAnnouncement).toHaveText(
    "Draft moved to position 3 of 3.",
  );
  await gallery.releaseStep();
  await expect(gallery.publishingItems).toHaveText([
    "Review",
    "Publish",
    "Draft",
  ]);
});

test.describe("touch input", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("reorders publishing steps with touch", async ({ page }) => {
    const gallery = new ComponentLibraryPageObject(page);
    await gallery.goto();
    await gallery.dragStepWithTouch("Draft", "Publish");
    await expect(gallery.publishingItems).toHaveText([
      "Review",
      "Publish",
      "Draft",
    ]);
    await expect(gallery.sortableAnnouncement).toHaveText(
      "Dropped Draft at position 3 of 3.",
    );
  });
});

test("reorders publishing steps with the pointer", async ({ page }) => {
  const gallery = new ComponentLibraryPageObject(page);
  await gallery.goto();
  await expect(gallery.publishingItems).toHaveText([
    "Draft",
    "Review",
    "Publish",
  ]);
  await gallery.dragStep("Draft", "Publish");
  await expect(gallery.publishingItems).toHaveText([
    "Review",
    "Publish",
    "Draft",
  ]);
  await gallery.dragStep("Draft", "Review");
  await expect(gallery.publishingItems).toHaveText([
    "Draft",
    "Review",
    "Publish",
  ]);
});

test("reorders publishing steps with the keyboard and keeps focus", async ({
  page,
}) => {
  const gallery = new ComponentLibraryPageObject(page);
  await gallery.goto();
  await gallery.moveStepWithKeyboard("Draft", "ArrowDown");
  await expect(gallery.publishingItems).toHaveText([
    "Review",
    "Draft",
    "Publish",
  ]);
  await expect(gallery.moveHandle("Draft")).toBeFocused();
  await expect(gallery.sortableAnnouncement).toHaveText(
    "Dropped Draft at position 2 of 3.",
  );
  await gallery.moveStepWithKeyboard("Draft", "ArrowUp");
  await expect(gallery.publishingItems).toHaveText([
    "Draft",
    "Review",
    "Publish",
  ]);
});

test("cancels a keyboard move without changing the order", async ({ page }) => {
  const gallery = new ComponentLibraryPageObject(page);
  await gallery.goto();
  await gallery.moveStepWithKeyboard("Draft", "ArrowDown", true);
  await expect(gallery.publishingItems).toHaveText([
    "Draft",
    "Review",
    "Publish",
  ]);
  await expect(gallery.moveHandle("Draft")).toBeFocused();
  await expect(gallery.sortableAnnouncement).toHaveText(
    "Cancelled moving Draft. The order did not change.",
  );
});
