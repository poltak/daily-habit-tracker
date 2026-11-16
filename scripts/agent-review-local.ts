// `pnpm run review:local` runs the review of the "Agent review" workflow on
// this machine, for the current branch. It uses the prompt, the schema, the
// models, and the judging code of CI, and it posts nothing to GitHub. CI stays
// the final check. docs/agents/agent-review.md describes it.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { root } from "./agent-review-constants.ts";
import { modelResult } from "./agent-review-findings.ts";
import { judgeReview } from "./agent-review-judge.ts";
import { policies } from "./agent-review-rules.ts";
import {
  git,
  kindOf,
  pack,
  rangeOf,
  readPages,
} from "./agent-review-shared.ts";
import type {
  EarlierReview,
  Issue,
  ReviewEvent,
  ReviewRecord,
  ReviewState,
} from "./agent-review-types.ts";
import { isOpen, isOpenFinding } from "./agent-review-view.ts";

const WORKFLOW_FILE = ".github/workflows/agent-review.yml";
const MODEL_VARIABLES = [
  "CLAUDE_MODEL",
  "CLAUDE_EFFORT",
  "CODEX_MODEL",
  "CODEX_EFFORT",
] as const;

interface LocalState extends ReviewState {
  head: string;
  base?: string | undefined;
  reviewed?: string | undefined;
  descriptionHash: string;
  fullBase?: string | undefined;
  passedHead?: string | undefined;
}

interface PullInfo {
  number: number;
  title: string;
  body: string | null;
  base: { ref: string };
  user: { login: string };
}

class Refusal extends Error {}

const hashOf = (title: string, body: string): string =>
  createHash("sha256")
    .update(JSON.stringify([title, body]))
    .digest("hex");

