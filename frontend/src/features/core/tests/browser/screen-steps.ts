import type { Locator, Page } from "@playwright/test";

type ScreenLocator = (
  | { role: Parameters<Page["getByRole"]>[0]; name: string }
  | { label: string }
  | { name: string }
) & { within?: { role: Parameters<Page["getByRole"]>[0]; name: string } };

export type ScreenStep = (
  | { action: "back" }
  | (ScreenLocator & { action: "fill"; value: string })
  | (ScreenLocator & { action: "click" | "focus" | "waitFor" })
  | {
      action: "drag";
      from: ScreenLocator;
      to: ScreenLocator;
      hold?: boolean;
    }
) & { width?: "desktop" | "phone" };

function screenLocator(page: Page, locator: ScreenLocator): Locator {
  const root = locator.within
    ? page.getByRole(locator.within.role, {
        name: locator.within.name,
        exact: true,
      })
    : page;
  if ("role" in locator) {
    return root.getByRole(locator.role, { name: locator.name, exact: true });
  }
  if ("label" in locator) {
    return root.getByLabel(locator.label, { exact: true });
  }
  return root.getByText(locator.name, { exact: true });
}

export async function runScreenSteps(
  page: Page,
  steps: readonly ScreenStep[],
  width: "desktop" | "phone",
): Promise<void> {
  for (const step of steps) {
    if (step.width && step.width !== width) {
      continue;
    }
    if (step.action === "back") {
      await page.goBack();
      continue;
    }
    if (step.action === "fill") {
      await screenLocator(page, step).fill(step.value);
      continue;
    }
    if (step.action === "drag") {
      const source = screenLocator(page, step.from);
      const target = screenLocator(page, step.to);
      await source.scrollIntoViewIfNeeded();
      const sourceBox = await source.boundingBox();
      if (!sourceBox) {
        throw new Error("A drag source has no visible box.");
      }
      await page.mouse.move(
        sourceBox.x + sourceBox.width / 2,
        sourceBox.y + sourceBox.height / 2,
      );
      await page.mouse.down();
      // Scroll only after the press, so that a far target cannot move the
      // source out of the viewport before the pointer holds it.
      await target.scrollIntoViewIfNeeded();
      const targetBox = await target.boundingBox();
      if (!targetBox) {
        await page.mouse.up();
        throw new Error("A drag target has no visible box.");
      }
      await page.mouse.move(
        targetBox.x + targetBox.width / 2,
        targetBox.y + targetBox.height / 2,
        { steps: 10 },
      );
      if (!step.hold) {
        await page.mouse.up();
      }
    } else {
      const target = screenLocator(page, step);
      if (step.action === "focus") {
        await target.press("Shift+Tab");
        await page.keyboard.press("Tab");
      } else {
        await target[step.action]();
        if (step.action === "waitFor") {
          await target.scrollIntoViewIfNeeded();
        }
      }
    }
  }
}
