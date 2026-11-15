import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./check-coss-css.ts", import.meta.url));

async function check(context: TestContext, css: string, buildStatus = 0) {
  const root = await mkdtemp(path.join(os.tmpdir(), "coss-css-test-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "frontend/src/features/core/ui/coss/nested");
  const binaries = path.join(root, "bin");
  await mkdir(source, { recursive: true });
  await mkdir(binaries);
  await writeFile(
    path.join(source, "skeleton.tsx"),
    'export const classes = "animate-skeleton motion-reduce:animate-none font-heading sm:font-medium";',
  );
  await writeFile(
    path.join(binaries, "pnpm"),
    `#!${process.execPath}
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
assert.deepEqual(process.argv.slice(2, -1), ["--filter", "frontend", "exec", "vite", "build", "--outDir"]);
if (${buildStatus}) process.exit(${buildStatus});
writeFileSync(path.join(process.argv.at(-1), "app.css"), ${JSON.stringify(css)});
`,
    { mode: 0o755 },
  );
  return spawnSync(process.execPath, [script, "--root", root], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${binaries}${path.delimiter}${process.env.PATH ?? ""}`,
    },
  });
}

const styles =
  ".animate-skeleton{animation:skeleton 2s}.motion-reduce\\:animate-none{animation:none}.font-heading{font-family:Inter}.sm\\:font-medium{font-weight:500}";

test("checks built animation and font selectors, including variants and nested sources", async (context) => {
  const result = await check(context, styles);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 4 coss animation and font utilities/);
});

for (const utility of ["animate-skeleton", "font-heading"]) {
  test(`rejects missing built ${utility}`, async (context) => {
    const result = await check(
      context,
      styles.replace(`.${utility}`, `.missing-${utility}`),
    );
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      new RegExp(`Built CSS has no coss utilities: ${utility}`),
    );
  });
}

test("rejects a utility name that only occurs in a CSS variable", async (context) => {
  const result = await check(
    context,
    styles.replace(
      ".animate-skeleton{animation:skeleton 2s}",
      ":root{--animate-skeleton:skeleton 2s}",
    ),
  );
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /Built CSS has no coss utilities: animate-skeleton/,
  );
});

test("rejects a failed frontend build", async (context) => {
  const result = await check(context, styles, 1);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Cannot build the frontend CSS/);
});
