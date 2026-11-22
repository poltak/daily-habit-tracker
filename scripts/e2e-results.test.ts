import assert from "node:assert/strict";
import test from "node:test";
import { assertionFailedAt, classifyReport } from "./e2e-results.ts";

function result(status: string, code?: string, phase = "body") {
  return {
    selected: true,
    status,
    attempts: [
      {
        ...(code
          ? {
              error: {
                code,
                phase,
                source: { file: "scenario.e2e.ts", line: 12 },
              },
            }
          : {}),
        secondaryErrors: [],
        steps: [{ kind: "assertion", status: code ? "failed" : "passed" }],
      },
    ],
  };
}

test("proof requires selected executed passing results", () => {
  assert.equal(classifyReport({ results: [], errors: [] }), "empty-selection");
  assert.equal(
    classifyReport({ results: [result("passed")], errors: [] }),
    "passed",
  );
  assert.equal(
    classifyReport({
      results: [{ selected: true, status: "passed", attempts: [] }],
      errors: [],
    }),
    "execution-failure",
  );
  assert.equal(
    classifyReport({
      results: [
        {
          selected: true,
          status: "passed",
          attempts: [{ secondaryErrors: [], steps: [] }],
        },
      ],
      errors: [],
    }),
    "execution-failure",
  );
  assert.equal(
    classifyReport({ results: [result("skipped")], errors: [] }),
    "execution-failure",
  );
});

test("startup, setup and cleanup failures are not historical regression proof", () => {
  for (const [code, phase] of [
    ["APP_UNREACHABLE", "launch"],
    ["ASSERTION_FAILED", "beforeEach"],
    ["ASSERTION_FAILED", "cleanup"],
  ]) {
    assert.equal(
      classifyReport({ results: [result("failed", code, phase)], errors: [] }),
      "execution-failure",
    );
  }
  assert.equal(
    classifyReport({
      results: [result("passed")],
      errors: [{ code: "APP_UNREACHABLE" }],
    }),
    "infrastructure-failure",
  );
});

test("historical proof identifies the requested assertion and its source line", () => {
  const report = {
    results: [result("failed", "ASSERTION_FAILED")],
    errors: [],
  };
  assert.equal(classifyReport(report), "assertion-failure");
  assert.equal(assertionFailedAt(report, "scenario.e2e.ts", 12), true);
  assert.equal(assertionFailedAt(report, "scenario.e2e.ts", 11), false);
  assert.equal(assertionFailedAt(report, "other.e2e.ts", 12), false);
});
