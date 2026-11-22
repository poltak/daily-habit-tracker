import path from "node:path";
import { pathToFileURL } from "node:url";
import type { CommandConfig, TargetApp } from "e2e";
import { TEST_OWNER_CREDENTIALS } from "../../frontend/src/features/core/tests/test-owner.ts";

export const owner = TEST_OWNER_CREDENTIALS;
export const verifyDeployedRevision:
  ((revision: string) => Promise<void>) | undefined = undefined;

export const buildCommands: readonly CommandConfig[] = [
  { executable: "pnpm", args: ["--filter", "backend...", "run", "build"] },
  {
    executable: "pnpm",
    args: [
      "--filter",
      "frontend",
      "exec",
      "vite",
      "build",
      "--outDir",
      ".e2e-build",
    ],
  },
];

export const webApp: TargetApp = {
  url: "http://127.0.0.1:0",
  command: {
    executable: "pnpm",
    args: ["exec", "node", "testing/e2e/start-app.ts", "{port}"],
    inheritEnv: ["E2E_APP_ROOT"],
    startupTimeout: 60_000,
    log: "testing/e2e/.artifacts/app.log",
  },
};

export async function createApplication(origin: string) {
  const appRoot = process.env.E2E_APP_ROOT ?? process.cwd();
  const api = pathToFileURL(
    path.join(appRoot, "backend/dist/features/core/tests/api.js"),
  );
  const { createDatabaseTemplate, createTestBackend } = (await import(
    api.href
  )) as typeof import("../../backend/dist/features/core/tests/api.js");
  const template = await createDatabaseTemplate(owner);
  return createTestBackend({
    template,
    baseUrl: origin,
    trustedOrigins: [origin],
  });
}
