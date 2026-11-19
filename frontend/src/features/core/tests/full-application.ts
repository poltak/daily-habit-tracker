import { createTestBackend, type TestAppOptions } from "backend/testing";
import { inject, onTestFinished } from "vitest";
import { GlobalLogic } from "../ui/global-logic.js";
import type { OwnedLogic } from "../logic/use-logic.js";
import { createApp } from "./index.js";

interface FullApplicationParams {
  /** Sign the owner in before the test starts. Defaults to true. */
  authenticated?: boolean;
  /**
   * Who can have an account. Defaults to `singleOwner`. In `openSignUp` mode,
   * a visitor can sign up, and the owner is one user among others.
   */
  accountMode?: "singleOwner" | "openSignUp";
  /**
   * Inputs of the project's test backend, which `createApp` in
   * `backend/src/features/core/tests/index.ts` takes.
   */
  backendOptions?: TestAppOptions;
}

/**
 * One isolated backend, database, and frontend app for the current test. No
 * server process or socket: frontend requests call the real Hono app. The
 * backend closes by itself when the test finishes.
 */
export async function createFullApplication({
  authenticated = true,
  accountMode = "singleOwner",
  backendOptions = {},
}: FullApplicationParams = {}) {
  // `global-setup.ts` built the template once for the whole test run. The
  // owner signed in there, so a test that starts signed in has that session.
  const backend = await createTestBackend({
    template: inject("databaseTemplate"),
    signedIn: authenticated,
    accountMode,
    backendOptions,
  });
  onTestFinished(() => backend.close());
  const transport = backend.createBrowserTransport();
  const frontend = createApp({ fetch: transport.fetch });
  // In a browser, the global Logic provider owns this Logic for the life of
  // the app.
  const global = new GlobalLogic(frontend);
  onTestFinished(() => global.cleanup());
  return {
    frontend,
    /**
     * The app's global Logic and its plugins. A Logic under test takes the
     * `reader` of a plugin in `deps`, such as `global.plugins.auth.reader`.
     * It is not initialized. A test that needs a plugin to act, for example to
     * sign out, initializes the Logic first.
     */
    global,
    backend: backend.app,
    /**
     * The backend's HTTP app. A test of the app itself can read its routes, or
     * add a route before the first request.
     */
    httpApp: backend.httpApp,
    /** A second backend on the same database, as after a restart of the server. */
    restartBackend: backend.restart,
    transport,
    /** The owner account as the database holds it at the start of the test. */
    owner: backend.owner,
  };
}

export type FullApplication = Awaited<ReturnType<typeof createFullApplication>>;

export type TestDatabase = FullApplication["backend"]["db"];

export interface LogicTestParams extends FullApplicationParams {
  /** Leave the Logic uninitialized, for tests of initialization itself. */
  skipInitialization?: boolean;
}

/**
 * A full application plus the UI Logic under test, initialized unless the test
 * opts out. The Logic is cleaned up before the backend closes, so a test body
 * needs no teardown.
 *
 * `createLogic` can be async, to first seed what the Logic's `deps` name, such
 * as the record that a page opens.
 */
export async function setupLogicTest<Instance extends OwnedLogic<object>>(
  { skipInitialization = false, ...applicationParams }: LogicTestParams,
  createLogic: (app: FullApplication) => Instance | Promise<Instance>,
) {
  const app = await createFullApplication(applicationParams);
  const logic = await createLogic(app);
  onTestFinished(() => logic.cleanup());
  if (!skipInitialization) {
    await logic.initialize();
  }
  return { ...app, logic };
}
