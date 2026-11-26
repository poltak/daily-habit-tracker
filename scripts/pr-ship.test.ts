// Run with pnpm run test:scripts. Fake pnpm and gh executables stand in for
// the review, the checks, and GitHub. Git runs for real, with a local bare
// remote behind a GitHub URL.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";

const env: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Person",
  GIT_AUTHOR_EMAIL: "person@example.test",
  GIT_COMMITTER_NAME: "Person",
  GIT_COMMITTER_EMAIL: "person@example.test",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const pullRequest = (draft: boolean, head: string) =>
  JSON.stringify([
    {
      number: 7,
      draft,
      html_url: "https://github.com/acme/app/pull/7",
      head: { sha: head },
    },
  ]);

function setup(t: TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pr-ship-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = path.join(dir, "origin.git"),
    upstream = path.join(dir, "upstream"),
    root = path.join(dir, "project"),
    bin = path.join(dir, "bin"),
    calls = path.join(dir, "calls");
  git(dir, "init", "--bare", "--initial-branch=main", origin);
  git(dir, "clone", origin, upstream);
  writeFileSync(path.join(upstream, "file.txt"), "start\n");
  git(upstream, "add", ".");
  git(upstream, "commit", "-m", "Start");
  git(upstream, "push", "origin", "main");
  git(dir, "clone", origin, root);
  git(root, "switch", "-c", "feature/trial");
  mkdirSync(path.join(root, "scripts"));
  for (const file of [
    "pr-ready.ts",
    "template-files.ts",
    "check-black-box-coverage.ts",
  ]) {
    cpSync(new URL(file, import.meta.url), path.join(root, "scripts", file));
  }
  git(root, "add", ".");
  git(root, "commit", "-m", "Add script");
  git(root, "remote", "set-url", "origin", "git@github.com:acme/app.git");
  git(root, "config", `url.${origin}.insteadOf`, "git@github.com:acme/app.git");
  mkdirSync(bin);
  const fake = (name: string, body: string) => {
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}`);
    chmodSync(path.join(bin, name), 0o755);
  };
  fake(
    "pnpm",
    'printf "%s\\n" "$*" >> "$CALLS"\n[ "$*" = "run review:local" ] && exit "${REVIEW_STATUS:-0}"\n[ "$*" = "run check" ] && [ -n "$FAIL_CHECK" ] && exit 1\nexit 0\n',
  );
  fake(
    "gh",
    'printf "gh %s\\n" "$*" >> "$CALLS"\ncase "$*" in\n*"/pulls?"*) printf "%s" "$PULLS";;\n*"/ci.yml/runs?"*) printf "%s" "$RUNS";;\n*"/jobs?"*) printf "%s" "$JOBS";;\n*"/issues?"*) printf "[]";;\nesac\nexit 0\n',
  );
  const run = (step: string, extra: Record<string, string> = {}) => {
    const sourceHead = git(root, "rev-parse", "HEAD");
    const result = spawnSync(process.execPath, ["scripts/pr-ready.ts", step], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...env,
        PATH: `${bin}${path.delimiter}${env.PATH}`,
        CALLS: calls,
        PULLS: pullRequest(true, sourceHead),
        RUNS: JSON.stringify({
          workflow_runs: [
            {
              id: 11,
              run_number: 12,
              html_url: "https://github.com/acme/app/actions/runs/11",
              pull_requests: [{ number: 7 }],
            },
          ],
        }),
        JOBS: JSON.stringify({
          jobs: ["Browser tests and live start"].map((label) => ({
            name: `${label} (${sourceHead})`,
            status: "completed",
            conclusion: "success",
          })),
        }),
        ...extra,
      },
    });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  const passAll = () => {
    for (const step of ["review", "check", "browser"]) {
      assert.equal(run(step).status, 0);
    }
  };
  return {
    root,
    origin,
    run,
    passAll,
    calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : ""),
    record: () =>
      JSON.parse(readFileSync(path.join(root, ".git/pr-ready.json"), "utf8")),
  };
}

test("review records a pass on exit 0", (t) => {
  const x = setup(t);
  assert.equal(x.run("review").status, 0);
  assert.equal(x.record().checks.review.status, "passed");
});
test("review fails on open findings and on an unfinished run", (t) => {
  const x = setup(t);
  assert.equal(x.run("review").status, 0);
  const findings = x.run("review", { REVIEW_STATUS: "1" });
  assert.equal(findings.status, 1);
  assert.match(findings.output, /open findings/);
  assert.equal(x.record().checks.review, null);
  const unfinished = x.run("review", { REVIEW_STATUS: "2" });
  assert.equal(unfinished.status, 1);
  assert.match(unfinished.output, /did not finish/);
});
test("review runs the local review one time, and records a pass only when it passes", (t) => {
  const x = setup(t);
  assert.equal(x.run("review").status, 0);
  assert.equal(x.calls(), "run review:local\n");
  const failed = x.run("review", { REVIEW_STATUS: "1" });
  assert.equal(failed.status, 1);
  assert.equal(x.record().checks.review, null);
});
test("ship refuses when the review or the check has no pass", (t) => {
  const x = setup(t);
  assert.equal(x.run("check").status, 0);
  assert.equal(x.run("browser").status, 0);
  const noReview = x.run("ship");
  assert.equal(noReview.status, 1);
  assert.match(noReview.output, /review step/);
  assert.equal(x.run("review").status, 0);
  assert.equal(x.run("check", { FAIL_CHECK: "1" }).status, 1);
  const noCheck = x.run("ship");
  assert.equal(noCheck.status, 1);
  assert.match(noCheck.output, /check step/);
  assert.doesNotMatch(x.calls(), /gh pr ready/);
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
});
test("ship refuses a record of an older commit", (t) => {
  const x = setup(t);
  x.passAll();
  writeFileSync(path.join(x.root, "change"), "x");
  git(x.root, "add", ".");
  git(x.root, "commit", "-m", "Change");
  assert.match(x.run("ship").output, /HEAD changed/);
});
test("ship refuses when there is no pull request", (t) => {
  const x = setup(t);
  x.passAll();
  const result = x.run("ship", { PULLS: "[]" });
  assert.equal(result.status, 1);
  assert.match(result.output, /publish an open draft pull request first/);
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
});
test("ship pushes by full ref and marks a draft ready", (t) => {
  const x = setup(t);
  x.passAll();
  const result = x.run("ship");
  assert.equal(result.status, 0, result.output);
  assert.equal(
    git(x.origin, "rev-parse", "feature/trial"),
    git(x.root, "rev-parse", "HEAD"),
  );
  assert.match(x.calls(), /gh pr ready 7 --repo acme\/app/);
  assert.match(
    x.calls(),
    /gh api --method GET repos\/acme\/app\/pulls\?head=acme:feature%2Ftrial/,
  );
  assert.match(result.output, /github\.com\/acme\/app\/pull\/7/);
});
test("ship does not mark a pull request that is not a draft", (t) => {
  const x = setup(t);
  x.passAll();
  assert.equal(
    x.run("ship", {
      PULLS: pullRequest(false, git(x.root, "rev-parse", "HEAD")),
    }).status,
    0,
  );
  assert.doesNotMatch(x.calls(), /gh pr ready/);
  assert.equal(
    git(x.origin, "rev-parse", "feature/trial"),
    git(x.root, "rev-parse", "HEAD"),
  );
});
test("ship-all stops at the first failing step", (t) => {
  const x = setup(t);
  const result = x.run("ship-all", { FAIL_CHECK: "1" });
  assert.equal(result.status, 1);
  assert.equal(x.calls(), "run review:local\nrun check\n");
});
test("ship-all runs each step and ships", (t) => {
  const x = setup(t);
  const result = x.run("ship-all");
  assert.equal(result.status, 0, result.output);
  assert.match(x.calls(), /gh pr ready 7/);
});
