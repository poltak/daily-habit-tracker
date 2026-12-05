import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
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
import { vendorRegistries } from "./vendor-registry.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
// One test runs the installed shadcn CLI against this fixture, so the fixture
// pin must follow the root package.json, or each shadcn update fails it.
const shadcnPin: string = JSON.parse(
  await readFile(path.join(root, "package.json"), "utf8"),
).devDependencies.shadcn;
const shadcnLicense = `MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
const source = "export const Part = true;\n";
const audiocnLicense = `MIT License

Copyright (c) 2026 OrcDev

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

---

\`public/sounds/peon-work-work.wav\`, the "Work, work" line used by a sound pad on the audiocn.dev home page, is from Warcraft III. Warcraft is a trademark of Blizzard Entertainment, Inc., which owns the recording. It is not covered by the MIT licence above, is not part of the registry, and is not installed by the shadcn CLI.
`;

async function fixture(
  context: TestContext,
  project = false,
  items: Record<string, unknown> = {},
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ui-add-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const server = createServer((request, response) => {
    const name = request.url?.slice(1).replace(/\.json$/, "") ?? "";
    const item =
      items[name] ??
      (name.endsWith("/missing")
        ? undefined
        : {
            name: name.split("/").at(-1),
            type: name.startsWith("audiocn/") ? "registry:hook" : "registry:ui",
            cssVars: { light: { background: "white" } },
            files: [
              {
                path: "registry/base-mira/ui/part.tsx",
                type: name.startsWith("audiocn/")
                  ? "registry:hook"
                  : "registry:ui",
                content: source,
              },
            ],
          });
    response.statusCode = item ? 200 : 404;
    response.end(JSON.stringify(item ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cossLicense = await readFile(
    path.join(root, "client/src/features/core/ui/coss/LICENSE"),
    "utf8",
  );
  const files: Record<string, string> = {
    "package.json": JSON.stringify({
      type: "module",
      devDependencies: { shadcn: shadcnPin },
    }),
    "client/package.json": '{"dependencies":{"react":"19.0.0"}}',
    "client/components.json": JSON.stringify({
      style: "base-mira",
      tailwind: {},
      registries: {
        "@coss": `${url}/coss/{name}.json`,
        "@audiocn": `${url}/audiocn/{name}.json`,
        "@shadcn": `${url}/shadcn/{name}.json`,
      },
    }),
    "scripts/coss-components.json": '["existing"]',
    "scripts/coss-components.project.json": "[]",
    "scripts/vendor-components.json": "[]",
    "scripts/vendor-components.project.json": "[]",
    "node_modules/shadcn/package.json": JSON.stringify({
      version: shadcnPin,
      type: "module",
      main: "dist/index.js",
    }),
    "licenses.mjs": `
      const original = globalThis.fetch;
      globalThis.fetch = (url, options) => {
        if (String(url).includes("cosscom/ui/main/LICENSE")) return Promise.resolve(new Response(${JSON.stringify(cossLicense)}));
        if (String(url).includes("shadcn-ui/ui/main/LICENSE.md")) return Promise.resolve(new Response(${JSON.stringify(shadcnLicense)}));
        if (String(url).includes("audiocn/ui/main/license.md")) return Promise.resolve(new Response(${JSON.stringify(audiocnLicense)}));
        return original(url, options);
      };
    `,
    "node_modules/shadcn/dist/index.js": `
      import { readFileSync } from "node:fs";
      import path from "node:path";
      const args = process.argv.slice(2);
      const cwd = args[args.indexOf("--cwd") + 1];
      const config = JSON.parse(readFileSync(path.join(cwd, "components.json")));
      if (!args.includes("--dry-run")) process.exit(4);
      const emit = (name, content) => {
        const lines = content.split("\\n");
        console.log("├ " + name + " (create) " + lines.length + " lines");
        for (const line of lines) console.log("│ │ " + line);
      };
      if (args[1].endsWith("shadcn-source.json")) {
        if (config.registries["@shadcn"]) process.exit(5);
        const item = JSON.parse(readFileSync(args[1]));
        for (const file of item.files) emit(file.target ?? "src/features/core/ui/vendor/shadcn/" + path.basename(file.path), file.content);
      } else if (args[1].startsWith("@audiocn/")) {
        emit("src/features/core/ui/vendor/audiocn/hooks/part.ts", ${JSON.stringify(source)});
      } else {
        emit(config.tailwind.css, ":root { --background: white; }\\n");
        emit("src/features/core/ui/coss/part.tsx", ${JSON.stringify(source)});
      }
    `,
  };
  if (project) {
    files["template-version.json"] = "{}";
  }
  for (const [filename, content] of Object.entries(files)) {
    const target = path.join(directory, filename);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  await mkdir(path.join(directory, "client/node_modules"), {
    recursive: true,
  });
  await mkdir(path.join(directory, "docs/agents"), { recursive: true });
  return directory;
}

async function run(directory: string, names: string[], script = "ui-add.ts") {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(
        process.execPath,
        [path.join(root, "scripts", script), "--root", directory, ...names],
        {
          env: {
            ...process.env,
            NODE_OPTIONS: `--import=${path.join(directory, "licenses.mjs")}`,
          },
        },
      );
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

async function snapshot(directory: string) {
  const files = (
    await readdir(directory, { recursive: true, withFileTypes: true })
  ).filter((entry) => entry.isFile());
  return (
    await Promise.all(
      files.map(async (entry) => [
        path.relative(directory, path.join(entry.parentPath, entry.name)),
        await readFile(path.join(entry.parentPath, entry.name), "utf8"),
      ]),
    )
  ).toSorted((left, right) => left[0]!.localeCompare(right[0]!));
}

test("adds coss parts to the template or project list and preserves existing names", async (context) => {
  for (const project of [false, true]) {
    const directory = await fixture(context, project);
    const result = await run(directory, ["@coss/chat", "@coss/chat"]);
    assert.equal(result.status, 0, result.stderr);
    const list = `scripts/coss-components${project ? ".project" : ""}.json`;
    assert.equal(
      await readFile(path.join(directory, list), "utf8"),
      project ? '["chat"]\n' : '["existing", "chat"]\n',
    );
    assert.deepEqual(
      JSON.parse(await readFile(path.join(directory, list), "utf8")),
      project ? ["chat"] : ["existing", "chat"],
    );
    if (project) {
      assert.equal(
        await readFile(
          path.join(directory, "scripts/coss-components.json"),
          "utf8",
        ),
        '["existing"]',
      );
    }
    assert.equal(
      await readFile(
        path.join(directory, "client/src/features/core/ui/coss/part.tsx"),
        "utf8",
      ),
      source,
    );
  }
});

test("rejects missing direct and transitive npm packages before any file or list changes", async (context) => {
  for (const project of [false, true]) {
    for (const registry of ["coss", "audiocn", "shadcn"]) {
      for (const transitive of [false, true]) {
        const directory = await fixture(context, project, {
          [`${registry}/new`]: {
            type: registry === "audiocn" ? "registry:hook" : "registry:ui",
            ...(transitive
              ? {
                  registryDependencies: [
                    registry === "shadcn" ? "nested" : `@${registry}/nested`,
                  ],
                }
              : { dependencies: ["motion@14.0.0"] }),
          },
          [`${registry}/nested`]: {
            type: registry === "audiocn" ? "registry:hook" : "registry:ui",
            devDependencies: ["@scope/unapproved@1.0.0"],
          },
        });
        const before = await snapshot(directory);
        const result = await run(directory, [
          "@coss/valid",
          `@${registry}/new`,
        ]);
        assert.equal(result.status, 1);
        assert.match(
          result.stderr,
          transitive
            ? /needs approval for npm package @scope\/unapproved@1.0.0/
            : /needs approval for npm package motion@14.0.0/,
        );
        assert.deepEqual(await snapshot(directory), before);
      }
    }
  }
});

test("adds several registries together and keeps the template lists in a project", async (context) => {
  for (const project of [false, true]) {
    const directory = await fixture(context, project);
    const pkg = await readFile(
      path.join(directory, "client/package.json"),
      "utf8",
    );
    const result = await run(directory, [
      "@coss/chat",
      "@audiocn/use-audio",
      "@shadcn/part",
    ]);
    assert.equal(result.status, 0, result.stderr);
    const list = `scripts/vendor-components${project ? ".project" : ""}.json`;
    assert.deepEqual(
      JSON.parse(await readFile(path.join(directory, list), "utf8")),
      ["@audiocn/use-audio", "@shadcn/part"],
    );
    assert.equal(
      await readFile(path.join(directory, "client/package.json"), "utf8"),
      pkg,
    );
    assert.equal(
      await readFile(
        path.join(
          directory,
          "client/src/features/core/ui/vendor/audiocn/hooks/part.ts",
        ),
        "utf8",
      ),
      source,
    );
    const check = await run(directory, [], "check-vendor.ts");
    assert.equal(check.status, 0, check.stderr);
  }
});

test("rejects unknown registries, missing names, unsafe names and empty input without writes", async (context) => {
  for (const names of [
    [],
    ["@unknown/part"],
    ["@coss/missing"],
    ["@shadcn/missing"],
    ["@audiocn/missing"],
    ["@coss/../part"],
  ]) {
    const directory = await fixture(context);
    const before = await snapshot(directory);
    const result = await run(directory, names);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unknown|Use pnpm run ui:add/);
    assert.deepEqual(await snapshot(directory), before);
  }
});

test("installs Base UI shadcn parts, blocks and charts with their byte check and license", async (context) => {
  for (const project of [false, true]) {
    const directory = await fixture(context, project, {
      "shadcn/block": {
        type: "registry:block",
        registryDependencies: ["part"],
        files: [
          {
            type: "registry:page",
            path: "registry/base-mira/blocks/example/page.tsx",
            target: "app/example/page.tsx",
            content: source,
          },
          {
            type: "registry:file",
            path: "registry/base-mira/blocks/example/data.json",
            target: "app/example/data.json",
            content: "[]\n",
          },
        ],
      },
      "shadcn/chart": {
        type: "registry:component",
        registryDependencies: ["@shadcn/part"],
        files: [
          {
            type: "registry:component",
            path: "registry/base-mira/charts/chart.tsx",
            content: source,
          },
        ],
      },
    });
    const result = await run(directory, ["@shadcn/block", "@shadcn/chart"]);
    assert.equal(result.status, 0, result.stderr);
    const list = `scripts/vendor-components${project ? ".project" : ""}.json`;
    assert.deepEqual(
      JSON.parse(await readFile(path.join(directory, list), "utf8")),
      ["@shadcn/block", "@shadcn/chart"],
    );
    if (project) {
      assert.equal(
        await readFile(
          path.join(directory, "scripts/vendor-components.json"),
          "utf8",
        ),
        "[]",
      );
    }
    const vendor = path.join(
      directory,
      "client/src/features/core/ui/vendor/shadcn",
    );
    assert.equal(
      await readFile(path.join(vendor, "app/example/page.tsx"), "utf8"),
      source,
    );
    assert.equal(
      await readFile(path.join(vendor, "LICENSE"), "utf8"),
      shadcnLicense,
    );
    const check = await run(directory, [], "check-vendor.ts");
    assert.equal(check.status, 0, check.stderr);
    for (const [filename, content] of [
      ["chart.tsx", source + "\n"],
      ["extra.tsx", source],
      ["LICENSE", "MIT\n"],
    ]) {
      await writeFile(path.join(vendor, filename!), content!);
      const changed = await run(directory, [], "check-vendor.ts");
      assert.equal(changed.status, 1);
      assert.match(
        changed.stderr,
        /Generated @shadcn files differ|LICENSE is missing or changed/,
      );
      if (filename === "extra.tsx") {
        await rm(path.join(vendor, filename));
      } else {
        await writeFile(
          path.join(vendor, filename!),
          filename === "LICENSE" ? shadcnLicense : source,
        );
      }
    }
    await rm(path.join(vendor, "chart.tsx"));
    const missing = await run(directory, [], "check-vendor.ts");
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Generated @shadcn files differ/);
  }
});

test("rejects unsafe shadcn targets and unsupported item types without writes", async (context) => {
  for (const item of [
    { type: "registry:style" },
    { type: "registry:ui", registryDependencies: ["@coss/button"] },
    ...[
      "../outside.tsx",
      "/tmp/outside.tsx",
      "app/../outside.tsx",
      "app\\outside.tsx",
    ].map((target) => ({
      type: "registry:block",
      files: [
        { path: "page.tsx", type: "registry:page", target, content: source },
      ],
    })),
  ]) {
    const directory = await fixture(context, true, { "shadcn/unsafe": item });
    const before = await snapshot(directory);
    const result = await run(directory, ["@shadcn/unsafe"]);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /Unsafe shadcn file target|Install only Base UI|Unknown vendor item/,
    );
    assert.deepEqual(await snapshot(directory), before);
  }
});

test("keeps the Base UI shadcn registry URL pinned", () => {
  assert.equal(
    vendorRegistries["@shadcn"].url,
    "https://ui.shadcn.com/r/styles/base-mira/{name}.json",
  );
});

test("uses the pinned real CLI to keep shadcn block targets inside the vendor folder", async (context) => {
  const directory = await fixture(context, false, {
    "shadcn/block": {
      type: "registry:block",
      files: [
        {
          type: "registry:page",
          path: "registry/base-mira/blocks/example/page.tsx",
          target: "app/example/page.tsx",
          content: source,
        },
        {
          type: "registry:file",
          path: "registry/base-mira/blocks/example/data.json",
          target: "app/example/data.json",
          content: "[]\n",
        },
      ],
    },
  });
  const config = JSON.parse(
    await readFile(path.join(root, "client/components.json"), "utf8"),
  );
  const fixtureConfig = JSON.parse(
    await readFile(path.join(directory, "client/components.json"), "utf8"),
  );
  await writeFile(
    path.join(directory, "client/components.json"),
    JSON.stringify({ ...config, registries: fixtureConfig.registries }),
  );
  await rm(path.join(directory, "node_modules"), { recursive: true });
  await symlink(
    path.join(root, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );
  const result = await run(directory, ["@shadcn/block"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(
    result.stdout,
    /vendor\/shadcn\/app\/example\/page\.tsx/,
    result.stdout + result.stderr,
  );
  assert.equal(
    await readFile(
      path.join(
        directory,
        "client/src/features/core/ui/vendor/shadcn/app/example/page.tsx",
      ),
      "utf8",
    ),
    source,
  );
  assert.equal(
    await readFile(
      path.join(
        directory,
        "client/src/features/core/ui/vendor/shadcn/app/example/data.json",
      ),
      "utf8",
    ),
    "[]\n",
  );
});
