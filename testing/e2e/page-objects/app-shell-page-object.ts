import type { WebApp } from "@e2e-dev/web";
import type { Locator, Screen } from "e2e";

export class AppShellPageObject {
  readonly #app: WebApp;
  readonly #screen: Screen;

  constructor(app: WebApp, screen: Screen) {
    this.#app = app;
    this.#screen = screen;
  }

  async goto(): Promise<void> {
    await this.#app.open("/");
  }

  /** Opens an address as a link from outside the app does. */
  async openAddress(address: string): Promise<void> {
    await this.#app.open(address);
  }

  get banner(): Locator {
    return this.#screen.getByRole("banner");
  }

  userName(name: string): Locator {
    return this.banner.getByText(name, { exact: true });
  }

  /**
   * The reason for a sign-out that failed. It shows below the header. A page
   * can also show an alert, so a test checks the text.
   */
  get signOutMessage(): Locator {
    return this.#screen.getByRole("alert");
  }

  async signOut(): Promise<void> {
    await this.banner.getByRole("button", { name: "Sign out" }).click();
  }

  get sidebarTrigger(): Locator {
    return this.#screen.getByRole("button", {
      name: "Toggle Sidebar",
      exact: true,
    });
  }

  get sidebarDialog(): Locator {
    return this.#screen.getByRole("dialog", { name: "Sidebar", exact: true });
  }

  get navigation(): Locator {
    return this.#screen.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
  }

  async openNavigation(): Promise<void> {
    await this.sidebarTrigger.click();
  }

  async closeNavigation(): Promise<void> {
    await this.sidebarDialog.press("Escape");
  }
}
