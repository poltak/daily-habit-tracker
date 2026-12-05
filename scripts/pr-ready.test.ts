// Run with pnpm run test:scripts. Exercise real Git merges and saved results.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  cpSync,
  writeFileSync,
  readFileSync,
  rmSync,
  chmodSync,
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

function setup(t: TestContext) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pr-ready-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = path.join(dir, "origin.git"),
    upstream = path.join(dir, "upstream"),
    root = path.join(dir, "project"),
    bin = path.join(dir, "bin");
  git(dir, "init", "--bare", "--initial-branch=main", origin);
  git(dir, "clone", origin, upstream);
  const commit = (cwd: string, file: string, text: string) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), text);
    git(cwd, "add", ".");
    git(cwd, "commit", "-m", "Change");
  };
  commit(upstream, "file.txt", "start\n");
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
  mkdirSync(bin);
  writeFileSync(
    path.join(bin, "pnpm"),
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$CALLS"\n[ "$*" = "run review:local" ] && exit "${REVIEW_STATUS:-0}"\n[ -n "$FAIL_CMD" ] && [ "$*" = "$FAIL_CMD" ] && exit 1\ncase "$*" in "run ci:checks"|"run ci:checks:fast") [ -n "$FAIL_CHECK" ] && exit 1;; esac\nexit 0\n',
  );
  chmodSync(path.join(bin, "pnpm"), 0o755);
  writeFileSync(
    path.join(bin, "gh"),
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$GH_CALLS"\n[ -n "$FAIL_GH" ] && exit 1\ncase "$*" in\n*"/pulls?"*) cat "$PULL";;\n*"/ci.yml/runs?"*) cat "$RUNS";;\n*"/jobs?"*) id=$(printf "%s" "$*" | sed -n "s|.*runs/\\([0-9]*\\)/jobs.*|\\1|p"); if [ -f "$JOBS.$id" ]; then cat "$JOBS.$id"; else cat "$JOBS"; fi;;\n*"/issues?"*) printf "%s" "${OPEN_ISSUES:-[]}";;\n"pr ready "*) exit 0;;\n*) exit 2;;\nesac\n',
  );
  chmodSync(path.join(bin, "gh"), 0o755);
  git(
    root,
    "config",
    "remote.origin.url",
    "https://github.com/example/project.git",
  );
  git(
    root,
    "config",
    `url.${origin}.insteadOf`,
    "https://github.com/example/project.git",
  );
  const calls = path.join(dir, "calls");
  const ghCalls = path.join(dir, "gh-calls");
  const pull = path.join(dir, "pull.json");
  const runs = path.join(dir, "runs.json");
  const jobs = path.join(dir, "jobs.json");
  writeFileSync(pull, "[]");
  const publish = (sourceHead = git(root, "rev-parse", "HEAD")) => {
    writeFileSync(
      pull,
      JSON.stringify([
        {
          number: 1,
          draft: true,
          html_url: "https://github.com/example/project/pull/1",
          head: { sha: sourceHead },
        },
      ]),
    );
    writeFileSync(
      runs,
      JSON.stringify({
        workflow_runs: [
          {
            id: 11,
            run_number: 12,
            head_sha: "e".repeat(40),
            html_url: "https://github.com/example/project/actions/runs/11",
            pull_requests: [{ number: 1 }],
          },
        ],
      }),
    );
    writeFileSync(
      jobs,
      JSON.stringify({
        jobs: ["Browser tests and live start"].map((label) => ({
          name: `${label} (${sourceHead})`,
          status: "completed",
          conclusion: "success",
        })),
      }),
    );
  };
  const run = (step: string, extra: Record<string, string> = {}) => {
    const result = spawnSync(process.execPath, ["scripts/pr-ready.ts", step], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...env,
        PATH: `${bin}${path.delimiter}${env.PATH}`,
        CALLS: calls,
        GH_CALLS: ghCalls,
        PULL: pull,
        RUNS: runs,
        JOBS: jobs,
        ...extra,
      },
    });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  return {
    root,
    upstream,
    git,
    commit,
    run,
    calls,
    ghCalls,
    publish,
    jobs,
    runs,
    record: () =>
      JSON.parse(readFileSync(path.join(root, ".git/pr-ready.json"), "utf8")),
  };
}
test("refuses main and a dirty working tree", (t) => {
  const x = setup(t);
  x.git(x.root, "switch", "main");
  // The script was committed only on the feature branch.
  x.git(x.root, "merge", "feature/trial");
  assert.match(x.run("merge").output, /feature branch/);
  x.git(x.root, "switch", "feature/trial");
  writeFileSync(path.join(x.root, "dirty"), "x");
  assert.equal(x.run("merge").status, 1);
});
test("merges origin/main and keeps conflicts for the person to resolve", (t) => {
  const x = setup(t);
  x.commit(x.upstream, "new", "new");
  x.git(x.upstream, "push", "origin", "main");
  assert.equal(x.run("merge").status, 0);
  x.commit(x.root, "file.txt", "feature\n");
  x.commit(x.upstream, "file.txt", "main\n");
  x.git(x.upstream, "push", "origin", "main");
  const result = x.run("merge");
  assert.equal(result.status, 1);
  assert.match(result.output, /file.txt/);
  assert.ok(x.git(x.root, "rev-parse", "MERGE_HEAD"));
  assert.match(x.run("merge").output, /git commit --no-edit/);
});
test("draft preparation reports local checks without requiring remote evidence", (t) => {
  const x = setup(t);
  x.commit(x.root, "server/change", "x");
  assert.equal(x.run("draft").status, 0);
  assert.equal(x.record().checks.review.status, "passed");
  assert.equal(x.record().checks.check.status, "passed");
  const result = x.run("report-local");
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Checks at [a-f0-9]{12}/);
  assert.match(result.output, /review:local`: passed/);
  assert.match(result.output, /ci:checks`: passed/);
  assert.match(result.output, /test:app`: passed/);
  assert.match(result.output, /test:browser --forbid-only`: passed/);
  assert.match(result.output, /test:live-start`: passed/);
  assert.match(result.output, /Ready to ship with `pnpm run pr:ship`/);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run review:local\nrun ci:checks\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\n",
  );
  assert.throws(() => readFileSync(x.ghCalls), { code: "ENOENT" });
  assert.equal(x.run("report").status, 1);
  x.commit(x.root, "server/change", "y");
  assert.equal(x.run("report").status, 1);
});
test("draft stops at local review findings before the checks", (t) => {
  const x = setup(t);
  const result = x.run("draft", { REVIEW_STATUS: "1" });
  assert.equal(result.status, 1);
  assert.match(result.output, /open findings/);
  assert.equal(readFileSync(x.calls, "utf8"), "run review:local\n");
  assert.equal(x.record().checks.review, null);
});
test("report-local needs a local review of the head", (t) => {
  const x = setup(t);
  assert.equal(x.run("check").status, 0);
  const result = x.run("report-local");
  assert.equal(result.status, 1);
  assert.match(result.output, /Run the review step first/);
});
test("consumes named source-head evidence on a draft without confusing the merge SHA", (context) => {
  const fixture = setup(context);
  assert.equal(fixture.run("check").status, 0);
  fixture.publish();
  const result = fixture.run("browser");
  assert.equal(result.status, 0, result.output);
  assert.equal(
    fixture.record().checks.evidence.sourceHead,
    fixture.git(fixture.root, "rev-parse", "HEAD"),
  );
  assert.equal(fixture.record().checks.evidence.runId, 11);
  assert.equal(fixture.run("report").status, 0);
  assert.equal(
    readFileSync(fixture.calls, "utf8"),
    "run ci:checks\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\n",
  );
  assert.ok(
    readFileSync(fixture.ghCalls, "utf8")
      .split("\n")
      .filter(Boolean)
      .every((call) => call.startsWith("api --method GET ")),
  );
});

for (const conclusion of [
  "failure",
  "cancelled",
  "skipped",
  "neutral",
  "timed_out",
  "action_required",
]) {
  test(`refuses ${conclusion} evidence and clears a previous pass`, (context) => {
    const fixture = setup(context);
    fixture.publish();
    assert.equal(fixture.run("evidence").status, 0);
    const result = JSON.parse(readFileSync(fixture.jobs, "utf8"));
    result.jobs[0].conclusion = conclusion;
    writeFileSync(fixture.jobs, JSON.stringify(result));
    const refused = fixture.run("evidence");
    assert.equal(refused.status, 1);
    assert.match(refused.output, /failed or blocked/);
    assert.equal(fixture.record().checks.evidence, null);
  });
}

test("refuses pending, absent, and stale evidence, including an unpublished new head", (context) => {
  const fixture = setup(context);
  const refused = (state: string) => {
    const result = fixture.run("evidence");
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, new RegExp(state));
    assert.equal(fixture.record().checks.evidence, null);
  };
  fixture.publish();
  const result = JSON.parse(readFileSync(fixture.jobs, "utf8"));
  result.jobs[0].status = "in_progress";
  writeFileSync(fixture.jobs, JSON.stringify(result));
  refused("pending");
  writeFileSync(fixture.jobs, JSON.stringify({ jobs: [] }));
  refused("pending");
  fixture.publish();
  const oldJobs = readFileSync(fixture.jobs, "utf8");
  fixture.commit(fixture.root, "server/change", "new head");
  refused("stale");
  fixture.publish();
  writeFileSync(fixture.jobs, oldJobs);
  refused("stale");
  writeFileSync(fixture.runs, JSON.stringify({ workflow_runs: [] }));
  refused("pending");
});

test("authentication failure cannot authorize ship", (context) => {
  const fixture = setup(context);
  fixture.publish();
  assert.equal(fixture.run("check").status, 0);
  assert.equal(fixture.run("review").status, 0);
  const result = fixture.run("ship", { FAIL_GH: "1" });
  assert.equal(result.status, 1);
  assert.match(result.output, /blocked/);
  assert.doesNotMatch(
    existsSync(fixture.ghCalls) ? readFileSync(fixture.ghCalls, "utf8") : "",
    /pr ready/,
  );
});

test("a failed latest PR run cannot borrow an earlier successful run", (context) => {
  const fixture = setup(context);
  fixture.publish();
  const { workflow_runs: runs } = JSON.parse(
    readFileSync(fixture.runs, "utf8"),
  );
  writeFileSync(
    fixture.runs,
    JSON.stringify({
      workflow_runs: [runs[0], { ...runs[0], id: 12, run_number: 13 }],
    }),
  );
  const result = JSON.parse(readFileSync(fixture.jobs, "utf8"));
  result.jobs[0].conclusion = "failure";
  writeFileSync(fixture.jobs, JSON.stringify(result));
  assert.equal(fixture.run("evidence").status, 1);
  assert.match(
    readFileSync(fixture.ghCalls, "utf8"),
    /actions\/runs\/12\/jobs/,
  );
  assert.doesNotMatch(
    readFileSync(fixture.ghCalls, "utf8"),
    /actions\/runs\/11\/jobs/,
  );
});

test("only explicit ship marks a draft ready after local review and checks", (context) => {
  const fixture = setup(context);
  fixture.publish();
  assert.equal(fixture.run("check").status, 0);
  assert.equal(fixture.run("review").status, 0);
  assert.doesNotMatch(
    existsSync(fixture.ghCalls) ? readFileSync(fixture.ghCalls, "utf8") : "",
    /pr ready/,
  );
  const result = fixture.run("ship");
  assert.equal(result.status, 0, result.output);
  assert.match(readFileSync(fixture.ghCalls, "utf8"), /pr ready 1/);
});
test("report refuses an earlier pass after a failed run at the same commit", (t) => {
  const x = setup(t);
  x.commit(x.root, "server/change", "x");
  assert.equal(x.run("check").status, 0);
  x.publish();
  assert.equal(x.run("evidence").status, 0);
  assert.equal(x.run("check", { FAIL_CHECK: "1" }).status, 1);
  assert.equal(x.run("report").status, 1);
});
test("all stops at a failed check", (t) => {
  const x = setup(t);
  x.commit(x.root, "client/src/features/core/ui/routes.tsx", "change");
  assert.equal(x.run("all", { FAIL_CHECK: "1" }).status, 1);
  assert.equal(readFileSync(x.calls, "utf8"), "run ci:checks\n");
});
test("check uses input hashes for selective skips across commits and optional project checks", (t) => {
  const x = setup(t);
  // Push the setup commit to origin/main so base hashes reflect the branch diff.
  x.git(x.root, "push", "origin", "HEAD:refs/heads/main");
  x.git(x.root, "fetch", "origin", "main");

  // A feature UI edit skips app tests, live-start, and script tests.
  x.commit(
    x.root,
    "client/src/features/demo/page.tsx",
    "export const x = 1;\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks:fast\nrun test:browser --forbid-only\n",
  );

  // An explicit rerun on the same passed HEAD still re-verifies browser tests.
  const failedBrowser = x.run("check", {
    FAIL_CMD: "run test:browser --forbid-only",
  });
  assert.equal(failedBrowser.status, 1);
  assert.equal(x.record().checks.check, null);

  // Server edit runs app, browser, and live-start; a follow-up UI commit
  // reuses the passed app and live-start hashes and reruns only browser.
  x.git(x.root, "reset", "--hard", "origin/main");
  writeFileSync(x.calls, "");
  x.commit(
    x.root,
    "server/src/features/demo/logic.ts",
    "export const s = 1;\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks:fast\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\n",
  );
  writeFileSync(x.calls, "");
  x.commit(
    x.root,
    "client/src/features/demo/page.tsx",
    "export const x = 2;\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks:fast\nrun test:browser --forbid-only\n",
  );

  x.git(x.root, "reset", "--hard", "origin/main");
  writeFileSync(x.calls, "");
  x.commit(x.root, "docs/agents/note.md", "# Note\n");
  assert.equal(x.run("check").status, 0);
  assert.equal(readFileSync(x.calls, "utf8"), "run ci:checks\n");

  writeFileSync(x.calls, "");
  x.commit(
    x.root,
    "package.json",
    JSON.stringify({ scripts: { "ci:local:project": "echo ok" } }) + "\n",
  );
  assert.equal(x.run("check").status, 0);
  assert.equal(
    readFileSync(x.calls, "utf8"),
    "run ci:checks\nrun test:app\nrun test:browser --forbid-only\nrun test:live-start\nrun ci:local:project\n",
  );
});
test("surfaces open scheduled black box failure issues without blocking evidence", (t) => {
  const x = setup(t);
  x.publish();
  const result = x.run("evidence", {
    OPEN_ISSUES: JSON.stringify([
      { number: 99, html_url: "https://github.com/example/project/issues/99" },
    ]),
  });
  assert.equal(result.status, 0, result.output);
  assert.match(
    result.output,
    /Warning: The scheduled black box suite is failing on main \(#99/,
  );
});

test("a run that skipped the browser job for a passed head uses the pass of an earlier run", (t) => {
  const x = setup(t);
  x.publish();
  const { workflow_runs: runs } = JSON.parse(readFileSync(x.runs, "utf8"));
  writeFileSync(
    x.runs,
    JSON.stringify({
      workflow_runs: [runs[0], { ...runs[0], id: 12, run_number: 13 }],
    }),
  );
  const skipped = JSON.parse(readFileSync(x.jobs, "utf8"));
  skipped.jobs[0].conclusion = "skipped";
  writeFileSync(`${x.jobs}.12`, JSON.stringify(skipped));
  const result = x.run("evidence");
  assert.equal(result.status, 0, result.output);
  assert.equal(x.record().checks.evidence.runId, 11);
  // Without an earlier pass or a passed CI aggregation job, a skip is not evidence.
  writeFileSync(x.jobs, JSON.stringify(skipped));
  const refused = x.run("evidence");
  assert.equal(refused.status, 1);
  assert.match(refused.output, /failed or blocked: .* is skipped/);

  // A skipped browser job stays pending while `CI passed` has not finished yet.
  const skippedWhileRunning = {
    jobs: [
      ...skipped.jobs,
      { name: "CI passed", status: "in_progress", conclusion: null },
    ],
  };
  writeFileSync(`${x.jobs}.12`, JSON.stringify(skippedWhileRunning));
  writeFileSync(x.jobs, JSON.stringify(skippedWhileRunning));
  const pendingAggregate = x.run("evidence");
  assert.equal(pendingAggregate.status, 1);
  assert.match(pendingAggregate.output, /pending/);

  // A skipped browser job counts when `CI passed` succeeded on that same run.
  const skippedWithAggregate = {
    jobs: [
      ...skipped.jobs,
      { name: "CI passed", status: "completed", conclusion: "success" },
    ],
  };
  writeFileSync(`${x.jobs}.12`, JSON.stringify(skippedWithAggregate));
  writeFileSync(x.jobs, JSON.stringify(skippedWithAggregate));
  const cached = x.run("evidence");
  assert.equal(cached.status, 0, cached.output);
  assert.equal(x.record().checks.evidence.runId, 12);
});
test("a newer run with no browser job yet stays pending, also after an earlier pass", (t) => {
  const x = setup(t);
  x.publish();
  const { workflow_runs: runs } = JSON.parse(readFileSync(x.runs, "utf8"));
  writeFileSync(
    x.runs,
    JSON.stringify({
      workflow_runs: [runs[0], { ...runs[0], id: 12, run_number: 13 }],
    }),
  );
  writeFileSync(`${x.jobs}.12`, JSON.stringify({ jobs: [] }));
  const result = x.run("evidence");
  assert.equal(result.status, 1);
  assert.match(result.output, /pending/);
  assert.doesNotMatch(readFileSync(x.ghCalls, "utf8"), /runs\/11\/jobs/);
});

// GitHub does not resolve the expression in the name of a skipped job.
const skipped = (headSha: string) =>
  JSON.stringify({
    jobs: [
      {
        name: "Browser tests and live start (${{ (github.event.pull_request.head.sha || github.sha) }})",
        status: "completed",
        conclusion: "skipped",
        head_sha: headSha,
      },
    ],
  });
test("a skipped browser job with an unresolved name uses the pass of an earlier run of the head", (t) => {
  const x = setup(t);
  x.publish();
  const sourceHead = x.git(x.root, "rev-parse", "HEAD");
  const { workflow_runs: runs } = JSON.parse(readFileSync(x.runs, "utf8"));
  writeFileSync(
    x.runs,
    JSON.stringify({
      workflow_runs: [runs[0], { ...runs[0], id: 12, run_number: 13 }],
    }),
  );
  writeFileSync(`${x.jobs}.12`, skipped(sourceHead));
  const result = x.run("evidence");
  assert.equal(result.status, 0, result.output);
  assert.equal(x.record().checks.evidence.runId, 11);
  writeFileSync(`${x.jobs}.12`, skipped("f".repeat(40)));
  assert.equal(x.run("evidence").status, 1);
});
