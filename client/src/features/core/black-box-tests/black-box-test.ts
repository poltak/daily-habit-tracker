/* oxlint-disable no-empty-pattern -- Playwright reads the fixtures that a fixture needs from its first parameter, so a fixture that needs none has an empty pattern. */

// The Playwright documentation names the second parameter of a fixture `use`.
// Here it is `provide`, because lint takes `use` for the React hook.

import {
  expect,
  test as base,
  type APIRequestContext,
  type Page,
  type Request,
} from "@playwright/test";
import { PasskeySignInPageObject } from "../../auth/black-box-tests/passkey-sign-in-page-object.js";

/** The setup code of the Worker in `scripts/black-box-next.mjs`. */
const SETUP_CODE = "black-box-setup-code";
const RESET_PATH = "/api/__black-box/reset";
const RESET_ATTEMPTS = 60;

interface BlackBoxOptions {
  /**
   * Sign the owner in before the test starts. Defaults to true. A test with
   * `false` starts on an instance where passkey sign-in protects the owner
   * pages, and no passkey exists yet. A signed-in test starts with the
   * fixture saving the owner's passkey through the sign-in page with the setup
   * code, and gives the test that page.
   */
  authenticated: boolean;
  /**
   * Give the browser of `page` a passkey device, as a phone or a laptop has.
   * It says yes to each passkey request. Defaults to false.
   */
  passkeyDevice: boolean;
}

interface BlackBoxFixtures {
  resetDatabase: void;
  signIn: PasskeySignInPageObject;
  /** The code that saves the first passkey of a new instance. */
  setupCode: string;
  /** A page in a second browser, with no session: a visitor of the app. */
  visitorPage: Page;
  /**
   * A page in a second browser with a passkey device of its own and no
   * session: the owner's other phone or laptop.
   */
  otherDevicePage: Page;
}

/**
 * Each Worker has one database for a whole run, so each test starts with an
 * empty one. The reset route exists only on the black-box Workers.
 */
async function resetApp(request: APIRequestContext): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const reset = await request.post(RESET_PATH);
      if (reset.status() !== 204) {
        throw new Error(`The reset of the app failed: ${reset.status()}`);
      }
      return;
    } catch (error) {
      if (attempt >= RESET_ATTEMPTS || !isRefused(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function isRefused(error: unknown): boolean {
  return error instanceof Error && error.message.includes("ECONNREFUSED");
}

/** A Chromium virtual authenticator that answers as a phone does. */
async function withPasskeyDevice(
  page: Page,
  provide: (page: Page) => Promise<void>,
) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("WebAuthn.enable");
    await session.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await provide(page);
  } finally {
    // A virtual device left open can block context.close() after a service worker runs.
    await session.send("WebAuthn.disable").catch(() => {});
    await session.detach().catch(() => {});
  }
}

export const test = base.extend<BlackBoxOptions & BlackBoxFixtures>({
  authenticated: [true, { option: true }],
  passkeyDevice: [false, { option: true }],
  setupCode: async ({}, provide) => {
    await provide(SETUP_CODE);
  },
  // A request-only test also needs an empty database, but no browser page.
  resetDatabase: [
    async ({ request }, provide) => {
      await resetApp(request);
      await provide();
    },
    { auto: true },
  ],
  page: async (
    { page, authenticated, passkeyDevice, setupCode, baseURL },
    provide,
  ) => {
    const uncaughtErrors: Error[] = [];
    page.on("pageerror", (error) => uncaughtErrors.push(error));
    const inFlight = new Set<Request>();
    // Only requests to the local Worker need to finish before the page closes.
    page.on("request", (request) => {
      if (new URL(request.url()).origin === baseURL) {
        inFlight.add(request);
      }
    });
    page.on("requestfinished", (request) => inFlight.delete(request));
    page.on("requestfailed", (request) => inFlight.delete(request));
    // A new document drops the requests of the old one, and Playwright then
    // reports no end for them.
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) {
        inFlight.clear();
      }
    });
    async function visit() {
      if (authenticated) {
        const signIn = new PasskeySignInPageObject(page);
        await signIn.goto();
        await signIn.setUp(setupCode);
      }
      await provide(page);
      // Closing a page with open requests can stop the local Worker.
      // A page can keep polling, so give it at most five seconds.
      const deadline = Date.now() + 5000;
      while (inFlight.size > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    if (passkeyDevice || authenticated) {
      await withPasskeyDevice(page, visit);
    } else {
      await visit();
    }
    expect(
      uncaughtErrors,
      "Normal use must not cause an error that no code caught",
    ).toEqual([]);
  },
  signIn: async ({ page }, provide) => {
    await provide(new PasskeySignInPageObject(page));
  },
  otherDevicePage: async ({ browser, baseURL, page }, provide) => {
    // Sign in on the first device before opening the second one.
    void page;
    const context = await browser.newContext({ baseURL, timezoneId: "UTC" });
    try {
      await withPasskeyDevice(await context.newPage(), provide);
    } finally {
      await context.close();
    }
  },
  visitorPage: async ({ browser, baseURL, page }, provide) => {
    void page;
    const context = await browser.newContext({ baseURL, timezoneId: "UTC" });
    try {
      await provide(await context.newPage());
    } finally {
      await context.close();
    }
  },
});
