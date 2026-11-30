// `draft` runs merge, review, check, and report-local without requiring
// publication. The local review runs before the first push, because each push
// to a pull request starts CI, and CI costs money.
// `all` and `ship-all` require remote evidence for the already published HEAD.
// Only `ship` marks a draft ready, after explicit authority from the person.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  analyzeBlackBoxCoverage,
  COVERAGE_MANIFEST_PATH,
  formatBlackBoxCoverageSummary,
} from "./check-black-box-coverage.ts";
import { fail, git } from "./template-files.ts";

const root = process.cwd();
const command = (...args: string[]) => git({ root, args });
interface EvidenceResult {
  status: "passed";
  sourceHead: string;
  runId: number;
  runUrl: string;
}

interface CheckRecord {
  head: string;
  checks: {
    check?: { status: "passed" } | null;
    evidence?: EvidenceResult | null;
    review?: { status: "passed" } | null;
  };
}

const clean = () => {
  if (command("status", "--porcelain").stdout) {
    fail("Commit the changes first. The working tree is not clean.");
  }
};
const head = () => command("rev-parse", "HEAD").stdout;
const containsMain = () =>
  git({
    root,
    args: ["merge-base", "--is-ancestor", "origin/main", "HEAD"],
    allowFailure: true,
  }).status === 0;
const resolveMessage =
  "Resolve the files, run git add on them, then git commit --no-edit. Run the merge step again.";
