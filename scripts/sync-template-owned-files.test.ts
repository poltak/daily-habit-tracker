import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  json,
  git,
  write,
  commit,
  templateCommit,
  sync,
  readVersion,
  readProjectFile,
  short,
  createProject,
  TEMPLATE_PATHS,
  scriptsDirectory,
} from "./sync-template-fixtures.ts";

const GUIDE = "docs/agents/guide.md";
const OWNED = [GUIDE, "docs/agents/tests/", "backend/src/features/notes/"];

test("keeps project registries, vendor source and licenses through a template sync", async (context) => {
  const { template, project } = await createProject(context);
  const paths = JSON.parse(
    await readFile(path.join(scriptsDirectory, "template-paths.json"), "utf8"),
  );
  const vendor = "frontend/src/features/core/ui/vendor/audiocn/";
  const source = `${vendor}use-audio.ts`;
  const license = `${vendor}LICENSE`;
  const ownSource = "frontend/src/features/core/ui/project-registry/audio.tsx";
  const ownRegistry = "registry.project.json";
  const ownList = "scripts/vendor-components.project.json";
  await templateCommit({
    template,
    message: "Add vendor ownership rules",
    files: { "scripts/template-paths.json": json(paths) },
  });
  sync(project, "plan");
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(sync(project, "finish").status, 0);
  await write(project, {
    [source]: "upstream audio hook\n",
    [license]: "upstream license\n",
    [ownSource]: "project audio control\n",
    [ownRegistry]: '{"items":[{"name":"project-audio"}]}\n',
    [ownList]: '["@audiocn/use-audio"]\n',
  });
  commit(project, "Copy licensed audio hooks");
  const tip = await templateCommit({
    template,
    message: "Change the application and add vendor examples",
    files: {
      "src/app.txt": "one\ntwo\nthree\nfour\nfive\n",
      [source]: "a different upstream version\n",
      [license]: "a different upstream license\n",
      [ownSource]: "a different project control\n",
      [ownRegistry]: '{"items":[]}\n',
      [ownList]: "[]\n",
    },
  });
  sync(project, "plan", "--target", git(template, "rev-parse", "HEAD"));
  const applied = sync(project, "apply");
  assert.equal(applied.status, 0, applied.output);
  const finished = sync(project, "finish");
  assert.equal(finished.status, 0, finished.output);
  assert.equal((await readVersion(project)).commit, tip);
  assert.equal(await readProjectFile(project, source), "upstream audio hook\n");
  assert.equal(await readProjectFile(project, license), "upstream license\n");
  assert.equal(
    await readProjectFile(project, ownSource),
    "project audio control\n",
  );
  assert.equal(
    await readProjectFile(project, ownRegistry),
    '{"items":[{"name":"project-audio"}]}\n',
  );
  assert.equal(
    await readProjectFile(project, ownList),
    '["@audiocn/use-audio"]\n',
  );
});

test("keeps project coss files and their list while protecting template coss files", async (context) => {
  const { template, project } = await createProject(context);
  const paths = JSON.parse(
    await readFile(path.join(scriptsDirectory, "template-paths.json"), "utf8"),
  );
  const button = "frontend/src/features/core/ui/coss/button.tsx";
  const avatar = "frontend/src/features/core/ui/coss/project-control.tsx";
  const projectList = "scripts/coss-components.project.json";
  await templateCommit({
    template,
    message: "Add component ownership rules",
    files: {
      "scripts/template-paths.json": json(paths),
      [button]: "generated button\n",
      [projectList]: "[]\n",
    },
  });
  sync(project, "plan");
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(sync(project, "finish").status, 0);
  await write(project, {
    [avatar]: "generated avatar\n",
    [projectList]: '["avatar"]\n',
    [button]: "hand edit\n",
  });
  commit(project, "Add a project component and edit a template component");
  const tip = await templateCommit({
    template,
    message: "Change the template project list",
    files: { [projectList]: '["kbd"]\n' },
  });
  sync(project, "plan", "--target", tip);
  assert.equal(sync(project, "apply").status, 0);
  const rejected = sync(project, "finish");
  assert.equal(rejected.status, 1, rejected.output);
  assert.ok(
    rejected.output.includes(`${button} (the file differs)`),
    rejected.output,
  );
  assert.ok(
    !rejected.output.includes(`${avatar} (the template does not have it)`),
    rejected.output,
  );
  git(project, "checkout", tip, "--", button);
  commit(project, "Restore the template component");
  const result = sync(project, "finish");
  assert.equal(result.status, 0, result.output);
  assert.equal(await readProjectFile(project, avatar), "generated avatar\n");
  assert.equal(await readProjectFile(project, projectList), '["avatar"]\n');
});

