import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  needsAppTests,
  needsBrowserTests,
  needsLiveStart,
  needsScriptTests,
} from "./pr-ready-checks.ts";

const workflow = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);
const blackBoxWorkflow = readFileSync(
  new URL("../.github/workflows/black-box-suite.yml", import.meta.url),
  "utf8",
);
// The project owns the schedule. It can change the schedule or delete the
// file, so the test reads the file only when it exists.
const scheduleFile = new URL(
  "../.github/workflows/black-box-schedule.yml",
  import.meta.url,
);
const coverageWorkflow = readFileSync(
  new URL("../.github/workflows/black-box-coverage.yml", import.meta.url),
  "utf8",
);
const job = (source: string, name: string): string => {
  const match = source.match(
    new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)`),
  );
  assert.ok(match, `Missing ${name} job`);
  return match[1]!;
};

test("draft pull requests run no CI jobs, and ready runs skip unchanged jobs via shared input hashes", () => {
  assert.match(
    workflow,
    /types: \[opened, synchronize, reopened, ready_for_review, converted_to_draft\]/,
  );
  assert.doesNotMatch(
    workflow,
    /pull_request_target|workflow_dispatch|secrets\./,
  );
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.doesNotMatch(workflow, /\w+: write/);
  assert.match(
    workflow,
    /group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}-\$\{\{ github\.event\.pull_request\.draft && 'draft' \|\| 'ready' \}\}/,
  );
  assert.match(
    coverageWorkflow,
    /group: black-box-coverage-\$\{\{ github\.ref \}\}-\$\{\{ github\.event\.pull_request\.draft && 'draft' \|\| 'ready' \}\}/,
  );
  const plan = job(workflow, "plan");
  assert.match(
    plan.slice(0, plan.indexOf("    steps:")),
    /if: \$\{\{ !github\.event\.pull_request\.draft \}\}/,
  );
  assert.match(plan, /run: node scripts\/ci-inputs\.ts --github-output/);
  assert.match(
    plan,
    /id: lookup-browser\n        if: \$\{\{ github\.event_name == 'pull_request' && github\.run_attempt == 1 \}\}/,
  );
  assert.match(
    plan,
    /id: lookup-live-start\n        if: \$\{\{ github\.event_name == 'pull_request' && github\.run_attempt == 1 \}\}/,
  );
  const block = job(workflow, "browser");
  const settings = block.slice(0, block.indexOf("    steps:"));
  assert.match(settings, /needs: plan\n/);
  assert.match(
    settings,
    /if: \$\{\{ !github\.event\.pull_request\.draft && \(needs\.plan\.outputs\.browser-passed != 'true' \|\| needs\.plan\.outputs\.live-start-passed != 'true'\) \}\}/,
  );
  assert.match(settings, /vars\.CI_RUNNER \|\| 'ubuntu-latest'/);
  assert.match(block, /persist-credentials: false/);
  assert.match(
    block,
    /name: Browser tests and live start \(\$\{\{ github\.event\.pull_request\.head\.sha/,
  );
  // A failed manual re-run on the same head blocks skipping despite an older marker.
  assert.match(
    plan,
    /browser-passed: \$\{\{ \(steps\.lookup-browser\.outputs\.cache-hit == 'true' && steps\.latest-browser\.outputs\.blocked != 'true'\) \|\| steps\.lookup-main\.outputs\.browser-found == 'true' \}\}/,
  );
  assert.match(
    plan,
    /live-start-passed: \$\{\{ \(steps\.lookup-live-start\.outputs\.cache-hit == 'true' && steps\.latest-browser\.outputs\.blocked != 'true'\) \|\| steps\.lookup-main\.outputs\.live-start-found == 'true' \}\}/,
  );
  assert.ok(plan.includes("key: ${{ steps.key.outputs.browser-key }}"));
  assert.ok(plan.includes("key: ${{ steps.key.outputs.live-start-key }}"));
  assert.ok(block.includes("key: ${{ needs.plan.outputs.browser-key }}"));
  assert.ok(block.includes("key: ${{ needs.plan.outputs.live-start-key }}"));
  assert.ok(
    block.indexOf("actions/cache/save") >
      block.indexOf("pnpm run test:live-start"),
  );
});

test("the black box suite runs on Railway read-only and notifies from GitHub runner", () => {
  assert.match(
    blackBoxWorkflow,
    /on:\n  workflow_call:\n    inputs:\n      scenario:/,
  );
  assert.match(
    blackBoxWorkflow,
    /concurrency:\n  group: black-box-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false/,
  );
  assert.doesNotMatch(
    blackBoxWorkflow,
    /pull_request_target|secrets\.|run:.*\$\{\{ inputs\./,
  );
  const suite = job(blackBoxWorkflow, "black-box");
  assert.match(
    suite,
    /vars\.BLACK_BOX_RUNNER \|\| vars\.CI_RUNNER \|\| 'ubuntu-latest'/,
  );
  assert.match(suite, /permissions:\n      contents: read/);
  assert.doesNotMatch(suite, /\w+: write/);
  assert.match(suite, /BLACK_BOX_SCENARIO: \$\{\{ inputs\.scenario \}\}/);
  assert.match(suite, /pnpm install --frozen-lockfile/);
  assert.match(suite, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(suite, /pnpm run test:e2e/);
  assert.match(suite, /pnpm run test:e2e:install/);
  assert.match(suite, /E2E_WORKERS: ["']1["']/);
  assert.match(suite, /ci-revision\.json/);
  assert.match(suite, /trap .*kill -TERM/);
  assert.match(suite, /trap 'exit 143' TERM/);
  assert.match(
    suite,
    /if: \$\{\{ always\(\) \}\}\n +uses: actions\/upload-artifact/,
  );
  assert.match(suite, /path: testing\/e2e\/\.artifacts\//);
  assert.match(suite, /retention-days: 7/);
  assert.match(suite, /rm -rf -- "\$E2E_TMPDIR" testing\/e2e\/\.artifacts/);

  const notify = job(blackBoxWorkflow, "notify");
  assert.match(notify, /runs-on: ubuntu-latest/);
  assert.match(
    notify,
    /permissions:\n      contents: read\n      issues: write/,
  );
  assert.match(
    notify,
    /if: \$\{\{ always\(\) && github\.ref == 'refs\/heads\/main' && \(inputs\.scenario \|\| ''\) == '' \}\}/,
  );
  assert.match(
    notify,
    /BLACK_BOX_REPORT_PATH: testing\/e2e\/\.artifacts\/web\/summary\.md/,
  );
  assert.match(notify, /node scripts\/black-box-failure-issue\.ts/);
});

test("the project's black box schedule calls the suite with the permissions of its notify job", (t) => {
  if (!existsSync(scheduleFile)) {
    t.skip("The project has no black box schedule.");
    return;
  }
  const schedule = readFileSync(scheduleFile, "utf8");
  const caller = job(schedule, "black-box");
  assert.match(caller, /uses: \.\/\.github\/workflows\/black-box-suite\.yml/);
  assert.match(
    caller,
    /permissions:\n      contents: read\n      issues: write/,
  );
  assert.match(caller, /scenario: \$\{\{ inputs\.scenario \|\| '' \}\}/);
  // The suite has the concurrency group. The same group in the caller would
  // make the run wait for itself.
  assert.doesNotMatch(schedule, /concurrency:/);
  assert.doesNotMatch(schedule, /pull_request_target|secrets\./);
});

test("black box coverage comment workflow separates read-only analysis from GitHub-hosted publishing", () => {
  const analyze = job(coverageWorkflow, "analyze");
  assert.match(analyze, /vars\.CI_RUNNER \|\| 'ubuntu-latest'/);
  assert.doesNotMatch(analyze, /\w+: write|pull_request_target|secrets\./);
  assert.match(
    analyze,
    /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
  );
  assert.match(
    analyze,
    /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/,
  );
  assert.match(
    analyze,
    /node trusted\/scripts\/check-black-box-coverage\.ts --root pr --json-out/,
  );

  const comment = job(coverageWorkflow, "comment");
  assert.match(comment, /runs-on: ubuntu-latest/);
  assert.doesNotMatch(
    comment,
    /CI_RUNNER|pull_request_target|secrets\.|ref:.*head\.sha/,
  );
  assert.match(comment, /pull-requests: write/);
  assert.match(
    comment,
    /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/,
  );
  assert.match(
    comment,
    /node scripts\/black-box-coverage-comment\.ts --report coverage-report\.json/,
  );
});

test("required aggregation never accepts missing evidence or an unintended skip on ready PRs", () => {
  const block = job(workflow, "passed");
  assert.match(block, /needs: \[plan, checks, scripts, tests, browser\]/);
  assert.match(
    block,
    /if: \$\{\{ always\(\) && !github\.event\.pull_request\.draft \}\}/,
  );
  for (const name of ["plan", "checks"]) {
    assert.ok(block.includes(`needs.${name}.result != 'success'`));
  }
  assert.match(block, /contains\(needs\.\*\.result, 'cancelled'\)/);
  assert.ok(
    block.includes(
      "!(needs.scripts.result == 'success' || (needs.scripts.result == 'skipped' && needs.plan.outputs.scripts-passed == 'true'))",
    ),
  );
  assert.ok(
    block.includes(
      "!(needs.tests.result == 'success' || (needs.tests.result == 'skipped' && needs.plan.outputs.passed == 'true'))",
    ),
  );
  assert.ok(
    block.includes(
      "!(needs.browser.result == 'success' || (needs.browser.result == 'skipped' && needs.plan.outputs.browser-passed == 'true' && needs.plan.outputs.live-start-passed == 'true'))",
    ),
  );
  assert.match(block, /exit 1/);
  assert.doesNotMatch(workflow, /test:merge|coverage:\n|test-results-/);
  assert.match(job(workflow, "browser"), /pnpm run test:browser --forbid-only/);
  assert.match(job(workflow, "checks"), /pnpm run ci:checks:fast/);
  assert.match(job(workflow, "scripts"), /pnpm run check:scripts/);
  assert.match(job(workflow, "tests"), /shard: \[1, 2, 3, 4, 5\]/);
});

test("focused historical and mutation proof has a secret-free remote invocation path", () => {
  const proof = readFileSync(
    new URL("../.github/workflows/e2e-proof.yml", import.meta.url),
    "utf8",
  );
  assert.match(proof, /workflow_dispatch:/);
  for (const input of [
    "base",
    "scenario",
    "assertion_line",
    "find",
    "replace",
  ]) {
    assert.match(
      proof,
      new RegExp(`      ${input}:\\n[\\s\\S]*?required: true`),
    );
  }
  assert.match(proof, /vars\.CI_RUNNER \|\| 'ubuntu-latest'/);
  assert.match(proof, /ref: \$\{\{ github.sha \}\}/);
  assert.match(proof, /persist-credentials: false/);
  assert.match(
    proof,
    /pnpm run test:e2e:proof --base "\$PROOF_BASE" --scenario "\$PROOF_SCENARIO" --assertion-line "\$PROOF_LINE"/,
  );
  assert.match(
    proof,
    /pnpm run test:e2e:mutate "\$PROOF_SCENARIO" --find "\$MUTATION_FIND" --replace "\$MUTATION_REPLACE"/,
  );
  assert.doesNotMatch(
    proof,
    /pull_request_target|secrets\.|\w+: write|run:.*\$\{\{ inputs\./,
  );
  assert.match(proof, /trap .*kill -TERM/);
  assert.match(proof, /retention-days: 7/);
  assert.match(proof, /if-no-files-found: error/);
  assert.match(proof, /rm -rf -- "\$E2E_TMPDIR"/);
});

test("E2E temporary paths use runner variables only after a runner starts", () => {
  const proof = readFileSync(
    new URL("../.github/workflows/e2e-proof.yml", import.meta.url),
    "utf8",
  );
  for (const source of [blackBoxWorkflow, proof]) {
    assert.doesNotMatch(source, /E2E_TMPDIR:.*\$\{\{\s*runner\./);
    assert.match(source, /E2E_TMPDIR="\$RUNNER_TEMP\/e2e-/);
    assert.match(
      source,
      /printf 'E2E_TMPDIR=%s\\n' "\$E2E_TMPDIR" >> "\$GITHUB_ENV"/,
    );
  }
});

// The step runs with a fake `gh` that applies the step's jq expressions to
// stored answers with the real jq, as gh does. A missing answer fails the
// call, as an error of GitHub does.
test("the plan blocks a browser cache skip if the newest browser result of the head failed or could not be read", (t) => {
  const block = job(workflow, "plan");
  const script = block
    .slice(block.indexOf("id: latest-browser"))
    .match(/run: \|\n((?: {10}.*\n|\n)+)/)?.[1]
    ?.replace(/^ {10}/gm, "");
  assert.ok(script, "The latest-browser step has no script.");
  const dir = mkdtempSync(path.join(os.tmpdir(), "browser-lookup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, "step.sh"), script);
  writeFileSync(
    path.join(dir, "gh"),
    `#!/bin/sh
case "$2" in
  *"/workflows/ci.yml/runs?"*) file="$ANSWERS/runs.json";;
  *"/jobs?"*) file="$ANSWERS/jobs-$(printf "%s" "$2" | sed -n "s|.*/runs/\\([0-9]*\\)/jobs.*|\\1|p").json";;
