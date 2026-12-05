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
  const source = path.join(root, "client/src/features/core/ui/coss/nested");
  const binaries = path.join(root, "bin");
  await mkdir(source, { recursive: true });
  await mkdir(binaries);
  await writeFile(
    path.join(source, "../use-media-query.ts"),
    'const BREAKPOINTS = { "3xl": 1600, md: 800, sm: 640 } as const;',
  );
  await writeFile(
    path.join(source, "skeleton.tsx"),
    'export const classes = "animate-skeleton motion-reduce:animate-none font-heading sm:font-medium";',
  );
  await writeFile(
    path.join(binaries, "pnpm"),
    `#!${process.execPath}
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
assert.deepEqual(process.argv.slice(2, -1), ["--filter", "client", "exec", "vite", "build", "--config"]);
const configText = readFileSync(process.argv.at(-1), "utf8");
assert.match(configText, /@tailwindcss\\/vite/);
assert.match(configText, /app\\.css/);
const outDir = JSON.parse(configText.match(/outDir: ("[^"]+")/)?.[1] ?? "null");
assert.ok(outDir);
if (${buildStatus}) process.exit(${buildStatus});
writeFileSync(path.join(outDir, "app.css"), ${JSON.stringify(css)});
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
  ".animate-skeleton{animation:skeleton 2s}.motion-reduce\\:animate-none{animation:none}.font-heading{font-family:Inter}.sm\\:font-medium{font-weight:500}" +
  "@media(width>=100rem){.probe-3xl{--coss-breakpoint-check:3xl}}@media(width>=50rem){.probe-md{--coss-breakpoint-check:md}}@media(width>=40rem){.probe-sm{--coss-breakpoint-check:sm}}";

test("checks built animation and font selectors, including variants and nested sources", async (context) => {
  const result = await check(context, styles);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 4 coss animation and font utilities/);
  assert.match(result.stdout, /Checked 3 coss breakpoints/);
});

test("rejects Tailwind's default md when the coss hook requires 800px", async (context) => {
  const result = await check(context, styles.replace("50rem", "48rem"));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /breakpoint md is 768px; coss requires 800px/);
});

test("rejects a missing built breakpoint", async (context) => {
  const result = await check(
    context,
    styles.replace("--coss-breakpoint-check:3xl", "--other:3xl"),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no coss breakpoint probes: 3xl/);
});

test("rejects a breakpoint probe with no media query", async (context) => {
  const result = await check(
    context,
    styles.replace("@media(width>=50rem)", "@layer utilities"),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /breakpoint md is missing; coss requires 800px/);
});

test("accepts equivalent pixel media queries", async (context) => {
  const result = await check(
    context,
    styles.replace("width>=50rem", "min-width:800px"),
  );
  assert.equal(result.status, 0, result.stderr);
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
