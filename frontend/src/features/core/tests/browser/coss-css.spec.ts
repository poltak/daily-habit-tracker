import { expect } from "@playwright/test";
import { test } from "../../black-box-tests/black-box-test.js";

test.use({ authenticated: false });

test("coss CSS animates skeletons and toast updates", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/components");
      const skeleton = page
        .getByRole("status", { name: "Loading the summary" })
        .locator('[data-slot="skeleton"]')
        .first();
      await expect(skeleton).toHaveCSS("animation-name", "skeleton");
      await expect(skeleton).toHaveCSS("animation-duration", "2s");
      await page
        .getByRole("button", { name: "Show toast", exact: true })
        .click();
      const toast = page
        .getByRole("dialog")
        .filter({ hasText: "Changes saved" });
      await expect(toast).toBeVisible();
      await page
        .getByRole("button", { name: "Update toast", exact: true })
        .click();
      await expect(toast).toHaveCSS("animation-name", "toast-success-odd");
      await page
        .getByRole("button", { name: "Update toast", exact: true })
        .click();
      await expect(toast).toHaveCSS("animation-name", "toast-success-even");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(toast).toHaveCSS("animation-name", "none");
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
  }
});