esac
[ -f "$file" ] || exit 1
jq -r "$4" "$file"
`,
  );
  chmodSync(path.join(dir, "gh"), 0o755);
  const head = "a".repeat(40);
  const name = `Browser tests and live start (${head})`;
  const lookup = (answers: Record<string, unknown>) => {
    const answerDir = mkdtempSync(path.join(dir, "answers-"));
    for (const [file, value] of Object.entries(answers)) {
      writeFileSync(path.join(answerDir, file), JSON.stringify(value));
    }
    const output = path.join(answerDir, "output");
    writeFileSync(output, "");
    const result = spawnSync("bash", [path.join(dir, "step.sh")], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${dir}${path.delimiter}${process.env.PATH}`,
        ANSWERS: answerDir,
        GITHUB_REPOSITORY: "acme/app",
        GITHUB_RUN_ID: "14",
        GITHUB_OUTPUT: output,
        HEAD_SHA: head,
        JOB: name,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, "utf8").trim();
  };
  const runs = { workflow_runs: [{ id: 14 }, { id: 12 }, { id: 11 }] };
  const jobs = (conclusion: string | null, jobName = name) => ({
    jobs: [{ name: jobName, conclusion }],
  });

  // The run of this event and a run that skipped the job do not decide.
  assert.equal(
    lookup({
      "runs.json": runs,
      "jobs-14.json": jobs("failure"),
      "jobs-12.json": jobs("skipped"),
      "jobs-11.json": jobs("success"),
    }),
    "blocked=false",
  );
  // A newer failure, such as a failed manual re-run, blocks the cache skip.
  assert.equal(
    lookup({
      "runs.json": runs,
      "jobs-12.json": jobs("failure"),
      "jobs-11.json": jobs("success"),
    }),
    "blocked=true",
  );
  // A job that still runs does not block an earlier pass.
  assert.equal(
    lookup({
      "runs.json": runs,
      "jobs-12.json": jobs(null),
      "jobs-11.json": jobs("success"),
    }),
    "blocked=false",
  );
  // A new head with no prior non-skipped browser run allows an input-hash skip.
  assert.equal(
    lookup({
      "runs.json": { workflow_runs: [{ id: 14 }] },
    }),
    "blocked=false",
  );
  // A failed API lookup fails closed and blocks the skip.
  assert.equal(
    lookup({ "runs.json": runs, "jobs-11.json": jobs("success") }),
    "blocked=true",
  );
  assert.equal(lookup({}), "blocked=true");
});

test("local CI check helpers match the shared ci-inputs module", () => {
  assert.equal(needsAppTests(["client/src/features/demo/ui/page.tsx"]), false);
  assert.equal(
    needsBrowserTests(["client/src/features/demo/ui/page.tsx"]),
    true,
  );
  assert.equal(needsLiveStart(["client/src/features/demo/ui/page.tsx"]), false);
  assert.equal(
    needsScriptTests(["client/src/features/demo/ui/page.tsx"]),
    false,
  );

  assert.equal(needsAppTests(["docs/agents/ci.md"]), false);
  assert.equal(needsBrowserTests(["docs/agents/ci.md"]), false);
  assert.equal(needsLiveStart(["docs/agents/ci.md"]), false);
  assert.equal(needsScriptTests(["docs/agents/ci.md"]), true);
});
