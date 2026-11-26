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

  get banner(): Locator {
    return this.#screen.getByRole("banner");
  }

  userName(name: string): Locator {
    return this.banner.getByText(name, { exact: true });
  }

  async signOut(): Promise<void> {
    await this.banner.getByRole("button", { name: "Sign out" }).click();
  }
}
