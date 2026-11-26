import type { WebApp } from "@e2e-dev/web";
import type { Locator, Screen } from "e2e";

export interface SignInCredentials {
  email: string;
  password: string;
}

export class SignInPageObject {
  readonly #app: WebApp;
  readonly #screen: Screen;

  constructor(app: WebApp, screen: Screen) {
    this.#app = app;
    this.#screen = screen;
  }

  async goto(): Promise<void> {
    await this.#app.open("/login");
  }

  get heading(): Locator {
    return this.#screen.getByRole("heading", { name: /^Sign in to / });
  }

  get emailField(): Locator {
    return this.#screen.getByLabel("Email");
  }

  get passwordField(): Locator {
    return this.#screen.getByLabel("Password");
  }

  get message(): Locator {
    return this.#screen.getByRole("alert");
  }

  async signIn(credentials: SignInCredentials): Promise<void> {
    await this.emailField.fill(credentials.email);
    await this.passwordField.fill(credentials.password);
    await this.#screen
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
  }
}
