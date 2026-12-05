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
import { localPassBody, pullTextHash } from "./agent-review-local-pass.ts";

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
const TITLE = "Add a file";
const BODY = "The reason.";
const pullRequest = (draft: boolean, head: string, body = BODY) =>
  JSON.stringify([
    {
      number: 7,
      draft,
      html_url: "https://github.com/acme/app/pull/7",
      title: TITLE,
      body,
      head: { sha: head },
    },
  ]);
// What the fake local review writes when it ran with the pull request.
const withPull = {
  LOCAL_PULL: "7",
  LOCAL_TEXT: JSON.stringify(pullTextHash({ title: TITLE, body: BODY })),
};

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
    "pr-ready-checks.ts",
    "ci-inputs.ts",
    "agent-review-local-pass.ts",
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
    `printf "%s\\n" "$*" >> "$CALLS"
if [ "$*" = "run review:local" ]; then
  if [ "\${REVIEW_STATUS:-0}" = 0 ] && [ -n "$AGENT_REVIEW_RESULT" ]; then
    printf '{"head":"%s","base":"%s","pull":%s,"text":%s%s}' "$(git rev-parse HEAD)" "$(git rev-parse origin/main)" "\${LOCAL_PULL:-null}" "\${LOCAL_TEXT:-null}" "\${LOCAL_APPROVED:-}" > "$AGENT_REVIEW_RESULT"
  fi
  exit "\${REVIEW_STATUS:-0}"
fi
case "$*" in "run ci:checks"|"run ci:checks:fast") [ -n "$FAIL_CHECK" ] && exit 1;; esac
exit 0
`,
  );
  fake(
    "gh",
    `printf "gh %s\\n" "$*" >> "$CALLS"
next_response() {
  dir="$1"; fallback="$2"
  if [ -n "$dir" ] && [ -d "$dir" ]; then
    n=$(cat "$dir/count" 2>/dev/null || printf 0)
    n=$((n + 1))
    printf "%s" "$n" > "$dir/count"
    if [ -f "$dir/$n" ]; then cat "$dir/$n"; return; fi
    if [ -f "$dir/default" ]; then cat "$dir/default"; return; fi
  fi
  printf "%s" "$fallback"
}
case "$*" in
*"/pulls?"*) next_response "$PULLS_SEQ" "$PULLS";;
*"/ci.yml/runs?"*) next_response "$RUNS_SEQ" "$RUNS";;
*"/jobs?"*) printf "%s" "$JOBS";;
*"/issues?"*) printf "[]";;
esac
exit 0
`,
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
    for (const step of ["review", "check"]) {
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
  assert.match(result.output, /No open pull request exists/);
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
  assert.deepEqual(x.calls().match(/^run .*$/gm), [
    "run review:local",
    "run ci:checks",
  ]);
});
test("ship-all runs each step and ships without requiring prior remote browser evidence", (t) => {
  const x = setup(t);
  const result = x.run("ship-all", {
    RUNS: JSON.stringify({ workflow_runs: [] }),
    JOBS: JSON.stringify({ jobs: [] }),
  });
  assert.equal(result.status, 0, result.output);
  assert.match(x.calls(), /gh pr ready 7/);
  assert.doesNotMatch(x.calls(), /\/jobs\?/);
});
test("ship-all skips the review and the check that passed at HEAD, and signs off the review", (t) => {
  const x = setup(t);
  assert.equal(x.run("review", withPull).status, 0);
  assert.equal(x.run("check").status, 0);
  const result = x.run("ship-all");
  assert.equal(result.status, 0, result.output);
  assert.equal(
    x
      .calls()
      .split("\n")
      .filter((line) => line.startsWith("run "))
      .join(","),
    "run review:local,run ci:checks,run test:app,run test:browser --forbid-only,run test:live-start",
  );
  const head = git(x.root, "rev-parse", "HEAD");
  const base = git(x.root, "rev-parse", "origin/main");
  assert.ok(
    x
      .calls()
      .includes(
        `gh api --method POST repos/acme/app/issues/7/comments -f body=<!-- agent-review-local-pass head=${head} base=${base} text=${pullTextHash({ title: TITLE, body: BODY })} -->`,
      ),
    x.calls(),
  );
  // The marker comes before the push and the change to ready.
  assert.ok(
    x.calls().indexOf("--method POST") < x.calls().indexOf("gh pr ready 7"),
  );
});
test("ship-all reviews again when the review had no pull request or another description", (t) => {
  const x = setup(t);
  assert.equal(x.run("review").status, 0);
  assert.equal(x.record().checks.review.pull, null);
  assert.equal(x.run("check").status, 0);
  assert.equal(x.run("ship-all", withPull).status, 0);
  assert.match(
    x.calls(),
    /run review:local\nrun ci:checks\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\nrun review:local\n/,
  );
  assert.equal(x.record().checks.review.pull, 7);

  const edited = setup(t);
  assert.equal(edited.run("review", withPull).status, 0);
  const head = git(edited.root, "rev-parse", "HEAD");
  const result = edited.run("ship-all", {
    ...withPull,
    PULLS: pullRequest(true, head, "An edited reason."),
  });
  assert.equal(result.status, 0, result.output);
  assert.equal(
    edited.calls().match(/^run review:local$/gm)?.length,
    2,
    edited.calls(),
  );
  // The fake review still reports the old text, so no sign-off is posted.
  assert.match(result.output, /title or the description changed/);
  assert.doesNotMatch(edited.calls(), /--method POST/);
});
test("ship-all runs the check again after a new commit", (t) => {
  const x = setup(t);
  assert.equal(x.run("review", withPull).status, 0);
  assert.equal(x.run("check").status, 0);
  writeFileSync(path.join(x.root, "change"), "x");
  git(x.root, "add", ".");
  git(x.root, "commit", "-m", "Change");
  assert.equal(x.run("ship-all", withPull).status, 0);
  assert.equal(x.calls().match(/^run ci:checks$/gm)?.length, 2, x.calls());
  assert.equal(x.calls().match(/^run review:local$/gm)?.length, 2);
});
test("the Swamp workflow pr-ship skips a review and a check that passed at HEAD", (t) => {
  const workflow = readFileSync(
    new URL("../workflows/workflow-pr-ship.yaml", import.meta.url),
    "utf8",
  );
  assert.deepEqual(
    [...workflow.matchAll(/run: pnpm run pr:ready (\S+)/g)].map(
      ([, step]) => step,
    ),
    ["merge", "review-if-needed", "check-if-needed", "ship"],
  );
  const x = setup(t);
  for (const step of ["review-if-needed", "check-if-needed"]) {
    assert.equal(x.run(step, withPull).status, 0);
    assert.equal(x.run(step, withPull).status, 0);
  }
  assert.deepEqual(x.calls().match(/^run .*$/gm), [
    "run review:local",
    "run ci:checks",
    "run test:app",
    "run test:browser --forbid-only",
    "run test:live-start",
  ]);
});
test("push signs off the local review and pushes to a ready pull request with no remote evidence", (t) => {
  const x = setup(t);
  // The pull request still has an older head, so no evidence of HEAD exists.
  const ready = () =>
    pullRequest(false, git(x.root, "rev-parse", "origin/main"));
  assert.equal(x.run("review", withPull).status, 0);
  assert.equal(x.run("check").status, 0);
  const result = x.run("push", { PULLS: ready(), JOBS: '{"jobs":[]}' });
  assert.equal(result.status, 0, result.output);
  const head = git(x.root, "rev-parse", "HEAD");
  assert.equal(git(x.origin, "rev-parse", "feature/trial"), head);
  assert.match(
    x.calls(),
    /--method POST repos\/acme\/app\/issues\/7\/comments/,
  );
  assert.doesNotMatch(x.calls(), /\/jobs\?|gh pr ready/);
});
test("push refuses a draft, a head with no pass, and a review of another description", (t) => {
  const x = setup(t);
  const head = () => git(x.root, "rev-parse", "HEAD");
  assert.match(
    x.run("push", { PULLS: pullRequest(false, head()) }).output,
    /no pass for HEAD/,
  );
  assert.equal(x.run("review", withPull).status, 0);
  assert.equal(x.run("check").status, 0);
  assert.match(x.run("push").output, /pull request is a draft/);
  const edited = x.run("push", {
    PULLS: pullRequest(false, head(), "An edited reason."),
  });
  assert.equal(edited.status, 1);
  assert.match(edited.output, /title or the description changed/);
  assert.doesNotMatch(x.calls(), /--method POST/);
  assert.equal(git(x.origin, "branch", "--list", "feature/trial"), "");
});
test("push-all reuses the passes at HEAD and pushes", (t) => {
  const x = setup(t);
  assert.equal(x.run("review", withPull).status, 0);
  assert.equal(x.run("check").status, 0);
  const result = x.run("push-all", {
    PULLS: pullRequest(false, git(x.root, "rev-parse", "HEAD")),
  });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(x.calls().match(/^run .*$/gm), [
    "run review:local",
    "run ci:checks",
    "run test:app",
    "run test:browser --forbid-only",
    "run test:live-start",
  ]);
  assert.equal(
    git(x.origin, "rev-parse", "feature/trial"),
    git(x.root, "rev-parse", "HEAD"),
  );
});
test("ship carries local review approvals into the sign-off comment", (t) => {
  const x = setup(t);
  const approved = [
    {
      rule: "decision-change",
      file: "docs/agents/ci.md",
      line: 10,
      quote: "New rule.",
      explanation: "Changes CI rule.",
    },
  ];
  assert.equal(
    x.run("review", {
      ...withPull,
      LOCAL_APPROVED: `,"approved":${JSON.stringify(approved)}`,
    }).status,
    0,
  );
  assert.equal(x.run("check").status, 0);
  const result = x.run("ship-all");
  assert.equal(result.status, 0, result.output);
  const head = git(x.root, "rev-parse", "HEAD");
  const base = git(x.root, "rev-parse", "origin/main");
  const expected = localPassBody({
    head,
    base,
    text: pullTextHash({ title: TITLE, body: BODY }),
    approved,
  });
  assert.ok(x.calls().includes(`-f body=${expected}`), x.calls());
});
test("ship waits for a pushed draft head and its draft CI run before marking ready", (t) => {
  const x = setup(t);
  x.passAll();
  const head = git(x.root, "rev-parse", "HEAD");
  const oldHead = git(x.root, "rev-parse", "origin/main");
  const pullsSeq = mkdtempSync(path.join(os.tmpdir(), "pr-ship-pulls-"));
  const runsSeq = mkdtempSync(path.join(os.tmpdir(), "pr-ship-runs-"));
  t.after(() => {
    rmSync(pullsSeq, { recursive: true, force: true });
    rmSync(runsSeq, { recursive: true, force: true });
  });
  writeFileSync(path.join(pullsSeq, "1"), pullRequest(true, oldHead));
  writeFileSync(path.join(pullsSeq, "2"), pullRequest(true, oldHead));
  writeFileSync(path.join(pullsSeq, "default"), pullRequest(true, head));
  writeFileSync(
    path.join(runsSeq, "1"),
    JSON.stringify({ workflow_runs: [{ status: "in_progress" }] }),
  );
  writeFileSync(
    path.join(runsSeq, "default"),
    JSON.stringify({ workflow_runs: [{ status: "completed" }] }),
  );
  const result = x.run("ship", {
    PULLS_SEQ: pullsSeq,
    RUNS_SEQ: runsSeq,
    PR_READY_SYNC_POLL_MS: "1",
    PR_READY_SYNC_TIMEOUT_MS: "5000",
  });
  assert.equal(result.status, 0, result.output);
  const log = x.calls();
  const polls = [...log.matchAll(new RegExp(`head_sha=${head}`, "g"))];
  const readyCall = log.indexOf("gh pr ready 7");
  assert.equal(polls.length, 2, log);
  assert.ok(polls[1]!.index < readyCall, log);
});
test("ship fails if GitHub never reflects a pushed draft head, and warns if only the draft CI run times out", (t) => {
  const x = setup(t);
  x.passAll();
  const head = git(x.root, "rev-parse", "HEAD");
  const oldHead = git(x.root, "rev-parse", "origin/main");
  const stale = x.run("ship", {
    PULLS: pullRequest(true, oldHead),
    PR_READY_SYNC_POLL_MS: "1",
    PR_READY_SYNC_TIMEOUT_MS: "10",
  });
  assert.equal(stale.status, 1);
  assert.match(stale.output, /did not update the pull request head/);
  assert.doesNotMatch(x.calls(), /gh pr ready 7/);

  const pullsSeq = mkdtempSync(path.join(os.tmpdir(), "pr-ship-pulls-"));
  t.after(() => rmSync(pullsSeq, { recursive: true, force: true }));
  writeFileSync(path.join(pullsSeq, "1"), pullRequest(true, oldHead));
  writeFileSync(path.join(pullsSeq, "default"), pullRequest(true, head));
  const slowCi = x.run("ship", {
    PULLS_SEQ: pullsSeq,
    RUNS: JSON.stringify({ workflow_runs: [] }),
    PR_READY_SYNC_POLL_MS: "1",
    PR_READY_SYNC_TIMEOUT_MS: "10",
  });
  assert.equal(slowCi.status, 0, slowCi.output);
  assert.match(slowCi.output, /Draft CI synchronize run/);
  assert.match(x.calls(), /gh pr ready 7/);
});
