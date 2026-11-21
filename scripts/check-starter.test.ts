import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, cp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  baselineAt,
  checkSharedStarter,
  STARTER_REASONS,
  writeBaseline,
} from "./check-starter.ts";
import {
  createProject,
  templateCommit,
  git,
  json,
  write,
  TEMPLATE_PATHS,
  GIT_ENVIRONMENT,
} from "./sync-template-fixtures.ts";
import type { TestContext } from "node:test";

async function starterProject(context: TestContext) {
  const created = await createProject(context);
  await write(created.project, {
    "scripts/template-paths.json": json({
      ...TEMPLATE_PATHS,
      sharedStarter: ["src/"],
    }),
  });
  await writeBaseline({ root: created.project, commit: created.start });
  return created;
}

test("the template needs no project record", async (context) => {
  const { template } = await createProject(context);
  assert.equal(checkSharedStarter(template), 0);
});

test("reasons match changes to shipped starter files, including deletions", async (context) => {
  const { project } = await starterProject(context);
  assert.equal(checkSharedStarter(project), 0);
  await write(project, {
    "src/app.txt": "project change\n",
    "src/project-only.txt": "new\n",
  });
  assert.throws(() => checkSharedStarter(project), /src\/app.txt: Record why/);
  await write(project, {
    [STARTER_REASONS]: json({
      "src/app.txt": "Use the project's entry point.",
    }),
  });
  assert.equal(checkSharedStarter(project), 1);
  await rm(path.join(project, "src/app.txt"));
  assert.equal(checkSharedStarter(project), 1);
  git(project, "restore", "src/app.txt");
  assert.throws(() => checkSharedStarter(project), /file is unchanged/);
});

test("invalid, empty and non-starter reasons fail", async (context) => {
  const { project } = await starterProject(context);
  await write(project, { "src/app.txt": "changed" });
  for (const record of [
    [],
    { "src/app.txt": " " },
    { "README.md": "Our title." },
    { "src/new.txt": "New file." },
  ]) {
    await write(project, { [STARTER_REASONS]: json(record) });
    assert.throws(
      () => checkSharedStarter(project),
      /must map|short reason|not a sharedStarter/,
    );
  }
});

test("ownPaths retain their existing reason instead of a starter reason", async (context) => {
  const { project, start, template } = await starterProject(context);
  await write(project, {
    "src/app.txt": "changed",
    "template-version.json": json({
      template,
      commit: start,
      skipped: [],
      ownPaths: [{ path: "src/app.txt", reason: "A separate entry point." }],
    }),
  });
  assert.equal(checkSharedStarter(project), 0);
});

const makeBlob = (content: unknown) => ({
  encoding: "base64",
  content: Buffer.from(json(content)).toString("base64"),
});

test("protected CI checks reasons even for a maintainer's pull request", async (context) => {
  const { project, start, template } = await starterProject(context);
  const repository = "example/project";
  const routes = `repos/${repository}`;
  const version = { template, commit: start, skipped: [] };
  const answers: Record<string, unknown> = {
    [`${routes}/pulls/7/files?per_page=100`]: [],
    [`${routes}/pulls/7`]: { head: { sha: "head" } },
    [`${routes}/git/trees/head?recursive=1`]: {
      tree: [
        {
          path: "template-version.json",
          mode: "100644",
          sha: "version",
          type: "blob",
        },
        {
          path: "template-baseline.json",
          mode: "100644",
          sha: "baseline",
          type: "blob",
        },
        { path: "src/app.txt", mode: "100644", sha: "changed", type: "blob" },
      ],
    },
    [`${routes}/git/blobs/version`]: makeBlob(version),
    [`${routes}/git/blobs/baseline`]: makeBlob(
      baselineAt({ root: project, commit: start }),
    ),
  };
  await write(project, {
    "event.json": json({
      repository: { full_name: repository },
      pull_request: { number: 7, user: { login: "Owner" }, labels: [] },
    }),
    "answers.json": json(answers),
    "bin/gh": `#!/usr/bin/env node\nconst fs = require("node:fs"); const answers = JSON.parse(fs.readFileSync(process.env.ANSWERS, "utf8")); const answer = answers[process.argv.at(-1)]; if (!answer) process.exit(2); console.log(JSON.stringify(process.argv.includes("--slurp") ? [answer] : answer));\n`,
  });
  await chmod(path.join(project, "bin/gh"), 0o755);
  const script = new URL("./check-template-owned-files.ts", import.meta.url);
  await cp(script, path.join(project, "scripts/check-template-owned-files.ts"));
  const run = () =>
    spawnSync(process.execPath, ["scripts/check-template-owned-files.ts"], {
      cwd: project,
      encoding: "utf8",
      env: {
        ...GIT_ENVIRONMENT,
        PATH: `${path.join(project, "bin")}${path.delimiter}${process.env.PATH}`,
        ANSWERS: path.join(project, "answers.json"),
        GITHUB_EVENT_PATH: path.join(project, "event.json"),
        TEMPLATE_MAINTAINERS: "Owner",
      },
    });
  answers[`${routes}/pulls/7/files?per_page=100`] = [
    { filename: "template-version.json" },
  ];
  answers[`${routes}/compare/main...before`] = {
    files: [{ filename: "template-version.json", sha: "old" }],
  };
  answers[`${routes}/compare/main...after`] = {
    files: [{ filename: "template-version.json", sha: "new" }],
  };
  answers[`${routes}/issues/7/labels/template-change-approved`] = {
    removed: true,
  };
  await write(project, {
    "answers.json": json(answers),
    "event.json": json({
      action: "synchronize",
      before: "before",
      after: "after",
      repository: {
        full_name: repository,
        html_url: `https://github.com/${repository}`,
      },
      pull_request: {
        number: 7,
        base: { ref: "main" },
        user: { login: "Owner" },
        labels: [{ name: "template-change-approved" }],
      },
    }),
  });
  const missing = run();
  assert.match(
    missing.stdout,
    /check removed the template-change-approved label/,
  );
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /src\/app.txt: Record why/);
  const tree = answers[`${routes}/git/trees/head?recursive=1`] as {
    tree: { path: string; mode: string; sha: string; type: string }[];
  };
  tree.tree.push({
    path: STARTER_REASONS,
    mode: "100644",
    sha: "reasons",
    type: "blob",
  });
  answers[`${routes}/git/blobs/reasons`] = makeBlob({
    "src/app.txt": "Use the project's entry point.",
  });
  await write(project, { "answers.json": json(answers) });
  const recorded = run();
  assert.equal(recorded.status, 0, recorded.stdout + recorded.stderr);
  tree.tree.find(({ path: filename }) => filename === "src/app.txt")!.sha = git(
    project,
    "rev-parse",
    `${start}:src/app.txt`,
  );
  await write(project, { "answers.json": json(answers) });
  const stale = run();
  assert.equal(stale.status, 1, stale.stdout + stale.stderr);
  assert.match(stale.stderr, /file is unchanged/);
  tree.tree = tree.tree.filter(
    ({ path: filename }) => filename !== "template-baseline.json",
  );
  await write(project, { "answers.json": json(answers) });
  const withoutList = run();
  assert.equal(withoutList.status, 1, withoutList.stdout + withoutList.stderr);
  assert.match(withoutList.stderr, /template-baseline\.json is missing/);
});

