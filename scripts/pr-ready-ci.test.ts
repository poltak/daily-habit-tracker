import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);
const job = (name: string): string => {
  const match = workflow.match(
    new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)`),
  );
  assert.ok(match, `Missing ${name} job`);
  return match[1]!;
};

test("draft events run source-head E2E and browser evidence without a plan or dispatch", () => {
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
  for (const name of ["e2e", "browser"]) {
    const block = job(name);
    const settings = block.slice(0, block.indexOf("    steps:"));
    assert.doesNotMatch(settings, /\bif:|\bneeds:/);
    assert.match(settings, /vars\.CI_RUNNER \|\| 'ubuntu-latest'/);
    assert.match(
      block,
      /ref: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/,
    );
    assert.match(block, /persist-credentials: false/);
  }
  assert.match(
    job("e2e"),
    /name: E2E evidence \(\$\{\{ github\.event\.pull_request\.head\.sha/,
  );
  assert.match(
    job("browser"),
    /name: Browser tests and live start \(\$\{\{ github\.event\.pull_request\.head\.sha/,
  );
});

test("E2E preserves failed-run artifacts and cancellation cleanup", () => {
  const block = job("e2e");
  assert.match(block, /pnpm run test:e2e/);
  assert.match(block, /pnpm run test:e2e:install/);
  assert.match(block, /E2E_WORKERS: ["']1["']/);
  assert.match(block, /ci-revision\.json/);
  assert.match(block, /trap .*kill -TERM/);
  assert.match(block, /trap 'exit 143' TERM/);
  assert.match(
    block,
    /if: \$\{\{ always\(\) \}\}\n +uses: actions\/upload-artifact/,
  );
  assert.match(block, /path: testing\/e2e\/\.artifacts\//);
  assert.match(block, /retention-days: 7/);
  assert.match(block, /rm -rf -- "\$E2E_TMPDIR" testing\/e2e\/\.artifacts/);
});

test("required aggregation never accepts missing evidence or a draft skip", () => {
  const block = job("passed");
  assert.match(block, /needs: \[plan, checks, tests, browser, e2e\]/);
  assert.match(block, /if: \$\{\{ always\(\) \}\}/);
  for (const name of ["plan", "checks", "browser", "e2e"]) {
    assert.ok(block.includes(`needs.${name}.result != 'success'`));
  }
  assert.match(block, /contains\(needs\.\*\.result, 'cancelled'\)/);
  assert.match(block, /contains\(needs\.\*\.result, 'skipped'\)/);
  assert.match(block, /exit 1/);
  assert.doesNotMatch(workflow, /test:merge|coverage:\n|test-results-/);
  assert.match(job("browser"), /pnpm run test:browser --forbid-only/);
});
