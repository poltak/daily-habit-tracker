import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { pullTextHash } from "./agent-review-local-pass.ts";
import {
  COMMENTS,
  OVERRIDE,
  POSTED,
  REPOSITORY,
  argAfter,
  bot,
  boxes,
  commitAll,
  editsAnswer,
  finding,
  git,
  issue,
  masterComment,
  repoRoot,
  repository,
  versions,
  type Call,
  type Repo,
} from "./agent-review-fixtures.ts";

const WORKFLOW = ".github/workflows/agent-review.yml";
const PULLS = `GET repos/${REPOSITORY}/pulls?head=acme:feature-test&state=open`;
const LOGIN = '{"tokens":{"refresh_token":"developer"}}';

interface Setup extends Repo {
  codexHome: string;
}

/** A repository on a branch, with an origin that `git fetch` can read. */
async function localRepository(context: TestContext): Promise<Setup> {
  const repo = await repository(context);
  const { directory } = repo;
  const scratch = await mkdtemp(path.join(os.tmpdir(), "agent-review-local-"));
  context.after(() => rm(scratch, { recursive: true, force: true }));
  const codexHome = path.join(scratch, "codex");
  await mkdir(codexHome);
  await writeFile(path.join(codexHome, "auth.json"), LOGIN);

  await mkdir(path.join(directory, ".github/workflows"), { recursive: true });
  await mkdir(path.join(directory, "src"));
  await cp(path.join(repoRoot, WORKFLOW), path.join(directory, WORKFLOW));
  // The base has the document that the head of the fixture adds, so that no
  // script finding about a new document is open.
  const base = repo.head;
  const head = commitAll(directory, "Add the workflow");
  const remote = path.join(scratch, "origin.git");
  git(scratch, "init", "--bare", "--quiet", remote);
  git(directory, "push", "--quiet", remote, `${base}:refs/heads/main`);
  git(
    directory,
    "remote",
    "add",
    "origin",
    `https://github.com/${REPOSITORY}.git`,
  );
  git(
    directory,
    "config",
    `url.${remote}.insteadOf`,
    `https://github.com/${REPOSITORY}.git`,
  );
  git(directory, "branch", "-M", "feature-test");
  return { directory, base, head, codexHome };
}

interface Review {
  status: number | null;
  output: string;
  calls: Call[];
}

const pullAnswer = (body = "The plan of the work.") => [
  {
    number: 7,
    title: "Add the plan",
    body,
    base: { ref: "main" },
    user: { login: "contributor" },
  },
];

async function localReview({
  repo,
  body,
  claude = { findings: [] },
  codex = { findings: [] },
  env = {},
  args = [],
  answers = {},
}: {
  repo: Setup;
  args?: string[];
  body?: string;
  claude?: Record<string, unknown>;
  codex?: Record<string, unknown>;
  env?: Record<string, string>;
  answers?: Record<string, unknown>;
}): Promise<Review> {
  const { directory } = repo;
  await writeFile(
    path.join(directory, "answers.json"),
    JSON.stringify({ [PULLS]: pullAnswer(body), ...answers }),
  );
  await writeFile(path.join(directory, "calls.txt"), "");
  const result = spawnSync(
    process.execPath,
    ["scripts/agent-review-local.ts", ...args],
    {
      cwd: directory,
      encoding: "utf8",
      env: {
        PATH: `${path.join(directory, "bin")}${path.delimiter}${process.env.PATH}`,
        HOME: process.env.HOME,
        CODEX_HOME: repo.codexHome,
        RUNNER_TEMP: directory,
        FAKE_GH_ANSWERS: path.join(directory, "answers.json"),
        FAKE_CALLS: path.join(directory, "calls.txt"),
        FAKE_CLAUDE_OUTPUT: JSON.stringify({ structured_output: claude }),
        FAKE_CODEX_MESSAGE: JSON.stringify(codex),
        ...env,
      },
    },
  );
  const calls = (await readFile(path.join(directory, "calls.txt"), "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Call);
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    calls,
  };
}

const callOf = (review: Review, name: string): Call => {
  const call = review.calls.find((candidate) => candidate.call === name);
  assert.ok(call, `${name} was not called`);
  return call;
};

const overrideFinding = finding({ quote: OVERRIDE });

test("the local review runs both models with the prompt and the settings of CI, and writes to no login and to no GitHub resource", async (context) => {
  const repo = await localRepository(context);
  const review = await localReview({ repo });

  assert.equal(review.status, 0, review.output);
  const workflow = await readFile(path.join(repoRoot, WORKFLOW), "utf8");
  const setting = (name: string) =>
    workflow.match(new RegExp(`^ +${name}: (\\S+)$`, "m"))?.[1];
  const claude = callOf(review, "claude");
  assert.match(argAfter(claude.args, "-p"), /Title: Add the plan/);
  assert.equal(argAfter(claude.args, "--model"), setting("CLAUDE_MODEL"));
  assert.equal(argAfter(claude.args, "--effort"), setting("CLAUDE_EFFORT"));
  const codex = callOf(review, "codex");
  assert.match(codex.args.at(-1) ?? "", /Title: Add the plan/);
  assert.equal(argAfter(codex.args, "--model"), setting("CODEX_MODEL"));
  assert.ok(codex.args.includes("--ignore-user-config"));
  assert.equal(codex.login, LOGIN);
  assert.equal(
    await readFile(path.join(repo.codexHome, "auth.json"), "utf8"),
    LOGIN,
  );
  assert.deepEqual(await readdir(repo.codexHome), ["auth.json"]);
  assert.ok(!(await readdir(repo.directory)).includes("agent-review-codex"));
  assert.deepEqual(
    review.calls.filter((call) => /^(POST|PATCH|PUT|DELETE) /.test(call.call)),
    [],
  );
  assert.match(review.output, /\[claude\] /);
  assert.match(review.output, /\[codex\] /);
});

test("the local review exits with 1 for an open finding, 0 for none, and 2 for a failed model", async (context) => {
  const repo = await localRepository(context);

  const open = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
    codex: { findings: [overrideFinding] },
  });
  assert.equal(open.status, 1, open.output);
  assert.match(
    open.output,
    /F1 override \(fix-required\) at docs\/agents\/plan\.md:3/,
  );
  assert.match(open.output, /Found by: Claude, Codex/);
  assert.match(open.output, /1 open findings/);

  const failed = await localReview({
    repo,
    env: { FAKE_CLAUDE_STATUS: "1", FAKE_CLAUDE_OUTPUT: "" },
  });
  assert.equal(failed.status, 2, failed.output);
  assert.match(failed.output, /Claude failed/);

  const clean = await localReview({
    repo,
    claude: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
    codex: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
  });
  assert.equal(clean.status, 0, clean.output);
});

