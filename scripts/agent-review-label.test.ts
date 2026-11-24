import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  COMMENTS,
  LINE_COMMENTS,
  MASTER_GET,
  MASTER_PATCH,
  NOT_SET_UP,
  POSTED,
  PULL,
  bot,
  boxes,
  earlierOf,
  editsAnswer,
  inputOf,
  issue,
  job,
  masterComment,
  pack,
  repository,
  run,
  stateIn,
  versions,
} from "./agent-review-fixtures.ts";

const DELETE = `DELETE repos/acme/project/issues/7/labels/agent-review-accepted`;

const optional = (id: string, fields = {}) =>
  issue(id, { rule: "decision-change", ...fields });

const checked = (...ids: string[]): [string, string] => [
  "owner",
  boxes(Object.fromEntries(ids.map((id) => [id, "x"]))),
];
const calledDelete = (result: { calls: { call: string }[] }) =>
  result.calls.some(({ call }) => call === DELETE);
const patched = (result: { calls: { call: string }[] }) =>
  result.calls.some(({ call }) => call.startsWith("PATCH "));

test("the label reads the boxes of the reviewed head and accepts only checked findings", async (context) => {
  const repo = await repository(context);
  const read = ({
    issues,
    blockers = issues.length,
    edits = [],
    head = repo.head,
    labels = ["agent-review-accepted"],
  }: {
    issues: ReturnType<typeof issue>[];
    blockers?: number;
    edits?: [string, string][];
    head?: string;
    labels?: string[];
  }) =>
    run({
      repo,
      command: "verdict",
      action: "labeled",
      label: "agent-review-accepted",
      labels,
      answers: {
        [`GET ${COMMENTS}`]: [
          bot(
            `<!-- agent-review-master head=${head} blockers=${blockers} -->\n<!-- agent-review-state ${pack({ issues, reviews: [] })} -->`,
          ),
        ],
        "POST graphql": editsAnswer({
          comment: versions(
            [
              POSTED,
              "github-actions",
              boxes(
                Object.fromEntries(
                  issues.map(({ id, status }) => [
                    id,
                    status === "accepted" ? "x" : " ",
                  ]),
                ),
              ),
            ],
            ...edits.map(([login, marks], index): [string, string, string] => [
              `2026-10-25T10:0${index + 1}:00Z`,
              login,
              marks,
            ]),
          ),
        }),
      },
      env: { MODE: "label" },
    });
  const both = [optional("F1"), optional("F2")];
  const all = await read({ issues: both, edits: [checked("F1", "F2")] });
  assert.equal(all.status, 0, all.output);
  assert.match(all.output, /owner accepted F1 with its box/);
  assert.ok(calledDelete(all));
  assert.ok(!patched(all));

  const one = await read({ issues: both, edits: [checked("F1")] });
  assert.equal(one.status, 1, one.output);
  assert.match(one.output, /F2 stays open/);
  assert.doesNotMatch(one.output, /F1 stays open/);
  assert.ok(calledDelete(one));
  assert.ok(!patched(one));

  const stranger = await read({
    issues: both,
    edits: [["contributor", boxes({ F1: "x", F2: "x" })]],
  });
  assert.equal(stranger.status, 1, stranger.output);
  assert.match(stranger.output, /F1 stays open/);

  const required = await read({
    issues: [optional("F1"), issue("F2", { rule: "code-architecture" })],
    edits: [checked("F1", "F2")],
  });
  assert.equal(required.status, 1, required.output);
  assert.match(required.output, /F2 stays open/);
  assert.match(required.output, /cannot be accepted/);

  const cleared = await read({
    issues: [optional("F1", { status: "accepted", acceptedBy: "owner" })],
    blockers: 0,
    edits: [["owner", boxes({ F1: " " })]],
  });
  assert.equal(cleared.status, 1, cleared.output);
  assert.match(cleared.output, /F1 stays open/);

  const failedJob = await read({
    issues: both,
    blockers: 3,
    edits: [checked("F1", "F2")],
  });
  assert.equal(failedJob.status, 1, failedJob.output);
  assert.match(failedJob.output, /failed review jobs/);

  const olderHead = await read({
    issues: both,
    head: "0ld",
    edits: [checked("F1", "F2")],
  });
  assert.equal(olderHead.status, 1, olderHead.output);
  assert.match(olderHead.output, /has not finished/);
  assert.ok(!calledDelete(olderHead));

  const noLabel = await read({
    issues: both,
    edits: [checked("F1", "F2")],
    labels: [],
  });
  assert.equal(noLabel.status, 0, noLabel.output);
  assert.ok(!calledDelete(noLabel));
});

test("checkboxes follow rule policies and cannot accept fix-required or unclassified findings", async (context) => {
  const repo = await repository(context);
  await writeFile(
    path.join(repo.directory, ".agents/review/project-rules.md"),
    `### project-required

A rule without a policy requires a fix.

### project-invalid

Resolution: allow

An invalid policy also requires a fix.

### project-optional

Resolution: maintainer-approval

A maintainer can approve this project choice.

### code-architecture

Resolution: maintainer-approval

A project cannot replace the general policy.
`,
  );
  const allowed = new Set([
    "decision-change",
    "comment-restates-code",
    "new-document",
    "project-optional",
  ]);
  for (const rule of [
    "override",
    "stale-document",
    "decision-change",
    "comment-restates-code",
    "code-architecture",
    "plan-in-docs",
    "secret",
    "private-data",
    "new-document",
    "project-required",
    "project-invalid",
    "project-optional",
    "unknown-rule",
  ]) {
    const master = masterComment({
      issues: [
        issue("F1", {
          rule,
          file: "docs/agents/setup.md",
          quote: "# Setup",
          status: "accepted",
          acceptedBy: "owner",
          acceptedIn: 1,
          resolution: "maintainer-approval",
        }),
      ],
    });
    const result = await run({
      repo,
      command: "verdict",
      action: "synchronize",
      answers: {
        [`GET ${PULL}`]: { head: { sha: repo.head } },
        [MASTER_GET]: master,
        "POST graphql": editsAnswer({
          comment: versions(
            [POSTED, "github-actions", boxes({ F1: " " })],
            ["2026-10-25T10:01:00Z", "owner", boxes({ F1: "x" })],
          ),
        }),
        [`GET ${LINE_COMMENTS}`]: [],
      },
      env: {
        MODE: "review",
        EARLIER_REVIEW: earlierOf(master),
        CLAUDE_JOB: job(
          [],
          [],
          [
            {
              id: "F1",
              status: "open",
              explanation: "The violation is still present.",
            },
          ],
        ),
        CODEX_JOB: NOT_SET_UP,
      },
    });
    const body = inputOf(result, MASTER_PATCH).body;
    const finding = stateIn(body).issues.find(({ id }) => id === "F1");
    assert.equal(
      finding?.status,
      allowed.has(rule) ? "accepted" : "open",
      rule,
    );
    if (!allowed.has(rule)) {
      assert.equal(result.status, 1, result.output);
      assert.doesNotMatch(body, /- \[x\] <a id="agent-review-f1"/, rule);
      assert.doesNotMatch(body, /- \[ \] <a id="agent-review-f1"/, rule);
      assert.match(
        body,
        /This rule requires a fix and does not permit acceptance/,
        rule,
      );
    }
  }
});
