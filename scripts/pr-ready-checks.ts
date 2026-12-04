import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  analyzeBlackBoxCoverage,
  COVERAGE_MANIFEST_PATH,
  formatBlackBoxCoverageSummary,
} from "./check-black-box-coverage.ts";
import { fail, git } from "./template-files.ts";

// Mirrors the `key` filter in `.github/workflows/ci.yml`: Markdown outside
// `client`, `server`, and `common` does not invalidate the app test shards.
const APP_TESTS_EXCLUDED_PATTERN = /\.md$/;
const APP_TESTS_INCLUDED_ROOTS = /^(client|server|common)\//;

// Mirrors the `scripts-key` filter in `.github/workflows/ci.yml`: feature
// source and E2E scenario files do not invalidate `Script tests`, except core
// server files, client test helpers, and coss CSS sources.
const SCRIPT_TESTS_EXCLUDED_PATTERNS = [
  /^(client|server|common)\/src\//,
  /^testing\/e2e\/(scenarios|page-objects|mobile)\//,
] as const;
const SCRIPT_TESTS_FORCE_INCLUDE_PATTERNS = [
  /^client\/src\/features\/core\/(ui\/(coss\/|coss\.css$)|tests\/)/,
  /^server\/src\/features\/core\//,
] as const;

export function needsAppTests(changedFiles: readonly string[]): boolean {
  return changedFiles.some(
    (file) =>
      !APP_TESTS_EXCLUDED_PATTERN.test(file) ||
      APP_TESTS_INCLUDED_ROOTS.test(file),
  );
}

export function needsScriptTests(changedFiles: readonly string[]): boolean {
  return changedFiles.some(
    (file) =>
      SCRIPT_TESTS_EXCLUDED_PATTERNS.every((pattern) => !pattern.test(file)) ||
      SCRIPT_TESTS_FORCE_INCLUDE_PATTERNS.some((pattern) => pattern.test(file)),
  );
}

export function changedFilesFromMain(root: string): string[] | undefined {
  const result = git({
    root,
    args: ["diff", "--name-only", "--no-renames", "origin/main...HEAD"],
    allowFailure: true,
  });
  if (result.status !== 0) {
    return undefined;
  }
  return result.stdout.split("\n").filter(Boolean);
}

function hasProjectLocalCiScript(root: string): boolean {
  const packageFile = path.join(root, "package.json");
  if (!existsSync(packageFile)) {
    return false;
  }
  const parsed = JSON.parse(readFileSync(packageFile, "utf8")) as {
    scripts?: Record<string, unknown>;
  };
  return typeof parsed.scripts?.["ci:local:project"] === "string";
}

export function localCiCommands({
  root,
  changedFiles,
}: {
  root: string;
  changedFiles: readonly string[] | undefined;
}): string[][] {
  const runScripts =
    changedFiles === undefined || needsScriptTests(changedFiles);
  const runAppTests = changedFiles === undefined || needsAppTests(changedFiles);
  const commands: string[][] = [
    ["run", runScripts ? "ci:checks" : "ci:checks:fast"],
  ];
  if (runAppTests) {
    commands.push(["run", "test:app"]);
  }
  commands.push(["run", "test:browser", "--forbid-only"]);
  commands.push(["run", "test:live-start"]);
  if (hasProjectLocalCiScript(root)) {
    commands.push(["run", "ci:local:project"]);
  }
  return commands;
}

const sleepSync = (ms: number) => {
  if (ms > 0) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }
};

function getJson<Result>(endpoint: string): Result | undefined {
  const result = spawnSync("gh", ["api", "--method", "GET", endpoint], {
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    return undefined;
  }
  try {
    return JSON.parse(result.stdout) as Result;
  } catch {
    return undefined;
  }
}

// Marking a draft ready right after `git push` can race GitHub's async
// `synchronize` handling, causing GitHub to drop `ready_for_review` and leave
// all checks `skipped` from the draft push.
export function waitForDraftPush({
  repo,
  pullsRoute,
  sourceHead,
  timeoutMs = Number(process.env.PR_READY_SYNC_TIMEOUT_MS ?? 30_000),
  pollMs = Number(process.env.PR_READY_SYNC_POLL_MS ?? 1_000),
}: {
  repo: string;
  pullsRoute: string;
  sourceHead: string;
  timeoutMs?: number;
  pollMs?: number;
}) {
  const deadline = Date.now() + timeoutMs;
  let headSynced = false;
  while (true) {
    if (!headSynced) {
      const pulls = getJson<{ head: { sha: string } }[]>(pullsRoute);
      headSynced = pulls?.[0]?.head.sha === sourceHead;
    }
    if (headSynced) {
      const runs = getJson<{ workflow_runs: { status: string }[] }>(
        `${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${sourceHead}&per_page=10`,
      );
      if (runs?.workflow_runs.some((entry) => entry.status === "completed")) {
        return;
      }
    }
    if (Date.now() >= deadline) {
      if (!headSynced) {
        fail(
          `GitHub did not update the pull request head to ${sourceHead} in time. Run the ship step again.`,
        );
      }
      console.warn(
        `Warning: Draft CI synchronize run for ${sourceHead} did not finish within ${timeoutMs} ms; marking ready anyway.`,
      );
      return;
    }
    sleepSync(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
}

export function warnOpenBlackBoxFailure(repo: string) {
  const issues = getJson<{ number: number; html_url: string }[]>(
    `${repo}/issues?state=open&labels=black-box-failure&per_page=10`,
  );
  if (issues && issues.length > 0) {
    console.warn(
      `Warning: The scheduled black box suite is failing on main (${issues.map((issue) => `#${issue.number} ${issue.html_url}`).join(", ")}). Tell the person and offer to fix it.`,
    );
  }
}

export function blackBoxCoverageLine(root: string): string {
  if (!existsSync(path.join(root, COVERAGE_MANIFEST_PATH))) {
    return "";
  }
  const coverage = analyzeBlackBoxCoverage(root);
  if (coverage.errors.length > 0) {
    return "";
  }
  const summary = formatBlackBoxCoverageSummary(coverage);
  return coverage.hasWarnings ? `\n- Warning: ${summary}` : `\n- ${summary}`;
}
