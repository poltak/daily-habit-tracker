import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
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
} from "./sync-template-fixtures.ts";

test("commits the lockfile and the new template version, one time", async (context) => {
  const { template, project } = await createProject(context);
  await templateCommit({
    template,
    message: "Change the application",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  const tip = await templateCommit({
    template,
    message: "Change the update schedule",
    files: { "renovate.json": json({ schedule: ["friday"] }) },
  });
  sync(project, "plan");
  sync(project, "apply");
  await write(project, { "pnpm-lock.yaml": "lockfileVersion: 1\nnew: true\n" });

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal((await readVersion(project)).commit, tip);
  assert.equal(
    git(project, "log", "-2", "--format=%s"),
    `Record template version ${short(tip)}\nBring the lockfile up to date with the template`,
  );
  assert.equal(
    git(project, "log", "-1", "--format=%b"),
    "- The project has the template up to: Change the update schedule\n- New template commits in the project: 1\n- Left out, because they change only files that the project is without: 1",
  );
  assert.equal(
    git(project, "show", "--name-only", "--format=", "HEAD~1"),
    "pnpm-lock.yaml",
  );
  assert.equal(git(project, "status", "--porcelain"), "");

  const head = git(project, "rev-parse", "HEAD");
  assert.match(
    sync(project, "plan").output,
    /up to date with the template at its pinned target/,
  );
  assert.equal(sync(project, "apply").status, 0);
  assert.equal(sync(project, "finish").status, 0);
  assert.equal(git(project, "rev-parse", "HEAD"), head);
});

test("keeps each field of the version file, and ends the list of unchanged commits", async (context) => {
  const { template, project, start } = await createProject(context);
  await write(project, {
    "template-version.json": json({
      template,
      commit: start,
      skipped: [],
      note: "a field of the project",
    }),
    "src/app.txt": "one\ntwo of the project\nthree\n",
  });
  commit(project, "Add a field, and change the second line");
  const tip = await templateCommit({
    template,
    message: "Change the second line",
    files: { "src/app.txt": "one\ntwo of the template\nthree\n" },
  });
  sync(project, "plan");
  assert.equal(sync(project, "apply").status, 1);
  await write(project, { "src/app.txt": "one\ntwo of the project\nthree\n" });
  git(project, "add", "src/app.txt");
  assert.equal(sync(project, "apply").status, 0);
  assert.deepEqual((await readVersion(project)).unchanged, [tip]);

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.deepEqual(await readVersion(project), {
    template,
    commit: tip,
    skipped: [],
    note: "a field of the project",
  });
});

test("does not apply or record an unapproved branch after the fetched ref drifts", async (context) => {
  const { template, project, start } = await createProject(context);
  git(template, "switch", "--quiet", "-c", "feature");
  const branchTip = await templateCommit({
    template,
    message: "Change the application on a branch",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  git(template, "switch", "--quiet", "main");
  sync(project, "plan");
  // Something other than the sync points the sync's ref at the branch.
  git(
    project,
    "fetch",
    "--quiet",
    template,
    "+refs/heads/feature:refs/template-sync/main",
  );
  assert.equal(sync(project, "apply").status, 0);

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal((await readVersion(project)).commit, start);
  assert.notEqual((await readVersion(project)).commit, branchTip);
  assert.equal(
    await readProjectFile(project, "src/app.txt"),
    "one\ntwo\nthree\n",
  );
});

test("refuses to finish while other changes have no commit", async (context) => {
  const { template, project, start } = await createProject(context);
  await templateCommit({
    template,
    message: "Change the application",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  sync(project, "plan");
  sync(project, "apply");
  await write(project, { "src/app.txt": "a correction with no commit\n" });

  const result = sync(project, "finish");

  assert.equal(result.status, 1);
  assert.match(result.output, /Commit these changes.*\n  src\/app\.txt/);
  assert.equal((await readVersion(project)).commit, start);
  assert.equal(
    git(project, "log", "-1", "--format=%s"),
    "Change the application",
  );
});

test("runs a check only when the project took a template commit", async (context) => {
  const { template, project } = await createProject(context);
  await write(project, {
    "check.mjs":
      'import { writeFileSync } from "node:fs";\nwriteFileSync("check-ran", "");\n',
  });
  commit(project, "Add the check");
  await templateCommit({
    template,
    message: "Change the update schedule",
    files: { "renovate.json": json({ schedule: ["friday"] }) },
  });
  sync(project, "plan");
  sync(project, "apply");

  const nothingTaken = sync(project, "verify", "check");

  assert.equal(nothingTaken.status, 0);
  assert.match(nothingTaken.output, /took no template commit/);
  await assert.rejects(readProjectFile(project, "check-ran"));
  assert.equal(sync(project, "finish").status, 0);

  const target = await templateCommit({
    template,
    message: "Change the application",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  sync(project, "plan", "--target", target);
  sync(project, "apply");

  const taken = sync(project, "verify", "check");

  assert.equal(taken.status, 0, taken.output);
  assert.equal(await readProjectFile(project, "check-ran"), "");
});

const OLD_REASONS = "docs/agents/project/template-changes.json";

/**
 * Syncs one new template commit into a project that has the records of the
 * old shared starter check. `defaultBranch` is what `origin/main` holds:
 * nothing, the old check, or no old check.
 */
async function syncWithOldRecords({
  context,
  defaultBranch,
}: {
  context: TestContext;
  defaultBranch: "missing" | "old check" | "no old check";
}) {
  const { template, project, start } = await createProject(context);
  await write(project, {
    "template-baseline.json": json({
      commit: start,
      files: { "src/app.txt": `100644 ${"0".repeat(40)}` },
    }),
    [OLD_REASONS]: json({ "src/app.txt": "A reason." }),
  });
  commit(project, "Add the shared starter records");
  if (defaultBranch === "old check") {
    await write(project, { "scripts/check-starter.ts": "export {};\n" });
    commit(project, "Add the old check");
    git(project, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(project, "rm", "--quiet", "scripts/check-starter.ts");
    commit(project, "Remove the old check");
  } else if (defaultBranch === "no old check") {
    git(project, "update-ref", "refs/remotes/origin/main", "HEAD");
  }
  const tip = await templateCommit({
    template,
    message: "Change the application",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  sync(project, "plan");
  sync(project, "apply");
  const result = sync(project, "finish");
  assert.equal(result.status, 0, result.output);
  assert.equal(git(project, "status", "--porcelain"), "");
  assert.equal(
    git(project, "show", "--name-only", "--format=", "HEAD"),
    `${OLD_REASONS}\ntemplate-baseline.json\ntemplate-version.json`,
  );
  assert.equal(git(project, "ls-files", OLD_REASONS), "");
  return { project, tip };
}

for (const defaultBranch of ["missing", "old check"] as const) {
  test(`empties the old baseline when origin/main is ${defaultBranch === "missing" ? "missing" : "on the old check"}`, async (context) => {
    const { project, tip } = await syncWithOldRecords({
      context,
      defaultBranch,
    });

    assert.deepEqual(
      JSON.parse(await readProjectFile(project, "template-baseline.json")),
      { commit: tip, files: {} },
    );
  });
}

test("removes the old baseline when origin/main has no old check", async (context) => {
  const { project } = await syncWithOldRecords({
    context,
    defaultBranch: "no old check",
  });

  assert.equal(git(project, "ls-files", "template-baseline.json"), "");
});

test("makes no commit when the project is up to date", async (context) => {
  const { project } = await createProject(context);
  const head = git(project, "rev-parse", "HEAD");
  sync(project, "plan");
  sync(project, "apply");

  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal(git(project, "rev-parse", "HEAD"), head);
});

// `plan` reads the version from the working tree. When `finish` left the new
// commit there after a failed commit, the next `finish` said that the project
// was up to date, and the version file stayed without a commit.
test("puts the files back when its commit fails, so that the next finish records the version", async (context) => {
  const { template, project } = await createProject(context);
  await write(project, { [OLD_REASONS]: json({ "src/app.txt": "A reason." }) });
  commit(project, "Add the old reasons");
  const tip = await templateCommit({
    template,
    message: "Change the application",
    files: { "src/app.txt": "one\ntwo\nthree\nfour\n" },
  });
  sync(project, "plan");
  sync(project, "apply");
  const status = git(project, "status", "--porcelain");
  const version = await readProjectFile(project, "template-version.json");
  const hook = path.join(project, ".git", "hooks", "pre-commit");
  await writeFile(
    hook,
    "#!/bin/sh\necho 'The hook stops the commit.'\nexit 1\n",
    {
      mode: 0o755,
    },
  );

  const failed = sync(project, "finish");

  assert.equal(failed.status, 1, failed.output);
  assert.match(failed.output, /The hook stops the commit\./);
  assert.equal(git(project, "status", "--porcelain"), status);
  assert.equal(
    await readProjectFile(project, "template-version.json"),
    version,
  );

  await rm(hook);
  const result = sync(project, "finish");

  assert.equal(result.status, 0, result.output);
  assert.equal(git(project, "status", "--porcelain"), "");
  assert.equal((await readVersion(project)).commit, tip);
  assert.equal(
    git(project, "show", "--name-only", "--format=%s", "HEAD"),
    `Record template version ${short(tip)}\n\n${OLD_REASONS}\ntemplate-version.json`,
  );
});
