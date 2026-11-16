import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const vendor = "frontend/src/features/core/ui/vendor/audiocn/";
const source = '"use client";\n\nexport const audio = true;\n';
const helper = "export const helper = true;\n";
const license = `MIT License

Copyright (c) 2026 OrcDev

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

---

\`public/sounds/peon-work-work.wav\`, the "Work, work" line used by a sound pad on the audiocn.dev home page, is from Warcraft III. Warcraft is a trademark of Blizzard Entertainment, Inc., which owns the recording. It is not covered by the MIT licence above, is not part of the registry, and is not installed by the shadcn CLI.
`;

async function fixture(
  context: TestContext,
  changes: Record<string, string | null> = {},
  items: Record<string, unknown> = {},
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vendor-registry-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const name = request.url?.slice(1).replace(/\.json$/, "") ?? "";
    requests.push(name);
    response.setHeader("Content-Type", "application/json");
    response.end(
      JSON.stringify(
        items[name] ?? {
          name,
          type: "registry:hook",
          registryDependencies:
            name === "use-audio" ? ["@audiocn/core"] : ["@audiocn/use-audio"],
        },
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  const registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}/{name}.json`;
  const files: Record<string, string | null> = {
    "package.json": JSON.stringify({
      type: "module",
      devDependencies: { shadcn: "4.23.0" },
    }),
    "frontend/package.json": '{"dependencies":{"react":"19.0.0"}}',
    "frontend/components.json": JSON.stringify({
      tailwind: {},
      registries: { "@audiocn": registry },
    }),
    "scripts/vendor-components.json": '["@audiocn/use-audio"]',
    "scripts/vendor-components.project.json":
      '["@audiocn/use-audio","@audiocn/core"]',
    [`${vendor}hooks/use-audio.ts`]: source,
    [`${vendor}lib/helper.ts`]: helper,
    [`${vendor}LICENSE`]: license,
    "node_modules/shadcn/package.json":
      '{"version":"4.23.0","type":"module","main":"dist/index.js"}',
    "node_modules/shadcn/dist/index.js": `
      import { readFileSync } from "node:fs";
      import path from "node:path";
      const args = process.argv.slice(2);
      const cwd = args[args.indexOf("--cwd") + 1];
      const config = JSON.parse(readFileSync(path.join(cwd, "components.json")));
      const alias = "@/features/core/ui/vendor/audiocn";
      if (!Object.values(config.aliases).every(value => value.startsWith(alias))) process.exit(4);
      if (!args.includes("--dry-run") || !args.includes("@audiocn/use-audio")) process.exit(5);
      const files = { "hooks/use-audio.ts": ${JSON.stringify(source)}, "lib/helper.ts": ${JSON.stringify(helper)}, "seed.css": ":root { --meter-ok: green; }\\n" };
      for (const [name, content] of Object.entries(files)) {
        const lines = content.split("\\n");
        console.log("├ src/features/core/ui/vendor/audiocn/" + name + " (create) " + lines.length + " lines");
        for (const line of lines) console.log("│ │ " + line);
      }
    `,
    ...changes,
  };
  await mkdir(path.join(directory, "frontend/node_modules"), {
    recursive: true,
  });
  for (const [filename, content] of Object.entries(files)) {
    if (content === null) {
      continue;
    }
    const target = path.join(directory, filename);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return { directory, requests };
}

async function run(
  directory: string,
  script = "check-vendor.ts",
  extra: string[] = [],
) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, [
        path.join(root, "scripts", script),
        "--root",
        directory,
        ...extra,
      ]);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (data) => {
        stdout += data;
      });
      child.stderr.on("data", (data) => {
        stderr += data;
      });
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
    },
  );
}

test("checks both vendor lists, cyclic dependencies and all generated bytes", async (context) => {
  const { directory, requests } = await fixture(context);
  const result = await run(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 2 @audiocn files with CLI 4.23.0/);
  assert.deepEqual(requests, ["use-audio", "core"]);
});

test("an empty vendor list needs no CLI or registry connection", async (context) => {
  const { directory, requests } = await fixture(context, {
    "scripts/vendor-components.json": "[]",
    "scripts/vendor-components.project.json": null,
    [`${vendor}hooks/use-audio.ts`]: null,
    [`${vendor}lib/helper.ts`]: null,
    [`${vendor}LICENSE`]: null,
    "node_modules/shadcn/package.json": null,
  });
  const result = await run(directory);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(requests, []);
});

test("rejects missing, changed, extra and reformatted source bytes", async (context) => {
  for (const changes of [
    { [`${vendor}hooks/use-audio.ts`]: null },
    {
      [`${vendor}hooks/use-audio.ts`]: source.replace('"use client";\n\n', ""),
    },
    { [`${vendor}lib/helper.ts`]: helper + "\n" },
    { [`${vendor}extra.ts`]: "export {};\n" },
  ]) {
    const { directory } = await fixture(context, changes);
    const result = await run(directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Generated @audiocn files differ/);
  }
});

test("rejects a missing or changed pinned LICENSE", async (context) => {
  for (const content of [null, "MIT License\n", license + "\n"]) {
    const { directory } = await fixture(context, {
      [`${vendor}LICENSE`]: content,
    });
    const result = await run(directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /@audiocn LICENSE is missing or changed/);
  }
});

test("fails before installing a new direct or transitive npm package", async (context) => {
  for (const [name, dependencies] of [
    ["use-audio", { dependencies: ["unapproved"] }],
    ["core", { devDependencies: ["@scope/unapproved@1.0.0"] }],
  ] as const) {
    const { directory } = await fixture(
      context,
      {},
      { [name]: { type: "registry:hook", ...dependencies } },
    );
    const before = await readFile(
      path.join(directory, "frontend/package.json"),
      "utf8",
    );
    const result = await run(directory, "install-vendor.ts");
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /needs approval for npm package.*No files or packages were installed/,
    );
    assert.equal(
      await readFile(path.join(directory, "frontend/package.json"), "utf8"),
      before,
    );
    assert.equal(
      await readFile(
        path.join(directory, vendor, "hooks/use-audio.ts"),
        "utf8",
      ),
      source,
    );
  }
});

test("accepts approved npm packages with registry version specifiers", async (context) => {
  const { directory } = await fixture(
    context,
    {},
    { core: { type: "registry:lib", dependencies: ["react@19.0.0"] } },
  );
  const result = await run(directory);
  assert.equal(result.status, 0, result.stderr);
});

test("keeps registry theme output out of the installed audio logic", async (context) => {
  const { directory } = await fixture(
    context,
    {},
    {
      core: {
        type: "registry:lib",
        cssVars: { light: { "meter-ok": "green" } },
      },
    },
  );
  const result = await run(directory);
  assert.equal(result.status, 0, result.stderr);
  await assert.rejects(readFile(path.join(directory, vendor, "seed.css")), {
    code: "ENOENT",
  });
});

test("rejects visuals, explicit file targets and outside registry dependencies", async (context) => {
  for (const item of [
    { type: "registry:ui" },
    { type: "registry:style" },
    {
      type: "registry:lib",
      files: [{ type: "registry:ui", path: "audio.tsx" }],
    },
    {
      type: "registry:hook",
      files: [
        { type: "registry:hook", path: "audio.ts", target: "../../outside.ts" },
      ],
    },
    { type: "registry:lib", registryDependencies: ["@coss/button"] },
    {
      type: "registry:hook",
      registryDependencies: ["https://example.com/part.json"],
    },
  ]) {
    const { directory } = await fixture(context, {}, { "use-audio": item });
    const result = await run(directory);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /Install only unchanged hooks|Unknown vendor item|Check registry dependency/,
    );
  }
});

test("rejects invalid lists and unlisted audiocn files", async (context) => {
  for (const list of [
    "{}",
    '["@other/audio"]',
    '["@audiocn/../outside"]',
    "[1]",
    "[]",
  ]) {
    const { directory } = await fixture(context, {
      "scripts/vendor-components.json": list,
      "scripts/vendor-components.project.json": "[]",
    });
    const result = await run(directory);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /must be an array|Unknown vendor item|Unexpected @audiocn files/,
    );
  }
});

test("rejects a wrong CLI version and links inside copied source", async (context) => {
  const { directory } = await fixture(context, {
    "node_modules/shadcn/package.json":
      '{"version":"4.22.0","main":"dist/index.js"}',
  });
  const wrongCli = await run(directory);
  assert.equal(wrongCli.status, 1);
  assert.match(wrongCli.stderr, /does not match the pin/);
  const target = path.join(directory, vendor, "hooks/use-audio.ts");
  await rm(target);
  await symlink(path.join(directory, "frontend/package.json"), target);
  const link = await run(directory);
  assert.equal(link.status, 1);
  assert.match(link.stderr, /Not a vendor source file/);
});
