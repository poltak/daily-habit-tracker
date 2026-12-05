import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  OVERRIDE,
  LINE_COMMENTS,
  MASTER_GET,
  MASTER_PATCH,
  PULL,
  SUMMARY_POST,
  argAfter,
  commitAll,
  earlierOf,
  editsAnswer,
  finding,
  firstCall,
  inputOf,
  issue,
  job,
  masterComment,
  note,
  repository,
  run,
  stateIn,
} from "./agent-review-fixtures.ts";

async function generatedRepository(context: test.TestContext) {
  const repo = await repository(context);
  await mkdir(path.join(repo.directory, "generated"));
  await writeFile(
    path.join(repo.directory, ".gitattributes"),
    "generated/** linguist-generated\n" +
      "docs/agents/plan.md linguist-generated=true\n" +
      "generated/manual.ts -linguist-generated\n" +
      "generated/config.ts linguist-generated=false\n",
  );
  for (const file of ["output file.ts", "manual.ts", "config.ts"]) {
    await writeFile(path.join(repo.directory, "generated", file), OVERRIDE);
  }
  repo.head = commitAll(repo.directory, "Add generated files and their config");
  return repo;
}

test("both model prompts list generated changes from Git attributes and allow findings in their config", async (context) => {
  const repo = await generatedRepository(context);
  for (const command of ["claude", "codex"]) {
    const result = await run({
      repo,
      command,
      env: {
        CLAUDE_CODE_OAUTH_TOKEN: "token",
        CODEX_AUTH_JSON: '{"tokens":{"refresh_token":"one"}}',
        FAKE_CLAUDE_OUTPUT: '{"structured_output":{"findings":[]}}',
        FAKE_CODEX_MESSAGE: '{"findings":[]}',
      },
    });
    assert.equal(result.status, 0, result.output);
    const args = firstCall(result).args;
    const prompt = command === "claude" ? argAfter(args, "-p") : args.at(-1);
    assert.ok(prompt);
    assert.match(
      prompt,
      /Do not report findings or notes in generated files, except for a secret or personal data/,
    );
    assert.match(prompt, /"generated\/output file.ts"/);
    assert.match(prompt, /"docs\/agents\/plan.md"/);
    assert.doesNotMatch(prompt, /"generated\/(manual|config)\.ts"/);
    assert.match(
      prompt,
      /Report a problem with their existence or production in a non-generated file/,
    );
  }
});

test("verdict drops generated findings and notes, including script findings, but keeps secrets and config findings", async (context) => {
  const repo = await generatedRepository(context);
  const review = async (withConfig: boolean) =>
    run({
      repo,
      command: "verdict",
      answers: { [`GET ${PULL}`]: { head: { sha: repo.head } } },
      env: {
        MODE: "review",
        CLAUDE_JOB: job(
          [
            finding({ file: "generated/output file.ts", quote: OVERRIDE }),
            finding({ quote: OVERRIDE }),
            ...(withConfig
              ? [finding({ file: "generated/config.ts", quote: OVERRIDE })]
              : []),
          ],
          [note({ file: "generated/output file.ts", quote: OVERRIDE })],
        ),
        CODEX_JOB: job([
          finding({
            rule: "secret",
            file: "generated/output file.ts",
            quote: OVERRIDE,
          }),
          ...(withConfig
            ? [finding({ file: "generated/manual.ts", quote: OVERRIDE })]
            : []),
        ]),
      },
    });
  const skipped = await review(false);
  assert.equal(skipped.status, 1, skipped.output);
  const body = inputOf(skipped, SUMMARY_POST).body;
  assert.match(body, /Deleted: 4 issues in generated files\./);
  assert.deepEqual(
    stateIn(body).issues.map(({ file, rule }) => [file, rule]),
    [["generated/output file.ts", "secret"]],
  );
  const config = await review(true);
  assert.equal(config.status, 1, config.output);
  assert.deepEqual(
    stateIn(inputOf(config, SUMMARY_POST).body).issues.map(({ file }) => file),
    ["generated/config.ts", "generated/output file.ts", "generated/manual.ts"],
  );
});

test("a later verdict closes earlier generated findings even when both models keep them open", async (context) => {
  const repo = await generatedRepository(context);
  const earlier = issue("F1", {
    rule: "override",
    file: "generated/output file.ts",
    quote: OVERRIDE,
  });
  const master = masterComment({ issues: [earlier] });
  const result = await run({
    repo,
    command: "verdict",
    answers: {
      [`GET ${PULL}`]: { head: { sha: repo.head } },
      [MASTER_GET]: master,
      "POST graphql": editsAnswer(),
      [`GET ${LINE_COMMENTS}`]: [],
    },
    env: {
      MODE: "review",
      EARLIER_REVIEW: earlierOf(master),
      CLAUDE_JOB: job(
        [],
        [],
        [{ id: earlier.id, status: "open", reason: "Still present." }],
      ),
      CODEX_JOB: job(
        [],
        [],
        [{ id: earlier.id, status: "open", reason: "Still present." }],
      ),
    },
  });
  assert.equal(result.status, 0, result.output);
  assert.match(
    inputOf(result, SUMMARY_POST).body,
    /Deleted: 2 issues in generated files\./,
  );
  const updated = inputOf(result, MASTER_PATCH).body;
  assert.equal(stateIn(updated).issues[0]?.status, "fixed");
});

test("a later verdict keeps an earlier secret finding in a generated file open", async (context) => {
  const repo = await generatedRepository(context);
  const earlier = issue("F1", {
    rule: "secret",
    file: "generated/output file.ts",
    quote: OVERRIDE,
  });
  const master = masterComment({ issues: [earlier] });
  const result = await run({
    repo,
    command: "verdict",
    answers: {
      [`GET ${PULL}`]: { head: { sha: repo.head } },
      [MASTER_GET]: master,
      "POST graphql": editsAnswer(),
      [`GET ${LINE_COMMENTS}`]: [],
    },
    env: {
      MODE: "review",
      EARLIER_REVIEW: earlierOf(master),
      CLAUDE_JOB: job(
        [],
        [],
        [{ id: earlier.id, status: "open", reason: "Still present." }],
      ),
      CODEX_JOB: job(
        [],
        [],
        [{ id: earlier.id, status: "open", reason: "Still present." }],
      ),
    },
  });
  // The one deleted issue is the script's override finding in that file.
  assert.match(
    inputOf(result, SUMMARY_POST).body,
    /Deleted: 1 issue in generated files\./,
  );
  const updated = inputOf(result, MASTER_PATCH).body;
  assert.equal(stateIn(updated).issues[0]?.status, "open");
});
