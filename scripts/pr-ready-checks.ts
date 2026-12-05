import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LocalApproval } from "./agent-review-local-pass.ts";
import {
  analyzeBlackBoxCoverage,
  COVERAGE_MANIFEST_PATH,
  formatBlackBoxCoverageSummary,
} from "./check-black-box-coverage.ts";
import {
  computeRepoInputHashes,
  loadProjectCiInputs,
  matchesJobInput,
  type CiInputHashes,
  type CiJobName,
  type ProjectCiInputs,
} from "./ci-inputs.ts";
import { fail, git } from "./template-files.ts";

export type PassedInputs = Partial<CiInputHashes>;

export interface EvidenceResult {
  status: "passed";
  sourceHead: string;
  runId: number;
  runUrl: string;
}

// `pull` and `text` are the pull request and the hash of its title and
// description that the local review checked. They are null when the branch
// had no open pull request.
export interface ReviewResult {
  status: "passed";
  pull?: number | null;
  text?: string | null;
  base?: string;
  approved?: LocalApproval[];
}

export interface CheckRecord {
  head: string;
  checks: {
    check?: {
      status: "passed";
      commands?: string[];
      skipped?: string[];
    } | null;
    evidence?: EvidenceResult | null;
    review?: ReviewResult | null;
  };
  passedInputs?: PassedInputs;
}

export function readSavedRecord(file: string): CheckRecord | undefined {
  if (!existsSync(file)) {
    return undefined;
  }
  return JSON.parse(readFileSync(file, "utf8")) as CheckRecord;
}

export function writeSavedRecord<Name extends keyof CheckRecord["checks"]>({
  file,
  head,
  name,
  result,
  passedInputs,
}: {
  file: string;
  head: string;
  name: Name;
  result: CheckRecord["checks"][Name];
  passedInputs?: PassedInputs;
}) {
  const saved = readSavedRecord(file);
  const base: CheckRecord =
    saved?.head === head
      ? saved
      : {
          head,
          checks: {},
          ...(saved?.passedInputs ? { passedInputs: saved.passedInputs } : {}),
        };
  base.checks[name] = result;
  if (passedInputs !== undefined) {
    base.passedInputs = passedInputs;
  }
  writeFileSync(file, JSON.stringify(base, null, 2) + "\n");
}

export interface PlannedCommand {
  args: string[];
  job?: CiJobName;
}

export interface SkippedJob {
  job: CiJobName;
  command: string;
}

export interface LocalCiPlan {
  hashes: CiInputHashes;
  commands: PlannedCommand[];
  skipped: SkippedJob[];
}

export function needsAppTests(
  changedFiles: readonly string[],
  project: ProjectCiInputs = {},
): boolean {
  return changedFiles.some((file) =>
    matchesJobInput("appTests", file, project),
  );
}

export function needsScriptTests(
  changedFiles: readonly string[],
  project: ProjectCiInputs = {},
): boolean {
  return changedFiles.some((file) =>
    matchesJobInput("scriptTests", file, project),
  );
}

export function needsBrowserTests(
  changedFiles: readonly string[],
  project: ProjectCiInputs = {},
): boolean {
  return changedFiles.some((file) => matchesJobInput("browser", file, project));
}