test("the second local review gives the open issues to the models, reads only the new commits, and reports a fixed issue", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({
    repo,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(first.status, 1, first.output);
  assert.match(first.output, /each change, because no earlier review/);

  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  commitAll(repo.directory, "More");
  const second = await localReview({
    repo,
    claude: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
    codex: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
  });

  assert.equal(second.status, 0, second.output);
  assert.match(
    argAfter(callOf(second, "claude").args, "-p"),
    new RegExp(
      `After the review of commit ${repo.head}, 1 finding and 0 notes are open`,
    ),
  );
  const earlier = await readFile(
    path.join(repo.directory, ".agent-review/earlier-issues.md"),
    "utf8",
  );
  assert.match(earlier, /## F1: override in docs\/agents\/plan\.md:3/);
  assert.match(second.output, new RegExp(`the changes after ${repo.head}`));
  assert.match(second.output, /F1 is fixed/);
  assert.match(second.output, /0 open findings, 0 open notes, 1 fixed issues/);
});

test("the local review refuses a working tree with changes, and calls no model", async (context) => {
  const repo = await localRepository(context);
  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  const review = await localReview({ repo });

  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /commit first/);
  assert.equal(
    review.calls.filter((call) => ["claude", "codex"].includes(call.call))
      .length,
    0,
  );
});

const modelCalls = (review: Review) =>
  review.calls.filter((call) => ["claude", "codex"].includes(call.call));

test("--full reads each change after an earlier run, and still gives the open issues to the models", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo, claude: { findings: [overrideFinding] } });
  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  commitAll(repo.directory, "More");

  const full = await localReview({
    repo,
    args: ["--full"],
    claude: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
    codex: { findings: [], earlier: [{ id: "F1", status: "addressed" }] },
  });
  assert.equal(full.status, 0, full.output);
  assert.match(full.output, /A full review, because --full was given\./);
  assert.match(full.output, /look for new problems in each change/);
  assert.match(
    argAfter(callOf(full, "claude").args, "-p"),
    /1 finding and 0 notes are open/,
  );
});

test("an unknown argument exits with 2 and calls no model", async (context) => {
  const repo = await localRepository(context);
  const review = await localReview({ repo, args: ["--partial"] });
  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /Usage: pnpm run review:local \[--full\]/);
  assert.equal(modelCalls(review).length, 0);
});

