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
import {
  OVERRIDE,
  REPOSITORY,
  argAfter,
  commitAll,
  finding,
  git,
  repoRoot,
  repository,
  type Call,
  type Repo,
} from "./agent-review-fixtures.ts";

const WORKFLOW = ".github/workflows/agent-review.yml";
const PULLS = `GET repos/${REPOSITORY}/pulls?head=acme:feature-test&state=open`;
const LOGIN = '{"tokens":{"refresh_token":"developer"}}';

interface Setup extends Repo {
  codexHome: string;
  remote: string;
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
  return { directory, base, head, codexHome, remote };
}

interface Review {
  status: number | null;
  output: string;
  calls: Call[];
}

const pullAnswer = (body = "The plan of the work.", baseRef = "main") => [
  {
    number: 7,
    title: "Add the plan",
    body,
    base: { ref: baseRef },
    user: { login: "contributor" },
  },
];

async function localReview({
  repo,
  body,
  baseRef,
  claude = { findings: [] },
  codex = { findings: [] },
  env = {},
  args = [],
}: {
  repo: Setup;
  args?: string[];
  body?: string;
  baseRef?: string;
  claude?: Record<string, unknown>;
  codex?: Record<string, unknown>;
  env?: Record<string, string>;
}): Promise<Review> {
  const { directory } = repo;
  await writeFile(
    path.join(directory, "answers.json"),
    JSON.stringify({ [PULLS]: pullAnswer(body, baseRef) }),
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

test("a change of the description makes the next local review read each change again", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  commitAll(repo.directory, "More");

  const same = await localReview({ repo });
  assert.match(same.output, /the changes after/);
  const edited = await localReview({ repo, body: "A new description." });
  assert.equal(edited.status, 0, edited.output);
  assert.match(
    edited.output,
    /each change, because the title or the description changed/,
  );
});

test("after a failed model, the next local review still reads each change of a new description", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await writeFile(path.join(repo.directory, "src/more.md"), "# More\n");
  commitAll(repo.directory, "More");
  const body = "A new description.";

  const failed = await localReview({
    repo,
    body,
    env: { FAKE_CLAUDE_STATUS: "1", FAKE_CLAUDE_OUTPUT: "" },
  });
  assert.equal(failed.status, 2, failed.output);
  const retry = await localReview({ repo, body });
  assert.equal(retry.status, 0, retry.output);
  assert.match(
    retry.output,
    /each change, because the title or the description changed/,
  );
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

test("--full calls no model after a full-scope pass at the same head", async (context) => {
  const repo = await localRepository(context);
  const first = await localReview({ repo });
  assert.equal(first.status, 0, first.output);

  const full = await localReview({ repo, args: ["--full"] });
  assert.equal(full.status, 0, full.output);
  assert.match(full.output, /A full review already passed at /);
  assert.equal(modelCalls(full).length, 0);

  const edited = await localReview({
    repo,
    args: ["--full"],
    body: "A new description.",
  });
  assert.equal(edited.status, 0, edited.output);
  assert.doesNotMatch(edited.output, /A full review already passed at /);
  assert.ok(modelCalls(edited).length > 0);
});

const commitMore = async (repo: Setup, name: string) => {
  await writeFile(path.join(repo.directory, `src/${name}.md`), "# More\n");
  commitAll(repo.directory, name);
};

test("--full calls no model after a full-scope pass and a passing incremental run on a new commit", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await commitMore(repo, "more");
  const incremental = await localReview({ repo });
  assert.equal(incremental.status, 0, incremental.output);

  const full = await localReview({ repo, args: ["--full"] });
  assert.equal(full.status, 0, full.output);
  assert.match(
    full.output,
    /A full review already passed at \w{12}, and each later commit passed the review\./,
  );
  assert.equal(modelCalls(full).length, 0);
});

test("--full calls the models for a new commit that no passing run has read", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  await commitMore(repo, "more");

  const full = await localReview({ repo, args: ["--full"] });
  assert.doesNotMatch(full.output, /A full review already passed at /);
  assert.ok(modelCalls(full).length > 0);
});

test("--full calls the models after a change of the base branch", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  git(
    repo.directory,
    "push",
    "--quiet",
    repo.remote,
    `${repo.head}:refs/heads/other`,
  );

  const full = await localReview({ repo, args: ["--full"], baseRef: "other" });
  assert.doesNotMatch(full.output, /A full review already passed at /);
  assert.ok(modelCalls(full).length > 0);
});

test("a full run that finds an open finding removes the earlier full pass", async (context) => {
  const repo = await localRepository(context);
  await localReview({ repo });
  const body = "A new description.";

  const open = await localReview({
    repo,
    args: ["--full"],
    body,
    claude: { findings: [overrideFinding] },
  });
  assert.equal(open.status, 1, open.output);
  const again = await localReview({ repo, args: ["--full"], body });
  assert.doesNotMatch(again.output, /A full review already passed at /);
  assert.ok(modelCalls(again).length > 0);
});

test("an unknown argument exits with 2 and calls no model", async (context) => {
  const repo = await localRepository(context);
  const review = await localReview({ repo, args: ["--partial"] });
  assert.equal(review.status, 2, review.output);
  assert.match(review.output, /Usage: pnpm run review:local \[--full\]/);
  assert.equal(modelCalls(review).length, 0);
});
