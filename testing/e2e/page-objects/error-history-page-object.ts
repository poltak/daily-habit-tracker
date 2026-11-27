import type { Locator, Screen } from "e2e";

/** The error history dialog, its toasts, and its count in the sidebar. */
export class ErrorHistoryPageObject {
  readonly #screen: Screen;

  constructor(screen: Screen) {
    this.#screen = screen;
  }

  async open(): Promise<void> {
    await this.#screen
      .getByRole("button", { name: /^Error history(?:, \d+ open)?$/ })
      .click();
    await this.dialog.waitFor();
  }

  async close(): Promise<void> {
    await this.dialog
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await this.dialog.waitFor({ state: "hidden" });
  }

  async waitForHistorySaved(): Promise<void> {
    await this.#screen
      .getByRole("button", { name: "Retry history", exact: true })
      .waitFor({ state: "detached" });
  }

  get dialog(): Locator {
    return this.#screen.getByRole("dialog", {
      name: "Error history",
      exact: true,
    });
  }

  get openCount(): Locator {
    return this.#screen.getByRole("listitem").filter({
      has: this.#screen.getByRole("button", {
        name: /^Error history, [1-9]\d* open$/,
      }),
    });
  }

  get toast(): Locator {
    return this.#screen.getByRole("dialog", {
      name: "The request did not complete",
      exact: true,
    });
  }

  get rows(): Locator {
    return this.#screen
      .getByRole("list", { name: "Tracked errors", exact: true })
      .getByRole("listitem");
  }

  get empty(): Locator {
    return this.#screen.getByText("No errors match these filters", {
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
    await this.#screen
      .getByRole("combobox", { name: `Error ${name}`, exact: true })
      .click();
    await this.#screen
      .getByRole("option", { name: value, exact: true })
      .click();
  }

  dismissButton(index: number): Locator {
    return this.rows.nth(index).getByRole("button", { name: /^Dismiss / });
  }

  async dismissAt(index: number): Promise<void> {
    await this.dismissButton(index).click();
  }

  async dismissFirst(): Promise<void> {
    await this.dismissAt(0);
  }

  async openDetails(): Promise<void> {
    await this.debugButton.first().click();
  }

  get levelFilter(): Locator {
    return this.#screen.getByRole("combobox", {
      name: "Error level",
      exact: true,
    });
  }

  async focusLevelFilter(): Promise<void> {
    await this.levelFilter.focus();
  }

  get dismissalStatus(): Locator {
    return this.#screen.getByRole("status", {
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
    return this.#screen.getByLabel(/^Debug details for /);
  }
}
