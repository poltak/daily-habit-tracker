import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForHealth(url: string): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) {
        return await response.text();
      }
    } catch {
      // Server still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server at ${url} did not become healthy.`);
}

async function startFixtureServer(
  t: TestContext,
  projectSource: string,
): Promise<{ url: string }> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "e2e-start-app-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "testing/e2e"), { recursive: true });
  mkdirSync(path.join(dir, "client/.e2e-build"), { recursive: true });
  cpSync(
    new URL("../testing/e2e/start-app.ts", import.meta.url),
    path.join(dir, "testing/e2e/start-app.ts"),
  );
  writeFileSync(path.join(dir, "testing/e2e/project.ts"), projectSource);
  writeFileSync(path.join(dir, "client/.e2e-build/index.html"), "<h1>ok</h1>");

  const port = await freePort();
  const child = spawn(
    process.execPath,
    [path.join(dir, "testing/e2e/start-app.ts"), String(port)],
    {
      cwd: dir,
      env: { ...process.env, E2E_APP_ROOT: dir },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
  });
  const url = `http://127.0.0.1:${port}`;
  await waitForHealth(url);
  return { url };
}

test("starts with a legacy project.ts that exports only createApplication and recovers after failed reset", async (t) => {
  const { url } = await startFixtureServer(
    t,
    `let count = 0;
export async function createApplication() {
  count += 1;
  if (count === 2) {
    throw new Error("Simulated transient reset failure");
  }
  const instance = count;
  return {
    async fetch(request) {
      if (new URL(request.url).pathname === "/health") {
        return new Response("instance-" + instance);
      }
      return new Response("not found", { status: 404 });
    },
    async close() {},
  };
}
`,
  );

  assert.equal(await (await fetch(`${url}/health`)).text(), "instance-1");
  const failed = await fetch(`${url}/__e2e/reset`, { method: "POST" });
  assert.equal(failed.status, 500);
  assert.equal(await (await fetch(`${url}/health`)).text(), "instance-1");

  const unsupported = await fetch(`${url}/__e2e/reset`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accountMode: "openSignUp" }),
  });
  assert.equal(unsupported.status, 500);
  assert.equal(await (await fetch(`${url}/health`)).text(), "instance-1");

  const recovered = await fetch(`${url}/__e2e/reset`, { method: "POST" });
  assert.equal(recovered.status, 204);
  assert.equal(await (await fetch(`${url}/health`)).text(), "instance-3");
});