test("a missing list fails, and names the sync", async (context) => {
  const { project } = await starterProject(context);
  await rm(path.join(project, "template-baseline.json"));
  assert.throws(
    () => checkSharedStarter(project),
    /template-baseline\.json is missing\. Run a template sync/,
  );
});

test("a list of another template commit fails", async (context) => {
  const { project, template } = await starterProject(context);
  const later = await templateCommit({
    template,
    message: "Change the starter",
    files: { "src/app.txt": "new baseline\n" },
  });
  await write(project, {
    "template-version.json": json({ template, commit: later, skipped: [] }),
  });
  assert.throws(
    () => checkSharedStarter(project),
    /lists the files of template commit [0-9a-f]{40}, but template-version\.json records/,
  );
});

test("the command line check needs no template access", async (context) => {
  const { project } = await starterProject(context);
  // Without the template remote, only the list can give the baseline.
  git(project, "remote", "remove", "template");
  await write(project, { "src/app.txt": "project change\n" });
  const run = () =>
    spawnSync(process.execPath, ["scripts/check-starter.ts"], {
      cwd: project,
      encoding: "utf8",
      env: { ...GIT_ENVIRONMENT, TEMPLATE_SYNC_VERIFY_COMMIT: "" },
    });
  const missing = run();
  assert.equal(missing.status, 1, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /src\/app.txt: Record why/);
  await write(project, {
    [STARTER_REASONS]: json({
      "src/app.txt": "Use the project's entry point.",
    }),
  });
  const recorded = run();
  assert.equal(recorded.status, 0, recorded.stdout + recorded.stderr);
  assert.match(recorded.stdout, /Checked reasons for 1 changed/);
});

test("a sync compares with its target commit from Git", async (context) => {
  const { project, template } = await starterProject(context);
  const tip = await templateCommit({
    template,
    message: "Change the starter",
    files: { "src/app.txt": "new baseline\n" },
  });
  assert.throws(
    () => checkSharedStarter(project, tip),
    /does not have the template commit/,
  );
  git(project, "fetch", "--quiet", "template");
  // The project has the old text, so it differs from the target commit.
  assert.throws(
    () => checkSharedStarter(project, tip),
    /src\/app.txt: Record why/,
  );
  await write(project, { "src/app.txt": "new baseline\n" });
  assert.equal(checkSharedStarter(project, tip), 0);
  assert.deepEqual(baselineAt({ root: project, commit: tip }).files, {
    "src/app.txt": `100644 ${git(project, "rev-parse", `${tip}:src/app.txt`)}`,
  });
});

test("--write-baseline writes the list at the commit of the version file", async (context) => {
  const { project, start } = await starterProject(context);
  await rm(path.join(project, "template-baseline.json"));
  const result = spawnSync(
    process.execPath,
    ["scripts/check-starter.ts", "--write-baseline"],
    {
      cwd: project,
      encoding: "utf8",
      env: { ...GIT_ENVIRONMENT, TEMPLATE_SYNC_VERIFY_COMMIT: "" },
    },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(
    JSON.parse(
      await readFile(path.join(project, "template-baseline.json"), "utf8"),
    ),
    {
      commit: start,
      files: {
        "src/app.txt": `100644 ${git(project, "rev-parse", `${start}:src/app.txt`)}`,
      },
    },
  );
  assert.equal(checkSharedStarter(project), 0);
});
