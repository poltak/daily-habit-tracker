import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { APP_NAME } from "@app/common/features/core/utils/app-name";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

const TEST_CASE_PATTERN = /\b(?:it|test)\s*\(/g;
const APP_SETUP_PATTERN =
  /\b(?:setupLogicTest|createFullApplication|createTestBackend|startTestBackendServer)\b/;

function testWeight(moduleId: string): number {
  const source = readFileSync(moduleId, "utf8");
  const tests = Math.max(1, source.match(TEST_CASE_PATTERN)?.length ?? 0);
  // Application tests boot the in-memory database and app per test, so they
  // cost roughly an order of magnitude more than pure unit tests.
  return APP_SETUP_PATTERN.test(source) ? tests * 10 + 15 : tests + 1;
}

/**
 * Splits test files across shards by estimated runtime weight (test count and
 * application setup) rather than path hash or raw file size, and orders the
 * heaviest files first inside each shard so parallel workers stay busy.
 */
class WeightedBalancedSequencer extends BaseSequencer {
  private rank(files: TestSpecification[]) {
    return (
      files
        .map((file) => ({ file, weight: testWeight(file.moduleId) }))
        // The path breaks a tie, so that each shard job makes the same split.
        .toSorted(
          (a, b) =>
            b.weight - a.weight || (a.file.moduleId < b.file.moduleId ? -1 : 1),
        )
    );
  }

  override async sort(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    return this.rank(files).map(({ file }) => file);
  }

  override async shard(
    files: TestSpecification[],
  ): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const shards = Array.from({ length: count }, () => ({
      weight: 0,
      files: [] as TestSpecification[],
    }));
    for (const { file, weight } of this.rank(files)) {
      const smallest = shards.reduce((least, shard) =>
        shard.weight < least.weight ? shard : least,
      );
      smallest.weight += weight;
      smallest.files.push(file);
    }
    return shards[index - 1]!.files;
  }
}

/** The paths that the Worker answers, which `wrangler.jsonc` sends to it first. */
const WORKER_PATHS = ["/api", "/health", "/oauth", "/.well-known"];

/** How long an API request waits for a Worker that is starting or restarting. */
const BACKEND_WAIT_MS = 10_000;

/** Resolve when the backend answers its health route, or when the wait is over. */
async function waitForBackend(origin: string): Promise<void> {
  const deadline = Date.now() + BACKEND_WAIT_MS;
  while (Date.now() < deadline) {
    try {
      await fetch(`${origin}/health`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/**
 * `wrangler dev` restarts the Worker after each change to its code. A page
 * that reloads at the same moment would get a proxy error. This holds each API
 * request until the Worker answers again.
 */
function holdApiRequestsUntilBackendAnswers(origin: string): Plugin {
  return {
    name: "hold-api-requests-until-backend-answers",
    configureServer(server) {
      server.middlewares.use("/api", (_request, _response, next) => {
        void waitForBackend(origin).then(() => next());
      });
    },
  };
}

/** Write the product name into the page, so `index.html` does not repeat it. */
function writeAppName(): Plugin {
  return {
    name: "write-app-name",
    transformIndexHtml: (html) => html.replaceAll("%APP_NAME%", APP_NAME),
  };
}

export default defineConfig(({ mode }) => {
  // The `dev` script of the repository root sets DEV_WORKER_PORT, and starts
  // `wrangler dev` on it.
  const env = loadEnv(mode, fileURLToPath(new URL("..", import.meta.url)), [
    "DEV_WORKER_PORT",
  ]);
  const backendOrigin = `http://127.0.0.1:${env.DEV_WORKER_PORT || "8787"}`;

  return {
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    plugins: [
      react(),
      babel({
        // By default the compiler skips a component that it cannot compile and
        // gives no message. With "all_errors", that component fails the build.
        presets: [reactCompilerPreset({ panicThreshold: "all_errors" })],
      }),
      writeAppName(),
      holdApiRequestsUntilBackendAnswers(backendOrigin),
    ],
    server: {
      // Without `changeOrigin`, the Worker sees the host of the browser
      // (`localhost`). A passkey needs it as the relying party.
      proxy: Object.fromEntries(
        WORKER_PATHS.map((path) => [path, { target: backendOrigin }]),
      ),
    },
    test: {
      // Logic tests need no browser. The rendered tests of `useLogic` opt into jsdom.
      environment: "node",
      projects: [
        {
          extends: true,
          test: {
            name: "unit",
            include: ["src/**/*.unit.test.ts", "src/**/*.unit.test.tsx"],
          },
        },
        {
          extends: true,
          test: {
            name: "application",
            include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
            exclude: ["**/*.unit.test.ts", "**/*.unit.test.tsx"],
            globalSetup: ["src/features/core/tests/global-setup.ts"],
          },
        },
      ],
      // The first test of each file also starts the in-memory database engine,
      // which takes several seconds on a slow CI machine.
      testTimeout: 20_000,
      // CI runs the tests in shards. See `.github/workflows/ci.yml`.
      sequence: { sequencer: WeightedBalancedSequencer },
      // Optional diagnostic reports. See docs/agents/testing.md (Coverage).
      coverage: {
        provider: "v8",
        reporter: ["text"],
        // The same tests measure the backend. Source maps point its build output
        // back to its source files.
        allowExternal: true,
        include: [
          "src/features/**/*.ts",
          "**/server/dist/features/**",
          "**/server/src/features/**",
        ],
        exclude: [
          "**/*.test.*",
          // Playwright runs these, so Vitest measures none of their code.
          "**/screens/**",
          "**/black-box-tests/**",
          "**/api-tests/**",
          "**/*-test-helpers.ts",
          "**/*-test-setup.ts",
          "**/features/core/tests/**",
          "**/features/core/live/**",
        ],
      },
    },
  };
});
