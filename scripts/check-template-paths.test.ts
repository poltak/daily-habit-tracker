import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { checkTemplatePaths } from "./check-template-paths.ts";

async function fixture(
  context: TestContext,
  declarations: Record<string, string[]>,
) {
  const root = await mkdtemp(path.join(os.tmpdir(), "template-paths-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet", root]);
  await mkdir(path.join(root, "scripts"));
  await writeFile(
    path.join(root, "scripts/template-paths.json"),
    JSON.stringify({
      templateOwned: ["scripts/template-paths.json"],
      ...declarations,
    }),
  );
  return root;
}

function stage(root: string) {
  execFileSync("git", ["add", "."], { cwd: root });
}

test("a file in no group is editable starter code", async (context) => {
  const root = await fixture(context, {});
  await writeFile(path.join(root, "starter.ts"), "export {};\n");
  await symlink("starter.ts", path.join(root, "linked.ts"));
  stage(root);
  assert.doesNotThrow(() => checkTemplatePaths(root));
});

test("rejects a file in two groups", async (context) => {
  const root = await fixture(context, { projectOwned: ["scripts/"] });
  stage(root);
  assert.throws(
    () => checkTemplatePaths(root),
    /at most one declaration[\s\S]*declared in templateOwned, projectOwned/,
  );
});

test("rejects unknown groups and unsafe paths", async (context) => {
  for (const declarations of [
    { anotherGroup: ["file.ts"] },
    { projectOwned: ["../outside"] },
  ]) {
    const root = await fixture(context, declarations);
    assert.throws(
      () => checkTemplatePaths(root),
      /Invalid template file declaration/,
    );
  }
});

test("does not classify consumer additions as template files", async (context) => {
  const root = await fixture(context, {});
  await writeFile(path.join(root, "template-version.json"), "{}");
  await writeFile(path.join(root, "product.ts"), "export {};\n");
  stage(root);
  assert.doesNotThrow(() => checkTemplatePaths(root));
});

test("glob entries match only the files that they name", async (context) => {
  const root = await fixture(context, {
    projectOwned: ["error*.ts", "project-control.ts"],
    example: ["error-history.ts"],
  });
  await writeFile(path.join(root, "errors-logic.ts"), "export {};\n");
  await writeFile(path.join(root, "error-history.ts"), "export {};\n");
  await writeFile(path.join(root, "project-control.ts"), "export {};\n");
  stage(root);
  assert.throws(
    () => checkTemplatePaths(root),
    /error-history.ts: declared in projectOwned, example/,
  );
  await writeFile(path.join(root, "other.ts"), "export {};\n");
  stage(root);
  assert.throws(
    () => checkTemplatePaths(root),
    (error: Error) =>
      !/errors-logic|other\.ts|project-control/.test(error.message),
  );
});
