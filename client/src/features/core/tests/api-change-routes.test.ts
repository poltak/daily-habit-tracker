import { readFileSync, existsSync } from "node:fs";
import { returnsChanges } from "server/testing";
import { describe, expect, it } from "vitest";
import { createFullApplication } from "./full-application.js";

interface ListedRoute {
  route: string;
  reason: string;
}

interface ListedRoutes {
  /** The template's list in `lint/`. It names routes of the template, such as a password sign-in, that a project can lack. */
  template: ListedRoute[];
  /** The project's list in `lint.project.json`. Each of its routes must exist. */
  project: ListedRoute[];
}

function readListedRoutes(path: string): ListedRoute[] {
  const file = new URL(`../../../../../${path}`, import.meta.url);
  if (!existsSync(file)) {
    return [];
  }
  const lists = JSON.parse(readFileSync(file, "utf8")) as {
    noCacheRoutes?: ListedRoute[];
  };
  return lists.noCacheRoutes ?? [];
}

function readNoCacheRoutes(): ListedRoutes {
  return {
    template: readListedRoutes("lint/api-route-lists.json"),
    project: readListedRoutes("lint.project.json"),
  };
}

const ORIGIN = "http://app.test";
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

describe("API change routes", () => {
  it("should give each write route a change envelope or a listed reason", async () => {
    const { httpApp } = await createFullApplication({ authenticated: false });
    const writes = new Map<string, boolean>();
    for (const { method, path, handler } of httpApp.routes) {
      if (!WRITE_METHODS.has(method)) {
        continue;
      }
      const route = `${method} ${path}`;
      writes.set(
        route,
        writes.get(route) === true || handler === returnsChanges,
      );
    }
    const lists = readNoCacheRoutes();
    const listed = [...lists.template, ...lists.project];
    const listedRoutes = new Set(listed.map(({ route }) => route));

    const unlisted = [...writes]
      .filter(([route, isEnvelope]) => !isEnvelope && !listedRoutes.has(route))
      .map(([route]) => route);
    const listedEnvelopes = [...writes]
      .filter(([route, isEnvelope]) => isEnvelope && listedRoutes.has(route))
      .map(([route]) => route);
    const missing = lists.project
      .map(({ route }) => route)
      .filter((route) => !writes.has(route));
    const withoutReason = listed
      .filter(({ reason }) => reason.trim().length === 0)
      .map(({ route }) => route);

    // A write route that changes cached data uses `returnsChanges` and
    // `respondWithChanges`. One that changes none goes in `noCacheRoutes`,
    // with the reason, so that the client cache never misses a change.
    expect({ unlisted, listedEnvelopes, missing, withoutReason }).toEqual({
      unlisted: [],
      listedEnvelopes: [],
      missing: [],
      withoutReason: [],
    });
  });

  it("should answer 500 when an envelope route gives a success with no changes", async () => {
    const { httpApp, transport, backend } = await createFullApplication();
    httpApp.post("/api/probe/with-changes", returnsChanges, (context) =>
      context.json({ result: null, changes: {} }),
    );
    httpApp.post("/api/probe/without-changes", returnsChanges, (context) =>
      context.json({ result: null }),
    );

    const withChanges = await transport.fetch(
      `${ORIGIN}/api/probe/with-changes`,
      { method: "POST", headers: { Origin: ORIGIN } },
    );
    const withoutChanges = await transport.fetch(
      `${ORIGIN}/api/probe/without-changes`,
      { method: "POST", headers: { Origin: ORIGIN } },
    );

    expect(withChanges.status).toEqual(200);
    expect(withoutChanges.status).toEqual(500);
    expect(
      backend.services.logger.entries.some(({ fields }) =>
        String(fields?.["error"] ?? "").includes(
          "POST /api/probe/without-changes returned no changes",
        ),
      ),
    ).toEqual(true);
  });
});
