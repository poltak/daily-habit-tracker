import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { buildRegistries, readRegistries } from "./check-registry.ts";
import type { RegistryItem } from "./check-registry.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const ui = "frontend/src/features/core/ui";

interface BuiltItem extends RegistryItem {
  files: { path: string; target?: string; content: string }[];
}

test("the registry builds every WorldBrain part from its source", async () => {
  const output = await mkdtemp(path.join(os.tmpdir(), "worldbrain-registry-"));
  try {
    const registries = await buildRegistries(root, output);
    for (const item of registries.flatMap((registry) => registry.items)) {
      const built = JSON.parse(
        await readFile(path.join(output, `${item.name}.json`), "utf8"),
      ) as BuiltItem;
      assert.equal(built.name, item.name);
      assert.equal(built.type, item.type);
      assert.deepEqual(built.dependencies, item.dependencies);
      assert.deepEqual(built.registryDependencies, item.registryDependencies);
      assert.equal(built.files.length, item.files.length);
      for (const file of built.files) {
        const source = item.files.find((entry) => entry.path === file.path);
        assert.ok(source);
        assert.equal(file.target, source.target);
        assert.equal(
          file.content,
          await readFile(path.join(root, file.path), "utf8"),
        );
      }
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

const item = (name: string, layer: string): RegistryItem => ({
  name,
  type: "registry:ui",
  files: [{ path: `${ui}/${layer}/${name}.tsx`, type: "registry:ui" }],
});

async function fixture(
  context: TestContext,
  template = [item("template-part", "registry")],
  project = [item("project-part", "project-registry")],
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "registry-check-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  for (const [filename, items] of [
    ["registry.json", template],
    ["registry.project.json", project],
  ] as const) {
    await writeFile(
      path.join(directory, filename),
      JSON.stringify({ name: "test", homepage: "https://example.com", items }),
    );
    for (const entry of items) {
      for (const file of entry.files) {
        await mkdir(path.dirname(path.join(directory, file.path)), {
          recursive: true,
        });
        await writeFile(
          path.join(directory, file.path),
          "export const Part = true;\n",
        );
      }
    }
  }
  return directory;
}

test("builds template and project parts without replacing either", async (context) => {
  const directory = await fixture(context);
  await symlink(
    path.join(root, "node_modules"),
    path.join(directory, "node_modules"),
  );
  await writeFile(path.join(directory, "package.json"), '{"private":true}');
  const output = path.join(directory, "built");
  await buildRegistries(directory, output);
  for (const name of ["template-part", "project-part"]) {
    const built = JSON.parse(
      await readFile(path.join(output, `${name}.json`), "utf8"),
    ) as BuiltItem;
    assert.equal(built.files[0]!.content, "export const Part = true;\n");
  }
});

test("rejects duplicate item names across the two registries", async (context) => {
  const directory = await fixture(
    context,
    [item("shared", "registry")],
    [item("shared", "project-registry")],
  );
  await assert.rejects(
    readRegistries(directory),
    /Duplicate registry item name: shared/,
  );
});

test("each registry lists only files in its own sibling folder", async (context) => {
  for (const [template, project] of [
    [[item("wrong", "project-registry")], []],
    [[], [item("wrong", "registry")]],
    [[item("wrong", "registry/../project-registry")], []],
  ] as [RegistryItem[], RegistryItem[]][]) {
    const directory = await fixture(context, template, project);
    await assert.rejects(
      readRegistries(directory),
      /must be in|Add this part to registry.json/,
    );
  }
});

test("rejects unlisted project source and source links outside its folder", async (context) => {
  const directory = await fixture(context);
  const source = path.join(directory, ui, "project-registry/project-part.tsx");
  await writeFile(
    path.join(directory, ui, "project-registry/extra.ts"),
    "export {};\n",
  );
  await assert.rejects(
    readRegistries(directory),
    /Add this part to registry.project.json/,
  );
  await rm(path.join(directory, ui, "project-registry/extra.ts"));
  await rm(source);
  await symlink(path.join(directory, "registry.json"), source);
  await assert.rejects(readRegistries(directory), /must not link outside/);
});

test("tells older projects to move their parts out of the template registry", async (context) => {
  const directory = await fixture(context, [], []);
  execFileSync("git", ["init", "--quiet"], { cwd: directory });
  execFileSync("git", ["add", "registry.json"], { cwd: directory });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "Template registry",
    ],
    { cwd: directory },
  );
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: directory,
    encoding: "utf8",
  }).trim();
  await writeFile(
    path.join(directory, "template-version.json"),
    JSON.stringify({ commit }),
  );
  await mkdir(path.join(directory, ui, "registry"), { recursive: true });
  await writeFile(
    path.join(directory, ui, "registry/legacy.tsx"),
    "export {};\n",
  );
  await writeFile(
    path.join(directory, "registry.json"),
    JSON.stringify({ items: [item("legacy", "registry")] }),
  );
  await assert.rejects(
    readRegistries(directory),
    /Move project item legacy to registry.project.json/,
  );
});
