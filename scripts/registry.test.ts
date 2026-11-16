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
  items = [item("template-part", "registry")],
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "registry-check-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    path.join(directory, "registry.json"),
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
  return directory;
}

test("builds each template part without replacing another", async (context) => {
  const names = ["first-part", "second-part"];
  const directory = await fixture(
    context,
    names.map((name) => item(name, "registry")),
  );
  await symlink(
    path.join(root, "node_modules"),
    path.join(directory, "node_modules"),
  );
  await writeFile(path.join(directory, "package.json"), '{"private":true}');
  const output = path.join(directory, "built");
  await buildRegistries(directory, output);
  for (const name of names) {
    const built = JSON.parse(
      await readFile(path.join(output, `${name}.json`), "utf8"),
    ) as BuiltItem;
    assert.equal(built.files[0]!.content, "export const Part = true;\n");
  }
});

test("rejects duplicate item names", async (context) => {
  const directory = await fixture(context, [
    item("shared", "registry"),
    item("shared", "registry"),
  ]);
  await assert.rejects(
    readRegistries(directory),
    /Duplicate registry item name: shared/,
  );
});

test("the registry lists only files in its own folder", async (context) => {
  for (const layer of ["components", "registry/../components"]) {
    const directory = await fixture(context, [item("wrong", layer)]);
    await assert.rejects(
      readRegistries(directory),
      /must be in|Add this part to registry.json/,
    );
  }
});

test("rejects unlisted source and source links outside its folder", async (context) => {
  const directory = await fixture(context);
  const source = path.join(directory, ui, "registry/template-part.tsx");
  await writeFile(
    path.join(directory, ui, "registry/extra.ts"),
    "export {};\n",
  );
  await assert.rejects(
    readRegistries(directory),
    /Add this part to registry.json/,
  );
  await rm(path.join(directory, ui, "registry/extra.ts"));
  await rm(source);
  await symlink(path.join(directory, "registry.json"), source);
  await assert.rejects(readRegistries(directory), /must not link outside/);
});

test("accepts an empty registry without a source folder", async (context) => {
  const directory = await fixture(context, []);
  const registries = await readRegistries(directory);
  assert.deepEqual(registries[0]!.items, []);
});
