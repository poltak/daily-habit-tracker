import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  COVERAGE_COMMENT_MARKER,
  COVERAGE_MANIFEST_PATH,
} from "./check-black-box-coverage.ts";
import { syncBlackBoxCoverageComment } from "./black-box-coverage-comment.ts";

function makeRepo(t: TestContext, files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bb-comment-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(dir, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

test("creates a sticky warning comment and ignores human comments quoting the marker", (t) => {
  const root = makeRepo(t, {
    "client/src/features/auth/ui/sign-in-page.tsx": "export {};\n",
    "client/src/features/notes/ui/notes-page.tsx": "export {};\n",
    "testing/e2e/scenarios/session.e2e.ts": "export {};\n",
    [COVERAGE_MANIFEST_PATH]: JSON.stringify({
      features: {
        auth: {
          workflows: {
            "sign-in": {
              status: "covered",
              scenarios: ["testing/e2e/scenarios/session.e2e.ts"],
            },
          },
        },
        notes: {
          status: "unstable",
          issue: "app-7",
        },
      },
    }),
  });

  const calls: { args: string[]; input?: string }[] = [];
  const action = syncBlackBoxCoverageComment({
    root,
    repository: "acme/app",
    pullNumber: "12",
    gh(args, input) {
      calls.push({ args, ...(input !== undefined ? { input } : {}) });
      if (args.includes("GET")) {
        return JSON.stringify([
          [
            {
              id: 50,
              user: { login: "alice", type: "User" },
              body: `Quoted ${COVERAGE_COMMENT_MARKER}`,
            },
          ],
        ]);
      }
      return "{}";
    },
  });

  assert.equal(action, "created");
  assert.ok(calls[0]!.args.includes("--paginate"));
  assert.ok(calls[0]!.args.includes("--slurp"));
  assert.ok(calls[1]!.args.includes("POST"));
  assert.match(calls[1]!.input ?? "", /> \[!WARNING\]/);
  assert.match(calls[1]!.input ?? "", /app-7/);
});

test("skips posting when covered 100% with no prior bot comment, and updates paginated bot comments", (t) => {
  const root = makeRepo(t, {
    "client/src/features/auth/ui/sign-in-page.tsx": "export {};\n",
    "testing/e2e/scenarios/session.e2e.ts": "export {};\n",
    [COVERAGE_MANIFEST_PATH]: JSON.stringify({
      features: {
        auth: {
          workflows: {
            "sign-in": {
              status: "covered",
              scenarios: ["testing/e2e/scenarios/session.e2e.ts"],
            },
          },
        },
      },
    }),
  });

  const noCommentCalls: string[][] = [];
  assert.equal(
    syncBlackBoxCoverageComment({
      root,
      repository: "acme/app",
      pullNumber: "12",
      gh(args) {
        noCommentCalls.push(args);
        return "[[]]";
      },
    }),
    "unchanged",
  );
  assert.equal(noCommentCalls.length, 1);

  const patchCalls: { args: string[]; input?: string }[] = [];
  assert.equal(
    syncBlackBoxCoverageComment({
      rendered: {
        hasWarnings: false,
        markdown: `${COVERAGE_COMMENT_MARKER}\n> [!NOTE]\n> Covered.\n`,
      },
      repository: "acme/app",
      pullNumber: "12",
      gh(args, input) {
        patchCalls.push({ args, ...(input !== undefined ? { input } : {}) });
        if (args.includes("GET")) {
          return JSON.stringify([
            [{ id: 1, user: { login: "bob", type: "User" }, body: "hi" }],
            [
              {
                id: 99,
                user: { login: "github-actions[bot]", type: "Bot" },
                body: `${COVERAGE_COMMENT_MARKER}\n> [!WARNING]\nold`,
              },
            ],
          ]);
        }
        return "{}";
      },
    }),
    "updated",
  );
  assert.ok(patchCalls[1]!.args.includes("PATCH"));
  assert.ok(patchCalls[1]!.args.some((arg) => arg.endsWith("/comments/99")));
  assert.match(patchCalls[1]!.input ?? "", /> \[!NOTE\]/);
});
