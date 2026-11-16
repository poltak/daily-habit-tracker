import assert from "node:assert/strict";
import test from "node:test";
import { lint } from "./lint-fixture.ts";

const vendor = "@/features/core/ui/vendor/audiocn/use-audio";
const boundaryProblems = (problems: string[]) =>
  problems.filter((problem) => problem.endsWith("stack(page-imports)"));

test("pages cannot load vendor source through any import syntax", async (context) => {
  const files: Record<string, string> = {};
  for (const [name, source] of Object.entries({
    named: `import { useAudio } from "${vendor}";`,
    type: `import type { Audio } from "${vendor}";`,
    reexport: `export { useAudio } from "${vendor}";`,
    star: `export * from "${vendor}";`,
    dynamic: `const audio = import("${vendor}");`,
    require: `const audio = require("${vendor}");`,
    relative:
      'import { useAudio } from "../../core/ui/vendor/audiocn/use-audio";',
    normalized: `import { useAudio } from "@/features/core/ui/registry/../vendor/audiocn/use-audio";`,
  })) {
    files[`frontend/src/features/notes/ui/${name}.tsx`] = source;
  }
  assert.equal(boundaryProblems(await lint(context, files)).length, 8);
});

test("only registry parts can wrap vendor source", async (context) => {
  const files = Object.fromEntries(
    ["registry", "project-registry", "core", "components"].map((layer) => [
      `frontend/src/features/core/ui/${layer}/audio.tsx`,
      `import { useAudio } from "../vendor/audiocn/use-audio"; export { useAudio };`,
    ]),
  );
  files["frontend/src/features/notes/ui/page.tsx"] =
    'import { Audio } from "@/features/core/ui/registry/audio"; export { Audio };';
  assert.deepEqual(boundaryProblems(await lint(context, files)), [
    "frontend/src/features/core/ui/components/audio.tsx: stack(page-imports)",
    "frontend/src/features/core/ui/core/audio.tsx: stack(page-imports)",
  ]);
});
