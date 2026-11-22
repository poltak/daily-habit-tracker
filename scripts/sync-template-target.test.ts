import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  commit,
  createProject,
  git,
  readProjectFile,
  readVersion,
  sync,
  templateCommit,
  write,
} from "./sync-template-fixtures.ts";

const targetRecord = async (project: string) =>
  JSON.parse(await readProjectFile(project, ".git/template-sync-target.json"));

test("pins an approved SHA through plan, apply, local verification, and finish", async (context) => {
  const { template, project } = await createProject(context);
  const approved = await templateCommit({
    template,
    message: "Approved change",
    files: { "src/approved.txt": "approved\n", "check.mjs": "" },
  });
  assert.equal(sync(project, "plan", "--target", approved).status, 0);
  const later = await templateCommit({
    template,
    message: "Not approved for this sync",
    files: { "src/later.txt": "later\n" },
  });
  assert.equal(sync(project, "plan").status, 0);
  assert.equal((await targetRecord(project)).commit, approved);
  git(project, "fetch", "--quiet", "template", "+main:refs/template-sync/main");
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(
    await readProjectFile(project, "src/approved.txt"),
    "approved\n",
  );
  await assert.rejects(readProjectFile(project, "src/later.txt"));
  assert.equal(sync(project, "verify", "check").status, 0);
  assert.equal((await targetRecord(project)).commit, approved);
  const result = sync(project, "finish");
  assert.equal(result.status, 0, result.output);
  assert.equal((await readVersion(project)).commit, approved);
  assert.notEqual((await readVersion(project)).commit, later);
  assert.match(
    result.output,
    /finalized locally.*Remote E2E verification pending/s,
  );
  const nextPlan = sync(project, "plan");
  assert.equal(nextPlan.status, 0);
  assert.ok(nextPlan.output.includes(`plan --target ${later}`));
  assert.equal((await targetRecord(project)).commit, approved);
  assert.equal(sync(project, "plan", "--target", later).status, 0);
});

test("rejects targets outside template main and a repin during an unfinished sync", async (context) => {
  const { template, project, start } = await createProject(context);
  git(template, "switch", "--quiet", "-c", "feature/unmerged");
  const unmerged = await templateCommit({
    template,
    message: "Unmerged change",
    files: { "src/unmerged.txt": "unmerged\n" },
  });
  git(template, "switch", "--quiet", "main");
  const rejected = sync(project, "plan", "--target", unmerged);
  assert.equal(rejected.status, 1);
  assert.match(rejected.output, /not in the "main" branch/);
  assert.equal((await readVersion(project)).commit, start);
  assert.equal(sync(project, "plan", "--target", "main").status, 1);

  const approved = await templateCommit({
    template,
    message: "Approved change",
    files: { "src/approved.txt": "approved\n" },
  });
  assert.equal(sync(project, "plan", "--target", approved).status, 0);
  const later = await templateCommit({
    template,
    message: "Later change",
    files: { "src/later.txt": "later\n" },
  });
  const repin = sync(project, "plan", "--target", later);
  assert.equal(repin.status, 1);
  assert.match(repin.output, /clean checkpoint/);
  assert.equal((await targetRecord(project)).commit, approved);
});

test("finalizes lockfile and version commits before any remote verification", async (context) => {
  const { template, project } = await createProject(context);
  const approved = await templateCommit({
    template,
    message: "Approved change",
    files: { "src/approved.txt": "approved\n" },
  });
  assert.equal(sync(project, "plan", "--target", approved).status, 0);
  assert.equal(sync(project, "apply").status, 0);
  assert.match(sync(project, "verify", "evidence").output, /Run finish/);
  await write(project, { "pnpm-lock.yaml": "lockfileVersion: 1\nnew: true\n" });
  const result = sync(project, "finish");
  assert.equal(result.status, 0, result.output);
  const finalizedHead = git(project, "rev-parse", "HEAD");
  assert.equal((await targetRecord(project)).finalizedHead, finalizedHead);
  assert.equal((await readVersion(project)).commit, approved);
  assert.match(
    git(project, "log", "-2", "--format=%s"),
    /Record template version.*Bring the lockfile/s,
  );
  const remote = sync(project, "verify", "evidence");
  assert.equal(remote.status, 1);
  assert.doesNotMatch(remote.output, /Run finish/);
  assert.equal(git(project, "rev-parse", "HEAD"), finalizedHead);
  await write(project, { "src/after.txt": "another source commit\n" });
  commit(project, "Change after finalization");
  assert.match(sync(project, "verify", "browser").output, /Run finish/);
});

test("finish refuses a pinned commit removed from template main", async (context) => {
  const { template, project, start } = await createProject(context);
  const approved = await templateCommit({
    template,
    message: "Initially approved change",
    files: { "src/approved.txt": "approved\n" },
  });
  assert.equal(sync(project, "plan", "--target", approved).status, 0);
  assert.equal(sync(project, "apply").status, 0);
  git(template, "update-ref", "refs/heads/main", start);
  const result = sync(project, "finish");
  assert.equal(result.status, 1);
  assert.match(result.output, /not in the "main" branch/);
  assert.equal((await readVersion(project)).commit, start);
});

test("sync workflow finishes locally without requiring proof of a future commit", async () => {
  const workflow = await readProjectFile(
    path.resolve(import.meta.dirname, ".."),
    "workflows/workflow-sync-template.yaml",
  );
  const commands = [...workflow.matchAll(/^\s+run: (.+)$/gm)].map(
    (match) => match[1],
  );
  assert.deepEqual(commands, [
    "pnpm run template:sync plan",
    "pnpm run template:sync apply",
    "pnpm run template:sync verify install",
    "pnpm run template:sync verify check",
    "pnpm run template:sync verify live-start",
    "pnpm run template:sync finish",
  ]);
  assert.match(workflow, /Remote verification remains pending/);
  assert.match(
    workflow,
    /- name: finish\n[\s\S]*?dependsOn:\n\s+- job: verify/,
  );
});
