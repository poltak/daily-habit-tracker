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

  get requestToast(): Locator {
    return this.#screen.getByRole("dialog", {
      name: "The request did not complete",
      exact: true,
    });
  }

  fieldMessage(message: string): Locator {
    return this.#screen.getByText(message, { exact: true });
  }

  get emailField(): Locator {
    return this.#screen.getByLabel("Email");
  }

  get passwordField(): Locator {
    return this.#screen.getByLabel("Password");
  }

  /** The page shows this link only when a visitor can make an account. */
  get signUpLink(): Locator {
    return this.#screen.getByRole("link", { name: "Sign up", exact: true });
  }

  async openSignUp(): Promise<void> {
    await this.signUpLink.click();
    await this.heading.waitFor({ state: "hidden" });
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
