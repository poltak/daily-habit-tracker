import { execFileSync, spawnSync } from "node:child_process";
import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export interface RegistryItem {
  name: string;
  type: string;
  dependencies?: string[];
  registryDependencies?: string[];
  files: { path: string; target?: string; type?: string }[];
}

export async function readRegistries(root: string) {
  root = await realpath(root);
  const names = new Set<string>();
  const registries = [];
  for (const [filename, layer] of [
    ["registry.json", "registry"],
    ["registry.project.json", "project-registry"],
  ] as const) {
    const registry = JSON.parse(
      await readFile(path.join(root, filename), "utf8"),
    ) as { items: RegistryItem[] };
    const directory = `frontend/src/features/core/ui/${layer}/`;
    const sources = new Set<string>();
    for (const item of registry.items) {
      if (names.has(item.name)) {
        throw new Error(
          `Duplicate registry item name: ${item.name}. Use a different name in ${filename}.`,
        );
      }
      names.add(item.name);
      for (const file of item.files) {
        if (
          !file.path.startsWith(directory) ||
          path.posix.normalize(file.path) !== file.path ||
          file.path.includes("\\")
        ) {
          throw new Error(
            `${filename}: ${file.path} must be in ${directory}. Move project items to registry.project.json and project-registry/.`,
          );
        }
        const resolved = await realpath(path.join(root, file.path));
        if (!resolved.startsWith(path.resolve(root, directory) + path.sep)) {
          throw new Error(
            `${filename}: ${file.path} must not link outside ${directory}.`,
          );
        }
        sources.add(file.path);
      }
    }
    for (const file of await readdir(path.join(root, directory), {
      recursive: true,
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    })) {
      if (/\.(tsx?|css)$/.test(file) && !sources.has(directory + file)) {
        throw new Error(
          `${directory}${file}: Add this part to ${filename}. Move project items out of registry.json into registry.project.json and project-registry/.`,
        );
      }
    }
    registries.push({ filename, ...registry });
  }
  const version = await readFile(
    path.join(root, "template-version.json"),
    "utf8",
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  if (version) {
    const { commit } = JSON.parse(version) as { commit: string };
    const baseline = spawnSync("git", ["show", `${commit}:registry.json`], {
      cwd: root,
      encoding: "utf8",
    });
    if (baseline.status !== 0) {
      throw new Error(
        "Cannot read the template registry at template-version.json's commit. Fetch the template history before checking registries.",
      );
    }
    const template = JSON.parse(baseline.stdout) as { items: RegistryItem[] };
    const templateNames = new Set(template.items.map((item) => item.name));
    for (const item of registries[0]!.items) {
      if (!templateNames.has(item.name)) {
        throw new Error(
          `registry.json: Move project item ${item.name} to registry.project.json and its files to project-registry/. The template registry is template-owned.`,
        );
      }
    }
  }
  return registries;
}

export async function buildRegistries(root: string, output: string) {
  const registries = await readRegistries(root);
  for (const registry of registries) {
    execFileSync(
      "pnpm",
      ["exec", "shadcn", "build", registry.filename, "--output", output],
      { cwd: root, stdio: "pipe" },
    );
  }
  return registries;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: { root: { type: "string" }, output: { type: "string" } },
  });
  const root = path.resolve(
    values.root ?? fileURLToPath(new URL("..", import.meta.url)),
  );
  try {
    await buildRegistries(
      root,
      path.resolve(root, values.output ?? ".cache/registry"),
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