export function needsLiveStart(
  changedFiles: readonly string[],
  project: ProjectCiInputs = {},
): boolean {
  return changedFiles.some((file) =>
    matchesJobInput("liveStart", file, project),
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

export function hasProjectLocalCiScript(root: string): boolean {
  const packageFile = path.join(root, "package.json");
  if (!existsSync(packageFile)) {
    return false;
  }
  const parsed = JSON.parse(readFileSync(packageFile, "utf8")) as {
    scripts?: Record<string, unknown>;
  };
  return typeof parsed.scripts?.["ci:local:project"] === "string";
}

export function runLocalCiCheck({
  root,
  reusable,
  runPnpm,
  onProgress,
}: {
  root: string;
  reusable: PassedInputs;
  runPnpm: (args: string[]) => void;
  onProgress: (passedInputs: PassedInputs) => void;
}): { commands: string[]; skipped: string[]; passedInputs: PassedInputs } {
  const plan = planLocalCi({ root, passedInputs: reusable });
  for (const skipped of plan.skipped) {
    console.log(
      `Skipping ${skipped.command} (unchanged ${skipped.job} inputs).`,
    );
  }
  const passedInputs: PassedInputs = { ...reusable };
  for (const step of plan.commands) {
    if (step.job) {
      delete passedInputs[step.job];
      onProgress(passedInputs);
    }
    runPnpm(step.args);
    if (step.job) {
      passedInputs[step.job] = plan.hashes[step.job];
      onProgress(passedInputs);
    }
  }
  return {
    commands: plan.commands.map((step) => `pnpm ${step.args.join(" ")}`),
    skipped: plan.skipped.map((entry) => entry.command),
    passedInputs,
  };
}

function baseInputHashes(root: string): CiInputHashes | undefined {
  const check = git({
    root,
    args: ["rev-parse", "-q", "--verify", "origin/main^{tree}"],
    allowFailure: true,
  });
  if (check.status !== 0) {
    return undefined;
  }
  return computeRepoInputHashes(root, "origin/main");
}

export function planLocalCi({
  root,
  passedInputs,
}: {
  root: string;
  passedInputs?: PassedInputs;
}): LocalCiPlan {
  const hashes = computeRepoInputHashes(root);
  const baseHashes = baseInputHashes(root);
  const skippedJob = (job: CiJobName) =>
    hashes[job] === baseHashes?.[job] || hashes[job] === passedInputs?.[job];

  const commands: PlannedCommand[] = [];
  const skipped: SkippedJob[] = [];

  if (skippedJob("scriptTests")) {
    commands.push({ args: ["run", "ci:checks:fast"] });
    skipped.push({ job: "scriptTests", command: "pnpm run check:scripts" });
  } else {
    commands.push({ args: ["run", "ci:checks"], job: "scriptTests" });
  }

  if (skippedJob("appTests")) {
    skipped.push({ job: "appTests", command: "pnpm run test:app" });
  } else {
    commands.push({ args: ["run", "test:app"], job: "appTests" });
  }

  if (skippedJob("browser")) {
    skipped.push({
      job: "browser",
      command: "pnpm run test:browser --forbid-only",
    });
  } else {
    commands.push({
      args: ["run", "test:browser", "--forbid-only"],
      job: "browser",
    });
  }

  if (skippedJob("liveStart")) {
    skipped.push({ job: "liveStart", command: "pnpm run test:live-start" });
  } else {
    commands.push({ args: ["run", "test:live-start"], job: "liveStart" });
  }

  if (hasProjectLocalCiScript(root)) {
    commands.push({ args: ["run", "ci:local:project"] });
  }

  return { hashes, commands, skipped };
}

export function localCiCommands({
  root,
  changedFiles,
}: {
  root: string;
  changedFiles: readonly string[] | undefined;
}): string[][] {
  const project = loadProjectCiInputs(root);
  const runScripts =
    changedFiles === undefined || needsScriptTests(changedFiles, project);
  const runAppTests =
    changedFiles === undefined || needsAppTests(changedFiles, project);
  const runBrowser =
    changedFiles === undefined || needsBrowserTests(changedFiles, project);
  const runLiveStart =
    changedFiles === undefined || needsLiveStart(changedFiles, project);
  const commands: string[][] = [
    ["run", runScripts ? "ci:checks" : "ci:checks:fast"],
  ];
  if (runAppTests) {
    commands.push(["run", "test:app"]);
  }
  if (runBrowser) {
    commands.push(["run", "test:browser", "--forbid-only"]);
  }
  if (runLiveStart) {
    commands.push(["run", "test:live-start"]);
  }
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
