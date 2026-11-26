/**
 * Project-owned E2E prerequisite fixture adapter.
 *
 * Scenarios call these domain helpers instead of importing application code or
 * calling backend API routes directly. During a rewrite, update only this file
 * so the black box scenarios stay decoupled from implementation details.
 */
import type { Browser, Cookie, WebApp } from "@e2e-dev/web";
import { owner, type ResetApplicationOptions } from "./project.ts";

export const testOwner = { ...owner };

interface ParsedSetCookie {
  cookie: Cookie;
  expired: boolean;
}

function parseSetCookie(
  header: string,
  requestUrl: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): ParsedSetCookie | null {
  const [pair, ...attributes] = header.split(";").map((part) => part.trim());
  const separator = (pair ?? "").indexOf("=");
  if (separator <= 0) {
    return null;
  }
  const name = pair!.slice(0, separator).trim();
  const value = pair!.slice(separator + 1);
  if (!name) {
    return null;
  }

  let domain: string | undefined;
  let cookiePath: string | undefined;
  let expires: number | undefined;
  let maxAge: number | undefined;
  let httpOnly: boolean | undefined;
  let secure: boolean | undefined;
  let sameSite: "Strict" | "Lax" | "None" | undefined;

  for (const attribute of attributes) {
    const eq = attribute.indexOf("=");
    const key = (eq >= 0 ? attribute.slice(0, eq) : attribute)
      .trim()
      .toLowerCase();
    const rawValue = eq >= 0 ? attribute.slice(eq + 1).trim() : undefined;
    if (key === "httponly") {
      httpOnly = true;
    } else if (key === "secure") {
      secure = true;
    } else if (key === "domain" && rawValue) {
      domain = rawValue;
    } else if (key === "path" && rawValue) {
      cookiePath = rawValue;
    } else if (key === "max-age" && rawValue !== undefined) {
      const parsed = Number(rawValue);
      if (Number.isFinite(parsed)) {
        maxAge = Math.trunc(parsed);
      }
    } else if (key === "expires" && rawValue) {
      const millis = Date.parse(rawValue);
      if (Number.isFinite(millis)) {
        expires = Math.floor(millis / 1000);
      }
    } else if (key === "samesite" && rawValue) {
      const normalized = rawValue.toLowerCase();
      if (normalized === "strict") {
        sameSite = "Strict";
      } else if (normalized === "lax") {
        sameSite = "Lax";
      } else if (normalized === "none") {
        sameSite = "None";
      }
    }
  }

  // RFC 6265 gives Max-Age precedence over Expires.
  const effectiveExpires = maxAge !== undefined ? nowSeconds + maxAge : expires;
  const expired =
    (maxAge !== undefined && maxAge <= 0) ||
    (effectiveExpires !== undefined && effectiveExpires <= nowSeconds);

  const parsedUrl = new URL(requestUrl);
  const scope =
    domain !== undefined || cookiePath !== undefined
      ? {
          domain: domain ?? parsedUrl.hostname,
          path: cookiePath ?? "/",
        }
      : { url: requestUrl };

  const cookie: Cookie = {
    name,
    value,
    ...scope,
    ...(effectiveExpires !== undefined ? { expires: effectiveExpires } : {}),
    ...(httpOnly ? { httpOnly } : {}),
    ...(secure ? { secure } : {}),
    ...(sameSite ? { sameSite } : {}),
  };
  return { cookie, expired };
}

/** Reset the test backend to a fresh database copy and clear browser cookies. */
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

/** Authenticate the browser as the test owner without driving the sign-in form. */
export async function signInAsOwner(
  app: WebApp,
  browser: Browser,
): Promise<void> {
  const url = `${app.baseUrl}/api/session`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: app.baseUrl,
    },
    body: JSON.stringify({
      email: testOwner.email,
      password: testOwner.password,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Owner sign-in setup failed with status ${response.status}.`,
    );
  }
  const parsed = response.headers
    .getSetCookie()
    .map((header) => parseSetCookie(header, url))
    .filter((entry): entry is ParsedSetCookie => entry !== null);
  const active = parsed
    .filter((entry) => !entry.expired)
    .map((entry) => entry.cookie);
  for (const deleted of parsed.filter((entry) => entry.expired)) {
    await browser.clearCookies({ name: deleted.cookie.name });
  }
  if (active.length === 0) {
    throw new Error("Owner sign-in setup returned no active session cookie.");
  }
  await browser.setCookies(active);
}