test("the local review writes its result for pr:ready only when it passes", async (context) => {
  const repo = await localRepository(context);
  const file = path.join(repo.directory, ".git/result.json");
  const env = { AGENT_REVIEW_RESULT: file };

  const open = await localReview({
    repo,
    env,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(open.status, 1, open.output);
  await assert.rejects(readFile(file), { code: "ENOENT" });

  const addressed = {
    findings: [],
    earlier: [{ id: "F1", status: "addressed" }],
  };
  const passed = await localReview({
    repo,
    env,
    body: "A reason.",
    claude: addressed,
    codex: addressed,
  });
  assert.equal(passed.status, 0, passed.output);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    head: repo.head,
    base: repo.base,
    pull: 7,
    text: pullTextHash({ title: "Add the plan", body: "A reason." }),
  });
});

test("after local approval, review:local passes without calling models again and writes approved findings", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  const first = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
  });
  assert.equal(first.status, 1, first.output);

  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(statePath, JSON.stringify(saved));

  const resultFile = path.join(repo.directory, ".git/result.json");
  const second = await localReview({
    repo,
    env: { AGENT_REVIEW_RESULT: resultFile },
  });
  assert.equal(second.status, 0, second.output);
  assert.equal(modelCalls(second).length, 0);
  assert.match(second.output, /already checked .*1 accepted finding/);
  const written = JSON.parse(await readFile(resultFile, "utf8")) as {
    approved: { rule: string; file: string; quote: string }[];
  };
  assert.equal(written.approved.length, 1);
  assert.equal(written.approved[0]?.rule, "decision-change");
  assert.equal(written.approved[0]?.file, "docs/agents/plan.md");
});

test("the local review counts findings accepted in the CI master comment", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  const master = masterComment({
    issues: [
      issue("F9", {
        rule: "decision-change",
        file: "docs/agents/plan.md",
        quote: OVERRIDE,
        status: "accepted",
        acceptedBy: "Owner",
      }),
    ],
  });
  const review = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
    answers: {
      [`GET ${COMMENTS}`]: [bot(master.body, 99)],
      "POST graphql": { data: {} },
    },
  });
  assert.equal(review.status, 0, review.output);
  assert.match(review.output, /F1 is accepted by Owner\./);
});

test("clearing a CI acceptance checkbox drops the saved local acceptance and reopens the finding", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  const first = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
  });
  assert.equal(first.status, 1, first.output);

  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(statePath, JSON.stringify(saved));

  const master = masterComment({
    issues: [
      issue("F9", {
        rule: "decision-change",
        file: "docs/agents/plan.md",
        quote: OVERRIDE,
        status: "accepted",
        acceptedBy: "Owner",
      }),
    ],
    text: boxes({ F9: " " }),
  });
  const reopened = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
    env: { TEMPLATE_MAINTAINERS: "Owner" },
    answers: {
      [`GET ${COMMENTS}`]: [bot(master.body, 99)],
      "POST graphql": editsAnswer({
        comment: versions(
          [POSTED, "github-actions", boxes({ F9: "x" })],
          ["2026-10-25T10:01:00Z", "Owner", boxes({ F9: " " })],
        ),
        threads: [],
      }),
    },
  });
  assert.equal(reopened.status, 1, reopened.output);
  assert.equal(modelCalls(reopened).length, 2);
  assert.match(reopened.output, /F1 decision-change/);
});

test("a finding already reopened in CI after a cleared box drops saved local acceptance", async (context) => {
  const repo = await localRepository(context);
  const decisionFinding = finding({
    rule: "decision-change",
    quote: OVERRIDE,
    explanation: "Changes a recorded decision.",
  });
  await localReview({ repo, claude: { findings: [decisionFinding] } });

  const statePath = path.join(
    repo.directory,
    ".git/agent-review-local/feature-test.json",
  );
  const saved = JSON.parse(await readFile(statePath, "utf8")) as {
    issues: Record<string, unknown>[];
  };
  saved.issues[0] = {
    ...saved.issues[0],
    status: "accepted",
    acceptedBy: "Owner",
    acceptedIn: 1,
  };
  await writeFile(statePath, JSON.stringify(saved));

  const master = masterComment({
    issues: [
      issue("F9", {
        rule: "decision-change",
        file: "docs/agents/plan.md",
        quote: OVERRIDE,
        status: "open",
        reason: "A maintainer cleared its box.",
      }),
    ],
    text: boxes({ F9: " " }),
  });
  const reopened = await localReview({
    repo,
    claude: { findings: [decisionFinding] },
    answers: {
      [`GET ${COMMENTS}`]: [bot(master.body, 99)],
      "POST graphql": { data: {} },
    },
  });
  assert.equal(reopened.status, 1, reopened.output);
  assert.equal(modelCalls(reopened).length, 2);
  assert.match(reopened.output, /F1 decision-change/);
});
