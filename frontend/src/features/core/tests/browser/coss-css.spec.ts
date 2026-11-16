import { expect } from "@playwright/test";
import { test } from "../../black-box-tests/black-box-test.js";
import { serveCossCssPage } from "./coss-css-page.js";

test.use({ authenticated: false });

test("built CSS supplies coss animations, fonts, and breakpoints without a gallery", async ({
  page,
}) => {
  await serveCossCssPage(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    await page.goto("/__coss-css");
    await page.locator("html").evaluate((element, dark) => {
      element.classList.toggle("dark", dark);
    }, colorScheme === "dark");
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const skeleton = page.getByRole("status", { name: "Skeleton animation" });
      await expect(skeleton).toHaveCSS("animation-name", "skeleton");
      await expect(skeleton).toHaveCSS("animation-duration", "2s");
      for (const animation of [
        "success-odd",
        "success-even",
        "error-odd",
        "error-even",
      ]) {
        const toast = page.getByRole("status", {
          name: animation,
          exact: true,
        });
        await expect(toast).toHaveCSS("animation-name", `toast-${animation}`);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(toast).toHaveCSS("animation-name", "none");
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
      for (const name of ["sans", "heading", "mono"]) {
        const font = await page
          .getByText(`Font ${name}`, { exact: true })
          .evaluate(async (element, token) => {
            const document = element.ownerDocument;
            await document.fonts.ready;
            const declarations: string[] = [];
            const readRules = (rules: CSSRuleList) => {
              for (const rule of rules) {
                if (
                  rule instanceof CSSStyleRule &&
                  rule.selectorText === `.font-${token}`
                ) {
                  declarations.push(rule.style.fontFamily);
                }
                if ("cssRules" in rule) {
                  readRules((rule as CSSGroupingRule).cssRules);
                }
              }
            };
            for (const sheet of document.styleSheets) {
              readRules(sheet.cssRules);
            }
            const probe = document.createElement("span");
            probe.style.fontFamily = declarations.at(-1) ?? "";
            document.body.append(probe);
            const expected = getComputedStyle(probe).fontFamily;
            probe.remove();
            const style = getComputedStyle(element);
            return {
              family: style.fontFamily,
              expected,
              declaration: declarations.at(-1),
              loaded: document.fonts.check(`12px ${style.fontFamily}`),
            };
          }, name);
        expect(font.declaration).toBeTruthy();
        expect(font.family).toBe(font.expected);
        expect(font.loaded).toBe(true);
      }
    }
    for (const [name, breakpoint] of [
      ["sm", 640],
      ["md", 800],
      ["lg", 1024],
      ["xl", 1280],
      ["2xl", 1536],
      ["3xl", 1600],
      ["4xl", 2000],
    ] as const) {
      const probe = page.getByText(`Breakpoint ${name}`, { exact: true });
      await page.setViewportSize({ width: breakpoint - 1, height: 900 });
      await expect(probe).toHaveCSS("display", "none");
      await page.setViewportSize({ width: breakpoint, height: 900 });
      await expect(probe).toHaveCSS("display", "block");
    }
  }
});
