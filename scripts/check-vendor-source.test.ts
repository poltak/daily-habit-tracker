import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("check-vendor-source.ts", import.meta.url),
);
const vendor = "frontend/src/features/core/ui/vendor";

async function check(context: TestContext, files: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), "vendor-source-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, vendor, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return spawnSync(process.execPath, [script, "--root", root], {
    encoding: "utf8",
  });
}

test("accepts a missing or empty vendor folder", async (context) => {
  for (const files of [{}, { ".gitkeep": "" }]) {
    const result = await check(context, files);
    assert.equal(result.status, 0, result.stderr);
  }
});

test("accepts licensed registries with nested source", async (context) => {
  const result = await check(context, {
    "audiocn/LICENSE": "MIT License\nCopyright Example\n",
    "audiocn/hooks/use-audio.ts": "export const audio = true;\n",
    "other/LICENSE": "Apache License\n",
    "other/control.tsx": "export const control = true;\n",
  });
  assert.equal(result.status, 0, result.stderr);
});

test("rejects each registry without its own nonempty LICENSE file", async (context) => {
  const result = await check(context, {
    "licensed/LICENSE": "MIT License\n",
    "missing/use-audio.ts": "export const audio = true;\n",
    "empty/LICENSE": " \n",
    "nested/hooks/LICENSE": "MIT License\n",
    "directory/LICENSE/notice.txt": "MIT License\n",
  });
  assert.equal(result.status, 1);
  for (const registry of ["missing", "empty", "nested", "directory"]) {
    assert.ok(
      result.stderr.includes(`${vendor}/${registry}/LICENSE`),
      result.stderr,
    );
  }
});

test("rejects source outside a registry subfolder", async (context) => {
  const result = await check(context, { "use-audio.ts": "export {};\n" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Put copied source in vendor\/<registry>\//);
});
