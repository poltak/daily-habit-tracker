import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("..", import.meta.url));

test("template UI entries keep their CSS and packages without the project's app entry", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ui-entry-points-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  for (const filename of [
    "package.json",
    "pnpm-workspace.yaml",
    "knip.jsonc",
    "tsconfig.base.json",
  ]) {
    await cp(path.join(repository, filename), path.join(root, filename));
  }
  await symlink(
    path.join(repository, "node_modules"),
    path.join(root, "node_modules"),
  );
  for (const workspace of ["frontend", "backend", "common"]) {
    await mkdir(path.join(root, workspace));
    for (const filename of ["package.json", "tsconfig.json", "src"]) {
      await cp(
        path.join(repository, workspace, filename),
        path.join(root, workspace, filename),
        { recursive: true },
      );
    }
    await symlink(
      path.join(repository, workspace, "node_modules"),
      path.join(root, workspace, "node_modules"),
    );
  }
  for (const filename of [
    "vite.config.ts",
    "playwright.config.ts",
    "playwright.screens.config.ts",
  ]) {
    await cp(
      path.join(repository, "frontend", filename),
      path.join(root, "frontend", filename),
    );
  }
  await writeFile(
    path.join(root, "frontend/src/main.tsx"),
    'import "./project.css";\n',
  );
  await writeFile(path.join(root, "frontend/src/project.css"), "");
  await mkdir(path.join(root, "frontend/src/project"));
  await writeFile(
    path.join(root, "frontend/src/project/unused-witness.ts"),
    "export const unusedWitness = true;\n",
  );
  const result = spawnSync(
    process.execPath,
    [
      path.join(repository, "node_modules/knip/bin/knip.js"),
      "--workspace",
      "frontend",
      "--include",
      "files,dependencies",
      "--reporter",
      "json",
      "--no-config-hints",
      "--no-exit-code",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout) as {
    issues: {
      file: string;
      files?: { name: string }[];
      dependencies?: { name: string }[];
    }[];
  };
  const unusedFiles = report.issues.flatMap((issue) =>
    issue.files?.length ? [issue.file] : [],
  );
  assert.ok(
    unusedFiles.some((filename) => filename.endsWith("unused-witness.ts")),
    result.stdout,
  );
  for (const filename of [
    "theme.css",
    "coss.css",
    "worldbrain.css",
    "project.css",
    "sortable-list.tsx",
  ]) {
    assert.ok(
      !unusedFiles.some(
        (file) =>
          file.endsWith(`/core/ui/${filename}`) ||
          file.endsWith(`/sortable-list/${filename}`),
      ),
      result.stdout,
    );
  }
  const unused = report.issues.flatMap(
    (issue) => issue.dependencies?.map(({ name }) => name) ?? [],
  );
  for (const dependency of [
    "@dnd-kit/core",
    "@dnd-kit/modifiers",
    "@dnd-kit/sortable",
    "@dnd-kit/utilities",
    "@fontsource-variable/geist-mono",
  ]) {
    assert.ok(!unused.includes(dependency), result.stdout);
  }
});