function record<Name extends keyof CheckRecord["checks"]>(
  name: Name,
  result: CheckRecord["checks"][Name],
) {
  const file = command("rev-parse", "--git-path", "pr-ready.json").stdout;
  let value: CheckRecord = { head: head(), checks: {} };
  if (existsSync(file)) {
    const previous = JSON.parse(readFileSync(file, "utf8")) as CheckRecord;
    if (previous.head === value.head) {
      value = previous;
    }
  }
  value.checks[name] = result;
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
function run(args: string[]) {
  const result = spawnSync("pnpm", args, { stdio: "inherit" });
  if (result.error || result.status !== 0) {
    fail(`pnpm ${args.join(" ")} failed.`);
  }
}
function merge() {
  const branch = command("branch", "--show-current").stdout;
  if (!branch || branch === "main") {
    fail("Use a feature branch. HEAD must not be detached or on main.");
  }
  if (
    git({
      root,
      args: ["rev-parse", "-q", "--verify", "MERGE_HEAD"],
      allowFailure: true,
    }).status === 0
  ) {
    fail(resolveMessage);
  }
  clean();
  command("fetch", "origin", "main");
  if (containsMain()) {
    console.log("The branch has origin/main already.");
    return;
  }
  const result = git({
    root,
    args: ["merge", "--no-edit", "origin/main"],
    allowFailure: true,
  });
  if (result.status !== 0) {
    fail(
      `${result.stderr}\n${command("diff", "--name-only", "--diff-filter=U").stdout}\n${resolveMessage}`,
    );
  }
  console.log(result.stdout);
}
function check() {
  clean();
  // A failed run must not leave the pass of an earlier run in the record.
  record("check", null);
  run(["run", "check"]);
  record("check", { status: "passed" });
}
function evidence() {
  clean();
  record("evidence", null);
  const sourceHead = head();
  const { owner, name } = repository();
  const repo = `repos/${owner}/${name}`;
  const branch = encodeURIComponent(command("branch", "--show-current").stdout);
  const pull = publishedPull();
  if (pull.head.sha !== sourceHead) {
    fail(
      `Remote browser evidence stale: publish HEAD ${sourceHead} to the draft first.`,
    );
  }
  const { workflow_runs: runs } = github<{
    workflow_runs: {
      id: number;
      run_number: number;
      html_url: string;
      pull_requests: { number: number }[];
    }[];
  }>(
    `${repo}/actions/workflows/ci.yml/runs?event=pull_request&branch=${branch}&per_page=100`,
  );
  const latest = runs
    .filter((entry) =>
      entry.pull_requests.some((pr) => pr.number === pull.number),
    )
    .toSorted((left, right) => right.run_number - left.run_number)[0];
  if (!latest) {
    fail(
      `Remote browser evidence pending for ${sourceHead}: no PR CI run exists yet.`,
    );
  }
  const { jobs } = github<{
    jobs: { name: string; status: string; conclusion: string | null }[];
  }>(`${repo}/actions/runs/${latest.id}/jobs?filter=latest&per_page=100`);
  for (const label of ["Browser tests and live start"]) {
    const expected = `${label} (${sourceHead})`;
    const job = jobs.find((entry) => entry.name === expected);
    if (!job) {
      const stale = jobs.some((entry) => entry.name.startsWith(`${label} (`));
      fail(
        `Remote browser evidence ${stale ? "stale" : "pending"}: ${expected} is missing. ${latest.html_url}`,
      );
    }
    if (job.status !== "completed") {
      fail(
        `Remote browser evidence pending: ${expected} is ${job.status}. ${latest.html_url}`,
      );
    }
    if (job.conclusion !== "success") {
      fail(
        `Remote browser evidence failed or blocked: ${expected} is ${job.conclusion}. ${latest.html_url}`,
      );
    }
  }
  clean();
  if (head() !== sourceHead || publishedPull().head.sha !== sourceHead) {
    fail(
      "Remote browser evidence stale: the local or published head changed during verification.",
    );
  }
  record("evidence", {
    status: "passed",
    sourceHead,
    runId: latest.id,
    runUrl: latest.html_url,
  });
  console.log(
    `Remote browser evidence passed for source HEAD ${sourceHead}: ${latest.html_url}`,
  );
  const coverageWarning = blackBoxCoverageLine();
  if (coverageWarning.startsWith("\n- Warning:")) {
    console.warn(coverageWarning.slice(3));
  }
  warnOpenBlackBoxFailure(repo);
}
function warnOpenBlackBoxFailure(repo: string) {
  const result = spawnSync(
    "gh",
    [
      "api",
      "--method",
      "GET",
      `${repo}/issues?state=open&labels=black-box-failure&per_page=10`,
    ],
    { encoding: "utf8" },
  );
  if (result.error || result.status !== 0) {
    return;
  }
  try {
    const issues = JSON.parse(result.stdout) as {
      number: number;
      html_url: string;
    }[];
    if (issues.length > 0) {
      console.warn(
        `Warning: The scheduled black box suite is failing on main (${issues.map((issue) => `#${issue.number} ${issue.html_url}`).join(", ")}). Tell the person and offer to fix it.`,
      );
    }
  } catch {
    // Non-blocking advisory only.
  }
}
function blackBoxCoverageLine(): string {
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
function localRecord() {
  clean();
  if (!containsMain()) {
    fail("Run the merge step first. The branch does not contain origin/main.");
  }
  const file = command("rev-parse", "--git-path", "pr-ready.json").stdout;
  if (!existsSync(file)) {
    fail("Run check first. No check record exists.");
  }
  const value = JSON.parse(readFileSync(file, "utf8")) as CheckRecord;
  if (value.head !== head()) {
    fail("HEAD changed. Run check again.");
  }
  if (!value.checks.check) {
    fail("Run check first.");
  }
  return value;
}
function reportLocal() {
  if (!localRecord().checks.review) {
    fail("Run the review step first. It has no pass for this commit.");
  }
  console.log(
    `Checks at ${head().slice(0, 12)}, after a merge of origin/main (${command("rev-parse", "origin/main").stdout.slice(0, 12)}):\n- \`pnpm run review:local\`: passed\n- \`pnpm run check\`: passed${blackBoxCoverageLine()}\n- Remote browser verification: pending. Publish this head as a draft, then run \`pnpm run pr:ready evidence\`. This report does not authorize readiness.`,
  );
}
function report() {
  localRecord();
  evidence();
  console.log(
    `Checks and remote browser evidence passed at source HEAD ${head()}.${blackBoxCoverageLine()}`,
  );
}
function review() {
  clean();
  record("review", null);
  const result = spawnSync("pnpm", ["run", "review:local"], {
    stdio: "inherit",
  });
  if (result.status === 1) {
    fail(
      "The local review has open findings. Fix them, commit, and run the step again.",
    );
  } else if (result.status !== 0) {
    fail(
      "The local review did not finish. Read its output, then run the step again.",
    );
  }
  record("review", { status: "passed" });
}
// The remote URL is read from the config, because `git remote get-url`
// applies insteadOf rules and can return a URL that is not on GitHub.
function repository() {
  const url = command("config", "--get", "remote.origin.url").stdout;
  const match = url.match(
    /^(?:git@github\.com:|https:\/\/github\.com\/)([^/]+)\/([^/]+?)(?:\.git)?$/,
  );
  if (!match) {
    fail(`The origin remote is not a GitHub repository: ${url}`);
  }
  return { owner: match[1]!, name: match[2]! };
}
function github<Result>(endpoint: string): Result {
  const result = spawnSync("gh", ["api", "--method", "GET", endpoint], {
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    fail(
      `Remote browser evidence blocked: authenticated gh read failed. ${result.error?.message ?? result.stderr}`,
    );
  }
  try {
    return JSON.parse(result.stdout) as Result;
  } catch {
    fail("Remote browser evidence blocked: gh returned invalid JSON.");
  }
}
function publishedPull() {
  const { owner, name } = repository();
  const branch = command("branch", "--show-current").stdout;
  if (!branch || branch === "main") {
    fail("Use a feature branch. HEAD must not be detached or on main.");
  }
  const [pull] = github<
    {
      number: number;
      draft: boolean;
      html_url: string;
      head: { sha: string };
    }[]
  >(
    `repos/${owner}/${name}/pulls?head=${owner}:${encodeURIComponent(branch)}&state=open`,
  );
  if (!pull) {
    fail(
      "Remote browser evidence pending: publish an open draft pull request first.",
    );
  }
  return pull;
}
function ship() {
  clean();
  const branch = command("branch", "--show-current").stdout;
  if (!branch || branch === "main") {
    fail("Use a feature branch. HEAD must not be detached or on main.");
  }
  if (!containsMain()) {
    fail("Run the merge step first. The branch does not contain origin/main.");
  }
  const file = command("rev-parse", "--git-path", "pr-ready.json").stdout;
  if (!existsSync(file)) {
    fail("Run the review, check, and evidence steps first. No record exists.");
  }
  const value = JSON.parse(readFileSync(file, "utf8")) as CheckRecord;
  if (value.head !== head()) {
    fail("HEAD changed. Run the review, check, and evidence steps again.");
  }
  for (const name of ["review", "check", "evidence"] as const) {
    if (!value.checks[name]) {
      fail(`Run the ${name} step first. It has no pass for this commit.`);
    }
  }
  const { owner, name } = repository();
  evidence();
  const pull = publishedPull();
  // A full ref, with no -u, so that push.default cannot send the commits to
  // another branch.
  const pushed = spawnSync(
    "git",
    ["push", "origin", `HEAD:refs/heads/${branch}`],
    { stdio: "inherit" },
  );
  if (pushed.error || pushed.status !== 0) {
    fail("The push failed. Read its output, then run the step again.");
  }
  evidence();
  if (pull.draft) {
    const ready = spawnSync(
      "gh",
      ["pr", "ready", String(pull.number), "--repo", `${owner}/${name}`],
      { stdio: "inherit" },
    );
    if (ready.error || ready.status !== 0) {
      fail("gh could not mark the pull request ready. Run the step again.");
    }
  }
  console.log(pull.html_url);
}
const steps: Record<string, () => void> = { merge, check, evidence, report };
const others: Record<string, () => void> = {
  browser: evidence,
  "report-local": reportLocal,
  draft: () =>
    [merge, review, check, reportLocal].forEach((runStep) => runStep()),
  review,
  ship,
  "ship-all": () =>
    [merge, review, check, evidence, report, ship].forEach((runStep) =>
      runStep(),
    ),
};
const step = process.argv[2] ?? "all";
if (step === "all") {
  Object.values(steps).forEach((runStep) => runStep());
} else if (steps[step] ?? others[step]) {
  (steps[step] ?? others[step])?.();
} else {
  fail(
    "Use draft, report-local, merge, check, evidence, browser, report, all, review, ship, or ship-all.",
  );
}
