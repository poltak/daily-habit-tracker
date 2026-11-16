import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("..", import.meta.url));
const vendor =
  "frontend/src/features/core/ui/vendor/audiocn/hooks/use-audio.ts";
const own = "frontend/src/features/core/ui/registry/audio.ts";

test("unused-code checks keep all exports of copied vendor source", async () => {
  const config = await readFile(path.join(repository, "knip.jsonc"), "utf8");
  assert.ok(config.includes('"src/features/core/ui/vendor/**/*.{ts,tsx}"'));
});

async function fixture(context: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), "vendor-tools-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  for (const file of [
    ".oxlintrc.json",
    ".eslintignore",
    ".prettierignore",
    ".gitattributes",
    "lint",
  ]) {
    await cp(path.join(repository, file), path.join(root, file), {
      recursive: true,
    });
  }
  await symlink(
    path.join(repository, "node_modules"),
    path.join(root, "node_modules"),
  );
  for (const file of [vendor, own]) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(
      path.join(root, file),
      'import * as React from "react"; export const audio=window.Audio;\n',
    );
  }
  return root;
}

test("the real lint and format configs skip vendor source, not registry parts", async (context) => {
  const root = await fixture(context);
  const lint = spawnSync(
    path.join(repository, "node_modules/.bin/oxlint"),
    ["-f", "json", "frontend"],
    { cwd: root, encoding: "utf8" },
  );
  const output = JSON.parse(lint.stdout) as {
    diagnostics: { filename: string }[];
  };
  assert.equal(lint.status, 1, lint.stderr);
  assert.ok(
    output.diagnostics.some((problem) => problem.filename === own),
    lint.stdout,
  );
  assert.ok(
    output.diagnostics.every((problem) => problem.filename !== vendor),
    lint.stdout,
  );
  const format = spawnSync(
    path.join(repository, "node_modules/.bin/prettier"),
    ["--check", vendor],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(format.status, 0, format.stderr);
  const ownFormat = spawnSync(
    path.join(repository, "node_modules/.bin/prettier"),
    ["--check", own],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(ownFormat.status, 1, ownFormat.stderr);
});

test("the real attributes exempt large vendor source from the size hook", async (context) => {
  const root = await fixture(context);
  for (const args of [
    ["init", "--quiet"],
    ["add", ".gitattributes", vendor],
  ]) {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  }
  await writeFile(path.join(root, vendor), "a".repeat(25_000));
  spawnSync("git", ["add", vendor], { cwd: root });
  const result = spawnSync(
    process.execPath,
    [path.join(repository, "scripts/check-staged-file-size.ts")],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  await writeFile(path.join(root, own), "a".repeat(25_000));
  const staged = spawnSync("git", ["add", own], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(staged.status, 0, staged.stderr);
  const refused = spawnSync(
    process.execPath,
    [path.join(repository, "scripts/check-staged-file-size.ts")],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(refused.status, 1, refused.stderr);
  assert.ok(refused.stderr.includes(own), refused.stderr);
});
