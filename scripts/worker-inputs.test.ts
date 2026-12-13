import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectCiInputs, matchesJobInput } from "./ci-inputs.ts";

const inputs = loadProjectCiInputs(process.cwd());

for (const [job, entry] of [
  ["browser", "scripts/black-box-next.mjs"],
  ["liveStart", "scripts/check-live-start.mjs"],
] as const) {
  test(`${job} runs again when the local Worker changes`, () => {
    for (const file of [entry, "scripts/local-worker.mjs", "wrangler.jsonc"]) {
      assert.ok(matchesJobInput(job, file, inputs), file);
    }
  });
}
