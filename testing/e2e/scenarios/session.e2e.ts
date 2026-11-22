import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { owner } from "../project.ts";

test("sign-in persists after reload", async ({ app, browser, screen }) => {
  await app.open("/");
  await screen.getByLabel("Email").fill(owner.email);
  await screen.getByLabel("Password").fill(owner.password);
  await screen.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    screen.getByRole("banner").getByText(owner.name, { exact: true }),
  ).toBeVisible();
  await browser.reload();
  await expect(screen.getByRole("banner")).toContainText(owner.name);
});
