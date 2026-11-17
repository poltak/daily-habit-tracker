import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, cp, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { checkSharedStarter, STARTER_REASONS } from "./check-starter.ts";
import {
  createProject,
  templateCommit,
  git,
  json,
  write,
  TEMPLATE_PATHS,
  GIT_ENVIRONMENT,
} from "./sync-template-fixtures.ts";

test("the template needs no project record", async (context) => {
  const { template } = await createProject(context);
  assert.equal(checkSharedStarter(template), 0);
});

test("reasons match changes to shipped starter files, including deletions", async (context) => {
  const { project } = await createProject(context);
  await write(project, {
    "scripts/template-paths.json": json({
      ...TEMPLATE_PATHS,
      sharedStarter: ["src/"],
    }),
  });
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
  const { project } = await createProject(context);
  await write(project, {
    "scripts/template-paths.json": json({
      ...TEMPLATE_PATHS,
      sharedStarter: ["src/"],
    }),
    "src/app.txt": "changed",
  });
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
  const { project, start, template } = await createProject(context);
  await write(project, {
    "scripts/template-paths.json": json({
      ...TEMPLATE_PATHS,
      sharedStarter: ["src/"],
    }),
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
  const { project, start, template } = await createProject(context);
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
        { path: "src/app.txt", mode: "100644", sha: "changed", type: "blob" },
      ],
    },
    [`${routes}/git/blobs/version`]: makeBlob(version),
  };
  await write(project, {
    "scripts/template-paths.json": json({
      ...TEMPLATE_PATHS,
      sharedStarter: ["src/"],
    }),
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
});

test("fetches a missing template baseline before checking reasons", async (context) => {
  const { project, template } = await createProject(context);
  const baseline = await templateCommit({
    template,
    message: "Change the template starter",
    files: { "src/app.txt": "new baseline\n" },
  });
  await write(project, {
    "scripts/template-paths.json": json({
      ...TEMPLATE_PATHS,
      sharedStarter: ["src/"],
    }),
    "template-version.json": json({ template, commit: baseline, skipped: [] }),
    [STARTER_REASONS]: json({ "src/app.txt": "Keep the project entry point." }),
  });
  assert.equal(checkSharedStarter(project), 1);
  assert.equal(git(project, "rev-parse", `${baseline}^{commit}`), baseline);
});

test("ordinary CI skips only an unavailable baseline without credentials", async (context) => {
  const { project } = await createProject(context);
  await write(project, {
    "template-version.json": json({
      template: path.join(project, "missing-template"),
      commit: "a".repeat(40),
      skipped: [],
    }),
  });
  const run = (environment: Record<string, string>) =>
    spawnSync(process.execPath, ["scripts/check-starter.ts"], {
      cwd: project,
      encoding: "utf8",
      env: {
        ...GIT_ENVIRONMENT,
        TEMPLATE_READ_TOKEN: "",
        GH_TOKEN: "",
        TEMPLATE_SYNC_VERIFY_COMMIT: "",
        GITHUB_ACTIONS: "true",
        GITHUB_EVENT_NAME: "pull_request",
        ...environment,
      },
    });
  const skipped = run({});
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.match(skipped.stdout, /::notice.*Skipped check:starter-reasons/);
  assert.match(skipped.stdout, /protected Template-owned files workflow/);
  assert.doesNotMatch(skipped.stdout, /Checked reasons/);
  for (const environment of [
    { GITHUB_ACTIONS: "false" },
    { GITHUB_EVENT_NAME: "pull_request_target" },
    { TEMPLATE_READ_TOKEN: "test-token" },
    { GH_TOKEN: "test-token" },
    { TEMPLATE_SYNC_VERIFY_COMMIT: "a".repeat(40) },
  ]) {
    const failed = run(environment);
    assert.equal(failed.status, 1, failed.stdout + failed.stderr);
    assert.doesNotMatch(failed.stdout, /::notice/);
  }
});

test("CI runs the full check with a local or reachable baseline", async (context) => {
  const { project, template, start } = await createProject(context);
  const baseline = await templateCommit({
    template,
    message: "Change the starter",
    files: { "src/app.txt": "new baseline\n" },
  });
  for (const commit of [start, baseline]) {
    await write(project, {
      "scripts/template-paths.json": json({
        ...TEMPLATE_PATHS,
        sharedStarter: ["src/"],
      }),
      "template-version.json": json({ template, commit, skipped: [] }),
      "src/app.txt": "project change\n",
    });
    const result = spawnSync(process.execPath, ["scripts/check-starter.ts"], {
      cwd: project,
      encoding: "utf8",
      env: {
        ...GIT_ENVIRONMENT,
        GITHUB_ACTIONS: "true",
        GITHUB_EVENT_NAME: "pull_request",
        TEMPLATE_READ_TOKEN: "",
        GH_TOKEN: "",
        TEMPLATE_SYNC_VERIFY_COMMIT: "",
      },
    });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /src\/app.txt: Record why/);
    assert.doesNotMatch(result.stdout, /::notice/);
  }
});

test("a token fetch uses HTTPS for GitHub SSH template URLs", async (context) => {
  for (const url of [
    "git@github.com:example/template.git",
    "ssh://git@github.com/example/template.git",
  ]) {
    const { project, template } = await createProject(context);
    const baseline = await templateCommit({
      template,
      message: "Add a baseline",
      files: { "new.txt": "baseline\n" },
    });
    // Only the HTTPS URL can reach this local repository.
    git(
      project,
      "config",
      `url.${template}.insteadOf`,
      "https://github.com/example/template.git",
    );
    await write(project, {
      "template-version.json": json({
        template: url,
        commit: baseline,
        skipped: [],
      }),
    });
    const result = spawnSync(process.execPath, ["scripts/check-starter.ts"], {
      cwd: project,
      encoding: "utf8",
      env: {
        ...GIT_ENVIRONMENT,
        TEMPLATE_READ_TOKEN: "test-token",
        TEMPLATE_SYNC_VERIFY_COMMIT: "",
      },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Checked reasons/);
    assert.equal(git(project, "rev-parse", `${baseline}^{commit}`), baseline);
  }
});