async function createSyncedProject(context: TestContext) {
  const created = await createProject(context);
  const { template, project } = created;
  const first = await templateCommit({
    template,
    message: "Add the owned files",
    files: {
      "scripts/template-paths.json": json({
        ...TEMPLATE_PATHS,
        templateOwned: OWNED,
      }),
      [GUIDE]: "one\ntwo\nthree\nfour\n",
      "docs/agents/tests/a.md": "test a\n",
    },
  });
  sync(project, "plan", "--target", git(template, "rev-parse", "HEAD"));
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(sync(project, "finish").status, 0);
  assert.equal((await readVersion(project)).commit, first);
  return created;
}

test("stops finish at an owned file that differs from the template, and goes on after the fix", async (context) => {
  const { template, project } = await createSyncedProject(context);
  const before = (await readVersion(project)).commit;
  await write(project, { [GUIDE]: "one of the project\ntwo\nthree\nfour\n" });
  commit(project, "Change the guide");
  const tip = await templateCommit({
    template,
    message: "Change the last line",
    files: { [GUIDE]: "one\ntwo\nthree\nfour of the template\n" },
  });
  sync(project, "plan", "--target", tip);
  assert.equal(sync(project, "apply").status, 0);
  const head = git(project, "rev-parse", "HEAD");

  const result = sync(project, "finish");

  assert.equal(result.status, 1);
  assert.match(result.output, new RegExp(`at ${short(tip)}`));
  assert.match(result.output, /docs\/agents\/guide\.md \(the file differs\)/);
  assert.match(result.output, new RegExp(`git diff ${short(tip)} -- <path>`));
  assert.match(result.output, /template:sync own <path>/);
  assert.equal((await readVersion(project)).commit, before);
  assert.equal(git(project, "rev-parse", "HEAD"), head);

  git(project, "checkout", short(tip), "--", GUIDE);
  commit(project, "Take the guide from the template");
  assert.equal(sync(project, "finish").status, 0);
  assert.equal((await readVersion(project)).commit, tip);
});

test("finishes when each owned file is the same as the template", async (context) => {
  const { template, project } = await createSyncedProject(context);
  const tip = await templateCommit({
    template,
    message: "Change the guide and add a test",
    files: {
      [GUIDE]: "one\ntwo\nthree\nfour\nfive\n",
      "docs/agents/tests/b.md": "test b\n",
    },
  });
  sync(project, "plan", "--target", tip);
  assert.equal(sync(project, "apply").status, 0);

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal((await readVersion(project)).commit, tip);
});

test("reports a file that only one side has in an owned directory", async (context) => {
  const { template, project } = await createSyncedProject(context);
  await write(project, { "docs/agents/tests/extra.md": "the project\n" });
  commit(project, "Add a test");
  await templateCommit({
    template,
    message: "Change the guide",
    files: { [GUIDE]: "one\ntwo\nthree\nfour\nfive\n" },
  });
  sync(project, "plan", "--target", git(template, "rev-parse", "HEAD"));
  assert.equal(sync(project, "apply").status, 0);
  await rm(path.join(project, "docs/agents/tests/a.md"));
  commit(project, "Delete a test");

  const result = sync(project, "finish");

  assert.equal(result.status, 1);
  assert.match(
    result.output,
    /docs\/agents\/tests\/a\.md \(the project does not have it\)/,
  );
  assert.match(
    result.output,
    /docs\/agents\/tests\/extra\.md \(the template does not have it\)/,
  );
  assert.doesNotMatch(result.output, /guide\.md/);
});

test("does not report a path in ownPaths", async (context) => {
  const { template, project } = await createSyncedProject(context);
  await write(project, {
    [GUIDE]: "the guide of the project\n",
    "template-version.json": json({
      ...(await readVersion(project)),
      ownPaths: [
        { path: GUIDE, reason: "a guide of its own" },
        { path: "docs/agents/tests/", reason: "tests of its own" },
      ],
    }),
    "docs/agents/tests/mine.md": "the project\n",
  });
  commit(project, "Take the owned paths over");
  const tip = await templateCommit({
    template,
    message: "Change the application",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  sync(project, "plan", "--target", tip);
  assert.equal(sync(project, "apply").status, 0);

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal((await readVersion(project)).commit, tip);
});

test("does not report an owned example file after the project removed the example", async (context) => {
  const { template, project } = await createSyncedProject(context);
  await rm(path.join(project, "backend"), { recursive: true });
  commit(project, "Remove the example");
  const tip = await templateCommit({
    template,
    message: "Add a file to the example, and change the guide",
    files: {
      "backend/src/features/notes/owned.txt": "the example\n",
      [GUIDE]: "one\ntwo\nthree\nfour\nfive\n",
    },
  });
  sync(project, "plan", "--target", tip);
  assert.equal(sync(project, "apply").status, 0);

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal((await readVersion(project)).commit, tip);
  await assert.rejects(
    readProjectFile(project, "backend/src/features/notes/owned.txt"),
  );
});
