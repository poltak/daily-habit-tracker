import { NotesNavigationPageObject } from "../../notes/black-box-tests/notes-navigation-page-object.js";
import type { Locator, Page } from "@playwright/test";

export class ErrorsPageObject {
  constructor(private readonly page: Page) {}

  async gotoMissingNote(): Promise<void> {
    await this.page.goto("/notes/00000000-0000-4000-8000-000000000000");
  }

  async failRequestOffline(): Promise<void> {
    const notes = new NotesNavigationPageObject(this.page);
    await notes.goto("/notes");
    await notes.addNote("Offline example");
    // The edit page opens from the list in state, so it sends no request.
    // Leaving the page for the list reloads it, and that request fails offline.
    await notes.editNote("Offline example");
    await notes.editHeading.waitFor();
    await this.page.context().setOffline(true);
    await notes.cancelEdit();
    await this.toast.waitFor();
    await this.page.context().setOffline(false);
  }

  async gotoGallery(): Promise<void> {
    await this.page.goto("/components");
  }

  async reload(): Promise<void> {
    await this.page.reload();
  }

  async open(): Promise<void> {
    await this.page
      .getByRole("button", { name: /^Error history(?:, \d+ open)?$/ })
      .click();
    await this.dialog.waitFor();
  }

  async waitForHistorySaved(): Promise<void> {
    await this.page
      .getByRole("button", {
        name: "Retry history",
        exact: true,
        includeHidden: true,
      })
      .waitFor({ state: "detached" });
  }

  async close(): Promise<void> {
    await this.dialog
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await this.dialog.waitFor({ state: "hidden" });
  }

  get dialog(): Locator {
    return this.page.getByRole("dialog", {
      name: "Error history",
      exact: true,
    });
  }

  get gallery(): Locator {
    return this.page.getByRole("region", {
      name: "Error history",
      exact: true,
    });
  }

  get openCount(): Locator {
    return this.page.getByRole("listitem").filter({
      has: this.page.getByRole("button", {
        name: /^Error history, [1-9]\d* open$/,
      }),
    });
  }

  get toast(): Locator {
    return this.page.getByRole("dialog", {
      name: "The request did not complete",
      exact: true,
    });
  }

  get rows(): Locator {
    return this.page
      .getByRole("list", { name: "Tracked errors", exact: true })
      .getByRole("listitem");
  }

  get empty(): Locator {
    return this.page.getByText("No errors match these filters", {
      exact: true,
    });
  }

  get resolvedBadge(): Locator {
    return this.rows.getByText("Resolved", { exact: true });
  }

  get dismissedBadge(): Locator {
    return this.rows.getByText("Dismissed", { exact: true });
  }

  async filter(name: "level" | "state" | "time", value: string): Promise<void> {
    await this.page
      .getByRole("combobox", { name: `Error ${name}`, exact: true })
      .click();
    await this.page.getByRole("option", { name: value, exact: true }).click();
  }

  dismissButton(index: number): Locator {
    return this.rows.nth(index).getByRole("button", { name: /^Dismiss / });
  }

  async dismissAt(index: number): Promise<void> {
    await this.dismissButton(index).click();
  }

  async dismissFirst(): Promise<void> {
    await this.rows
      .first()
      .getByRole("button", { name: /^Dismiss / })
      .click();
  }

  async openDetails(): Promise<void> {
    await this.rows
      .first()
      .getByRole("button", { name: "Debug details", exact: true })
      .click();
  }

  get levelFilter(): Locator {
    return this.page.getByRole("combobox", {
      name: "Error level",
      exact: true,
    });
  }

  async focusLevelFilter(): Promise<void> {
    await this.levelFilter.focus();
  }

  get dismissalStatus(): Locator {
    return this.page.getByRole("status", {
      name: "Dismissal status",
      exact: true,
    });
  }

  get debugButton(): Locator {
    return this.rows.getByRole("button", {
      name: "Debug details",
      exact: true,
    });
  }

  get details(): Locator {
    return this.page.getByLabel(/^Debug details for /);
  }
}