/** Reads the `env:` block of the workflow, so that CI and this run agree. */
function workflowSettings(): Record<(typeof MODEL_VARIABLES)[number], string> {
  const lines = readFileSync(path.join(root, WORKFLOW_FILE), "utf8").split(
    "\n",
  );
  const start = lines.indexOf("env:");
  const values = new Map<string, string>();
  for (const line of start === -1 ? [] : lines.slice(start + 1)) {
    if (line.trim() !== "" && !line.startsWith(" ")) {
      break;
    }
    const match = line.match(/^ +([A-Z_]+): *(.+?) *$/);
    if (match?.[1] && match[2]) {
      values.set(match[1], match[2].replace(/^(["'])(.*)\1$/, "$2"));
    }
  }
  const settings = {} as Record<(typeof MODEL_VARIABLES)[number], string>;
  for (const name of MODEL_VARIABLES) {
    const value = values.get(name);
    if (!value) {
      throw new Refusal(`The env block of ${WORKFLOW_FILE} has no ${name}.`);
    }
    settings[name] = value;
  }
  return settings;
}

function repositoryName(): string {
  // `git remote get-url` applies `insteadOf` rewrites, which hide the host.
  const url = git("config", "--get", "remote.origin.url");
  const match = url.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/);
  if (!match) {
    throw new Refusal(`The origin remote "${url}" is not a GitHub URL.`);
  }
  return `${match[1]}/${match[2]}`;
}

function stateFile(branch: string): string {
  const directory = path.join(
    git("rev-parse", "--absolute-git-dir"),
    "agent-review-local",
  );
  return path.join(directory, `${branch.replaceAll("/", "__")}.json`);
}

function readState(file: string): LocalState | undefined {
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as LocalState)
    : undefined;
}

function runModel({
  name,
  directory,
  environment,
}: {
  name: "claude" | "codex";
  directory: string;
  environment: NodeJS.ProcessEnv;
}): Promise<{ code: number | null; outputs: Record<string, string> }> {
  const outputFile = path.join(directory, `${name}-output.txt`);
  writeFileSync(outputFile, "");
  const child = spawn(process.execPath, ["scripts/agent-review.ts", name], {
    cwd: root,
    env: { ...environment, GITHUB_OUTPUT: outputFile },
  });
  const print = (stream: NodeJS.ReadableStream) => {
    let rest = "";
    stream.on("data", (chunk: Buffer) => {
      const lines = (rest + chunk.toString()).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        console.log(`[${name}] ${line}`);
      }
    });
    stream.on("end", () => rest && console.log(`[${name}] ${rest}`));
  };
  print(child.stdout);
  print(child.stderr);
  return new Promise((resolve) => {
    child.on("close", (code) => {
      const outputs: Record<string, string> = {};
      for (const line of readFileSync(outputFile, "utf8").split("\n")) {
        const at = line.indexOf("=");
        if (at > 0) {
          outputs[line.slice(0, at)] = line.slice(at + 1);
        }
      }
      resolve({ code, outputs });
    });
  });
}

function printIssue(issue: Issue): void {
  const resolution =
    kindOf(issue) === "N"
      ? "nonblocking"
      : (policies.get(issue.rule ?? "") ?? "fix-required");
  console.log(
    [
      "",
      `${issue.id} ${issue.rule ?? "note"} (${resolution}) at ${issue.file}:${issue.line}`,
      `  Quote: ${issue.quote.replace(/\s+/g, " ").trim()}`,
      `  ${issue.explanation}`,
      `  Found by: ${issue.models.join(", ")}`,
    ].join("\n"),
  );
}

async function review(): Promise<number> {
  const args = process.argv.slice(2).filter((argument) => argument !== "--");
  if (args.length > 1 || (args[0] !== undefined && args[0] !== "--full")) {
    console.log("Usage: pnpm run review:local [--full]");
    return 2;
  }
  const full = args[0] === "--full";
  if (git("status", "--porcelain", "--", ".", ":!.agent-review") !== "") {
    console.log(
      "The working tree has changes. The review reads the committed head, so commit first.",
    );
    return 2;
  }
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (branch === "HEAD") {
    throw new Refusal("The checkout has no branch. Switch to a branch first.");
  }
  const repository = repositoryName();
  const owner = repository.split("/")[0] ?? "";
  const [pull] = readPages<PullInfo[]>(
    `repos/${repository}/pulls?head=${owner}:${encodeURIComponent(branch)}&state=open`,
  ).flat();
  if (!pull) {
    console.log(
      "No open pull request has this branch, so the review cannot check the rules about the description until a pull request exists.",
    );
  }
  const title = pull?.title ?? git("log", "-1", "--format=%s");
  const body = pull?.body ?? "";
  const baseRef = pull?.base.ref ?? "main";
  git("fetch", "origin", baseRef);
  const baseSha = git("rev-parse", `origin/${baseRef}`);
  const head = git("rev-parse", "HEAD");

  const file = stateFile(branch);
  const saved = readState(file);
  const earlier: EarlierReview | undefined = saved && {
    head: saved.head,
    comment: 0,
    master: false,
    issues: saved.issues,
    // Without `reviewed` and `base`, `scopeOf()` reads each change.
    reviewed: full ? undefined : saved.reviewed,
    base: full ? undefined : saved.base,
  };
  const descriptionHash = hashOf(title, body);
  // A full pass stays valid for later passing runs on the same merge base, so
  // a new commit needs no second read of each change. A new title, description,
  // or merge base needs a new review.
  if (
    full &&
    saved?.fullBase === git("merge-base", baseSha, head) &&
    saved.passedHead === head &&
    saved.descriptionHash === descriptionHash
  ) {
    console.log(
      `A full review already passed at ${saved.fullBase.slice(0, 12)}, and each later commit passed the review.`,
    );
    return 0;
  }
  const settings = workflowSettings();
  if (full) {
    console.log("A full review, because --full was given.");
  }

  const directory = mkdtempSync(path.join(os.tmpdir(), "agent-review-local-"));
  const event: ReviewEvent = {
    action:
      saved && saved.descriptionHash !== descriptionHash
        ? "edited"
        : "synchronize",
    repository: { full_name: repository },
    pull_request: {
      number: pull?.number ?? 0,
      title,
      body,
      draft: false,
      user: { login: pull?.user.login ?? "" },
      labels: [],
      base: { sha: baseSha },
      head: { sha: head },
    },
  };
  const eventFile = path.join(directory, "event.json");
  writeFileSync(eventFile, JSON.stringify(event));
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    ...settings,
    AGENT_REVIEW_LOCAL: "1",
    GITHUB_EVENT_PATH: eventFile,
    EARLIER_REVIEW: earlier ? pack(earlier) : "",
  };
  const [claude, codex] = await Promise.all(
    (["claude", "codex"] as const).map((name) =>
      runModel({ name, directory, environment }),
    ),
  );
  const job = (run: typeof claude) =>
    JSON.stringify({
      result: run?.code === 0 ? "success" : "failure",
      outputs: run?.outputs ?? {},
    });
  const models = [
    modelResult({
      name: "Claude",
      model: `${settings.CLAUDE_MODEL}, ${settings.CLAUDE_EFFORT}`,
      job: job(claude),
    }),
    modelResult({
      name: "Codex",
      model: `${settings.CODEX_MODEL}, ${settings.CODEX_EFFORT}`,
      job: job(codex),
    }),
  ];

  const state: ReviewState = {
    issues: saved?.issues ?? [],
    reviews: saved?.reviews ?? [],
  };
  const number = state.reviews.length + 1;
  const range = rangeOf(event);
  const { issues, changes, blockers, read, scope } = judgeReview({
    models,
    range,
    earlier,
    state,
    accepted: new Map(),
    review: number,
    head,
    event,
  });
  const record: ReviewRecord = {
    number,
    head,
    from: scope.from === scope.base ? undefined : scope.from,
    added: changes.added.length,
    addressed: changes.fixed.length + changes.accepted.length,
    open: issues.filter(isOpen).length,
  };
  const failed = models.filter((model) => model.state === "failed");
  const passed = failed.length === 0 && blockers === 0;
  const next: LocalState = {
    head,
    base: read.base,
    reviewed: read.reviewed,
    issues,
    reviews: [...state.reviews, record],
    // A failed model keeps the earlier `reviewed`, so the next run must still
    // see the new description as an edit and read each change again.
    descriptionHash:
      failed.length > 0 && saved ? saved.descriptionHash : descriptionHash,
    passedHead: passed ? head : undefined,
    fullBase: !passed
      ? undefined
      : scope.from === scope.base
        ? range.base
        : saved?.fullBase === range.base
          ? saved.fullBase
          : undefined,
  };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2));

  const openFindings = issues.filter(isOpenFinding);
  const openNotes = issues.filter(
    (issue) => isOpen(issue) && kindOf(issue) === "N",
  );
  console.log("\nResult of the local review");
  for (const model of failed) {
    console.log(`\n${model.name} failed: ${model.message}`);
  }
  openFindings.forEach(printIssue);
  openNotes.forEach(printIssue);
  for (const issue of changes.fixed) {
    console.log(`\n${issue.id} is fixed: ${issue.reason}`);
  }
  console.log(
    `\n${openFindings.length} open findings, ${openNotes.length} open notes, ${changes.fixed.length} fixed issues. The models looked for new problems in ${scope.from === scope.base ? "each change" : `the changes after ${scope.from}`}.`,
  );
  // A failed model did not read the changes, so a result with no finding
  // is not a pass.
  if (failed.length > 0) {
    return 2;
  }
  return blockers > 0 ? 1 : 0;
}

try {
  process.exitCode = await review();
} catch (error) {
  console.log(
    error instanceof Refusal
      ? error.message
      : `The local review stopped: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 2;
}
