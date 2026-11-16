import { execFileSync } from "node:child_process";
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
    const text = await readFile(path.join(root, filename), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (filename === "registry.project.json" && error.code === "ENOENT") {
          return undefined;
        }
        throw error;
      },
    );
    const registry = JSON.parse(text ?? '{"items":[]}') as {
      items: RegistryItem[];
    };
    if (!Array.isArray(registry.items)) {
      throw new Error(`${filename}: items must be an array.`);
    }
    const directory = `frontend/src/features/core/ui/${layer}/`;
    const supportFiles =
      filename === "registry.json"
        ? new Set([
            "frontend/src/features/core/ui/error-tracking-provider.tsx",
            "frontend/src/features/core/ui/errors-logic.ts",
          ])
        : new Set<string>();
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
          (!file.path.startsWith(directory) && !supportFiles.has(file.path)) ||
          path.posix.normalize(file.path) !== file.path ||
          file.path.includes("\\")
        ) {
          throw new Error(
            `${filename}: ${file.path} must be in ${directory}. Move project items to registry.project.json and project-registry/.`,
          );
        }
        const resolved = await realpath(path.join(root, file.path));
        const allowedDirectory = supportFiles.has(file.path)
          ? path.dirname(path.join(root, file.path))
          : path.resolve(root, directory);
        if (!resolved.startsWith(allowedDirectory + path.sep)) {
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
    if (text !== undefined) {
      registries.push({ filename, ...registry });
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
