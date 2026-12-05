/**
 * Project-owned E2E prerequisite fixture adapter.
 *
 * Scenarios call these domain helpers instead of importing application code or
 * calling backend API routes directly. During a rewrite, update only this file
 * so the black box scenarios stay decoupled from implementation details.
 */
import type { Browser, WebApp } from "@e2e-dev/web";

export interface ResetApplicationOptions {
  accountMode?: "singleOwner" | "openSignUp";
}

export async function resetApp(
  app: WebApp,
  browser: Browser,
  options?: ResetApplicationOptions,
): Promise<void> {
  const response = await fetch(`${app.baseUrl}/__e2e/reset`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(options ?? {}),
  });
  if (!response.ok) {
    throw new Error(`E2E app reset failed with status ${response.status}.`);
  }
  await browser.clearCookies();
}

// The owner signs in with a passkey. The port of the old browser specs
// (daymark-rmd) adds that sign-in here.

const API_REQUESTS = "**/api/**";

// Aborting only API requests leaves the page and its assets loaded, as a lost
// connection does.
export async function goOffline(browser: Browser): Promise<void> {
  await browser.route(API_REQUESTS, (route) => route.abort());
}

export async function goOnline(browser: Browser): Promise<void> {
  await browser.unroute(API_REQUESTS);
}
