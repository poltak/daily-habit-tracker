import assert from "node:assert/strict";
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
const ui = "client/src/features/core/ui";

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

test("accepts a template registry item that a sync adds", async (context) => {
  const directory = await fixture(context, [], []);
  await writeFile(
    path.join(directory, "template-version.json"),
    JSON.stringify({ commit: "0000000000000000000000000000000000000000" }),
  );
  await mkdir(path.join(directory, ui, "registry"), { recursive: true });
  await writeFile(
    path.join(directory, ui, "registry/added.tsx"),
    "export {};\n",
  );
  await writeFile(
    path.join(directory, "registry.json"),
    JSON.stringify({ items: [item("added", "registry")] }),
  );
  const registries = await readRegistries(directory);
  assert.deepEqual(
    registries[0]!.items.map((entry) => entry.name),
    ["added"],
  );
});

test("a missing project registry is empty and creates no placeholder", async (context) => {
  const directory = await fixture(
    context,
    [item("template-part", "registry")],
    [],
  );
  await rm(path.join(directory, "registry.project.json"));
  const registries = await readRegistries(directory);
  assert.deepEqual(
    registries.map((registry) => registry.filename),
    ["registry.json"],
  );
  await symlink(
    path.join(root, "node_modules"),
    path.join(directory, "node_modules"),
  );
  await writeFile(path.join(directory, "package.json"), '{"private":true}');
  const output = path.join(directory, "built");
  await buildRegistries(directory, output);
  assert.ok(await readFile(path.join(output, "template-part.json"), "utf8"));
  await assert.rejects(
    readFile(path.join(directory, "registry.project.json")),
    { code: "ENOENT" },
  );
});

test("an absent project catalog does not hide unlisted project source", async (context) => {
  const directory = await fixture(context);
  await rm(path.join(directory, "registry.project.json"));
  await assert.rejects(
    readRegistries(directory),
    /Add this part to registry.project.json/,
  );
});

test("includes the error sidebar provider and Logic in the template install", async (context) => {
  const sidebar = item("errors-sidebar-entry", "registry");
  sidebar.files.push(
    {
      path: `${ui}/registry/errors/error-tracking-provider.tsx`,
      type: "registry:ui",
    },
    { path: `${ui}/registry/errors/errors-logic.ts`, type: "registry:ui" },
  );
  const directory = await fixture(context, [sidebar], []);
  const registries = await readRegistries(directory);
  assert.deepEqual(registries[0]?.items[0]?.files, sidebar.files);
});

test("an older frontend registry gives exact migration paths before building", async (context) => {
  const directory = await fixture(context);
  await writeFile(
    path.join(directory, "client/registry.json"),
    JSON.stringify({ items: [item("old-part", "registry/audio")] }),
  );
  await assert.rejects(
    buildRegistries(directory, path.join(directory, "built")),
    (error: Error) => {
      assert.match(
        error.message,
        /client\/registry.json to registry.project.json at the repository root/,
      );
      assert.match(
        error.message,
        /ui\/registry\/<group>\/ to client\/src\/features\/core\/ui\/project-registry\/<group>\//,
      );
      assert.match(
        error.message,
        /files\[\].path, files\[\].target, and imports/,
      );
      return true;
    },
  );
});

test("rejects a local import supplied only by an unrelated registry item", async (context) => {
  const directory = await fixture(
    context,
    [item("history", "registry"), item("logic", "registry")],
    [],
  );
  await writeFile(
    path.join(directory, ui, "registry/history.tsx"),
    'import { Part } from "./logic.js";\nexport { Part };\n',
  );
  await assert.rejects(
    readRegistries(directory),
    /history:.*imports .+outside its files/,
  );
});
