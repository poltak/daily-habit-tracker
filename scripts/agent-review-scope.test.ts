import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  OVERRIDE,
  argAfter,
  commitAll,
  firstCall,
  git,
  pack,
  repository,
  run,
  type Repo,
} from "./agent-review-fixtures.ts";

const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

/**
 * The pull request of the fixture adds `docs/agents/plan.md` and
 * `src/app.ts`, and an earlier review read it. Then `main` gets one commit,
 * which changes `file`, and the pull request merges `main` and adds a step to
 * the plan.
 */
async function mergedMain(
  context: TestContext,
  { file, text }: { file: string; text: string },
) {
  const repo = await repository(context);
  const { directory } = repo;
  await mkdir(path.join(directory, "src"), { recursive: true });
  await writeFile(path.join(directory, "src/app.ts"), "export const a = 1;\n");
  const reviewed = commitAll(directory, "Add the app");
  git(directory, "switch", "--quiet", "-c", "main", repo.base);
  await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
  await writeFile(path.join(directory, file), text);
  const main = commitAll(directory, "Change main");
  git(directory, "switch", "--quiet", "-");
  git(directory, ...identity, "merge", "--quiet", "--no-edit", main);
  await writeFile(
    path.join(directory, "docs/agents/plan.md"),
    `# The plan\n\n${OVERRIDE}\n\nA new step.\n`,
  );
  const head = commitAll(directory, "Add a step");
  const result = await run({
    repo: { ...repo, base: main } satisfies Repo,
    command: "claude",
    action: "synchronize",
    head,
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: "token",
      EARLIER_REVIEW: pack({
        head: reviewed,
        comment: 99,
        master: true,
        issues: [],
        reviewed,
        base: repo.base,
      }),
      FAKE_CLAUDE_OUTPUT: JSON.stringify({
        structured_output: { findings: [], earlier: [] },
      }),
    },
  });
  return {
    directory,
    base: repo.base,
    main,
    reviewed,
    head,
    output: result.output,
    prompt: argAfter(firstCall(result).args, "-p"),
  };
}

test("a merge of main that changes no file of the pull request keeps the review on the new changes", async (context) => {
  const x = await mergedMain(context, { file: "other.txt", text: "main\n" });
  const from = x.prompt.match(/Start with `git diff --stat (\w+) /)?.[1];
  assert.ok(from, x.prompt);
  assert.notEqual(from, x.main);
  assert.notEqual(from, x.reviewed);
  assert.equal(
    git(x.directory, "diff", "--name-only", from, x.head),
    "docs/agents/plan.md",
  );
  assert.ok(
    x.prompt.includes(`It merges ${x.main} into ${x.reviewed}`),
    x.prompt,
  );
  assert.ok(x.prompt.includes(`git log --stat ${from}..${x.head}`), x.prompt);
  assert.match(
    x.output,
    new RegExp(
      `in the changes after ${x.reviewed}, because each model read each change up to ${x.reviewed.slice(0, 7)}, and the merged commits`,
    ),
  );
  assert.doesNotMatch(x.prompt, /\{\{/);
});

for (const { name, file, reason } of [
  {
    name: "a document of the agents",
    file: "docs/agents/setup.md",
    reason: "the base branch changed docs/agents/setup.md",
  },
  {
    name: "a rule of the review",
    file: ".agents/review/project-rules.md",
    reason: "the base branch changed .agents/review/project-rules.md",
  },
  {
    name: "a file of the pull request",
    file: "src/app.ts",
    reason:
      "the base branch changed src/app.ts, which the pull request changes too",
  },
]) {
  test(`a merge of main that changes ${name} reads each change again`, async (context) => {
    const x = await mergedMain(context, { file, text: "from main\n" });
    assert.ok(
      x.prompt.includes(`git diff --stat ${x.main} ${x.head}`),
      x.prompt,
    );
    assert.doesNotMatch(x.prompt, /so this review looks for new problems/);
    assert.match(
      x.output,
      new RegExp(`because the merge base changed, and ${reason}`),
    );
  });
}

test("a merge of main that has conflicts reads each change again", async (context) => {
  const repo = await repository(context);
  const { directory } = repo;
  await mkdir(path.join(directory, "x"), { recursive: true });
  await writeFile(path.join(directory, "x/y"), "from the pull request\n");
  const reviewed = commitAll(directory, "Add x/y");
  // `main` adds a file where the pull request has a folder. The pull request
  // resolves the conflict with a move of its file to z/y.
  git(directory, "switch", "--quiet", "-c", "main", repo.base);
  await writeFile(path.join(directory, "x"), "from main\n");
  const main = commitAll(directory, "Add x");
  await mkdir(path.join(directory, "z"), { recursive: true });
  await writeFile(path.join(directory, "z/y"), "from the pull request\n");
  const resolved = commitAll(directory, "Resolve");
  const merge = git(
    directory,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit-tree",
    `${resolved}^{tree}`,
    "-p",
    reviewed,
    "-p",
    main,
    "-m",
    "Merge main",
  );
  git(directory, "switch", "--quiet", "--detach", merge);
  await writeFile(path.join(directory, "z/y"), "changed\n");
  const head = commitAll(directory, "Change z/y");
  const result = await run({
    repo: { ...repo, base: main },
    command: "claude",
    action: "synchronize",
    head,
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: "token",
      EARLIER_REVIEW: pack({
        head: reviewed,
        comment: 99,
        master: true,
        issues: [],
        reviewed,
        base: repo.base,
      }),
      FAKE_CLAUDE_OUTPUT: JSON.stringify({
        structured_output: { findings: [], earlier: [] },
      }),
    },
  });
  assert.match(
    result.output,
    /because the merge base changed, and the merge of the base branch has conflicts/,
  );
  assert.ok(
    argAfter(firstCall(result).args, "-p").includes(
      `git diff --stat ${main} ${head}`,
    ),
  );
});
