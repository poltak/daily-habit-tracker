import { spawnSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { sourceFiles } from "./coss-source.ts";

export type Registry = "coss" | "shadcn";
export const licenseUrl =
  "https://raw.githubusercontent.com/cosscom/ui/main/LICENSE";
const cssSeed =
  '@import "tailwindcss";\n@import "tw-animate-css";\n@import "shadcn/tailwind.css";\n@source "../../../";\n@custom-variant dark (&:is(.dark *));\n';

export async function registryList(root: string, registry: Registry) {
  const lists = await Promise.all(
    [false, true].map(async (project) => {
      const filename = `scripts/${registry}-components${project ? ".project" : ""}.json`;
      const content = await readFile(path.join(root, filename), "utf8").catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT" && (project || registry === "coss")) {
            return "[]";
          }
          throw error;
        },
      );
      const names: unknown = JSON.parse(content);
      if (
        !Array.isArray(names) ||
        !names.every(
          (name: unknown) =>
            typeof name === "string" && /^[a-z0-9-]+$/.test(name),
        )
      ) {
        throw new Error(`${filename} must be an array of registry names.`);
      }
      return names as string[];
    }),
  );
  return [...new Set(lists.flat())];
}

export async function registryText(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    throw new Error(`Cannot read ${url}: HTTP ${response.status}.`);
  }
  return response.text();
}

interface Item {
  dependencies?: string[];
  devDependencies?: string[];
  registryDependencies?: string[];
}

export async function generateRegistry(
  root: string,
  registry: Registry,
  names: string[],
) {
  const project = JSON.parse(
    await readFile(path.join(root, "package.json"), "utf8"),
  );
  const pin: string = project.devDependencies?.shadcn ?? "";
  if (!/^\d+\.\d+\.\d+$/.test(pin)) {
    throw new Error("Pin shadcn to an exact dev dependency in package.json.");
  }
  const cli = createRequire(path.join(root, "package.json")).resolve("shadcn");
  const installed = JSON.parse(
    await readFile(path.resolve(path.dirname(cli), "../package.json"), "utf8"),
  );
  if (installed.version !== pin) {
    throw new Error(
      `shadcn ${installed.version} does not match the pin ${pin}. Run pnpm install.`,
    );
  }
  const frontend = path.join(root, "frontend");
  const temporary = await mkdtemp(
    path.join(os.tmpdir(), `${registry}-generate-`),
  );
  try {
    const pkg = JSON.parse(
      await readFile(path.join(frontend, "package.json"), "utf8"),
    );
    const config = JSON.parse(
      await readFile(path.join(frontend, "components.json"), "utf8"),
    );
    const directory = `src/features/core/ui/${registry}`;
    config.aliases = {
      components: `@/features/core/ui/${registry}`,
      ui: `@/features/core/ui/${registry}`,
      utils:
        registry === "coss"
          ? "@/features/core/ui/coss/lib/utils"
          : "@/features/core/utils/cn",
      lib: `@/features/core/ui/${registry}/lib`,
      hooks: `@/features/core/ui/${registry}`,
    };
    config.tailwind.css = `src/features/core/ui/${registry}.css`;
    config.registries = {
      "@coss": "https://coss.com/ui/r/{name}.json",
      ...config.registries,
    };
    const registryUrl = (name: string) =>
      config.registries["@coss"].replace("{name}", name);
    let requested = names;
    if (registry === "coss") {
      const seen = new Set<string>();
      const checkPackages = async (name: string): Promise<void> => {
        if (seen.has(name)) {
          return;
        }
        seen.add(name);
        const item: Item = JSON.parse(await registryText(registryUrl(name)));
        for (const dependency of [
          ...(item.dependencies ?? []),
          ...(item.devDependencies ?? []),
        ]) {
          if (
            !Object.hasOwn(pkg.dependencies ?? {}, dependency) &&
            !Object.hasOwn(pkg.devDependencies ?? {}, dependency)
          ) {
            throw new Error(
              `Coss ${name} needs approval for npm package ${dependency}.`,
            );
          }
        }
        for (const dependency of item.registryDependencies ?? []) {
          if (!dependency.startsWith("@coss/")) {
            throw new Error(`Check coss dependency ${dependency}.`);
          }
          await checkPackages(dependency.slice(6));
        }
      };
      await Promise.all(names.map(checkPackages));
      const style = JSON.parse(await registryText(registryUrl("style")));
      style.registryDependencies = names.map((name) => `@coss/${name}`);
      const item = path.join(temporary, "coss-style.json");
      await writeFile(item, JSON.stringify(style));
      requested = [item];
    }
    await writeFile(path.join(temporary, "package.json"), JSON.stringify(pkg));
    await writeFile(
      path.join(temporary, "components.json"),
      JSON.stringify(config),
    );
    await writeFile(
      path.join(temporary, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
    );
    await symlink(
      path.join(frontend, "node_modules"),
      path.join(temporary, "node_modules"),
      "dir",
    );
    const css = path.join(temporary, config.tailwind.css);
    await mkdir(path.dirname(css), { recursive: true });
    let seed = cssSeed;
    if (registry === "coss") {
      const style = JSON.parse(
        await readFile(path.join(temporary, "coss-style.json"), "utf8"),
      );
      const colors = Object.keys(style.cssVars.light).filter(
        (name) => name !== "radius",
      );
      seed += `@theme inline {\n${colors.map((name) => `  --color-${name}: var(--${name});`).join("\n")}\n  --radius-sm: calc(var(--radius) - 4px);\n  --radius-md: calc(var(--radius) - 2px);\n  --radius-lg: var(--radius);\n  --radius-xl: calc(var(--radius) + 4px);\n}\n`;
    }
    await writeFile(css, seed);
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "add",
        ...requested,
        "--cwd",
        temporary,
        "--path",
        directory,
        "--yes",
        "--overwrite",
        "--dry-run",
        "--view",
        "src/features/core/ui/",
      ],
      {
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
        timeout: 180_000,
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      },
    );
    if (result.status !== 0) {
      throw new Error(
        `The pinned CLI failed.\n${result.stderr || result.stdout || result.error?.message}`,
      );
    }
    const generated = sourceFiles(result.stdout);
    for (const filename of generated.keys()) {
      if (
        !filename.startsWith(`${directory}/`) &&
        filename !== config.tailwind.css
      ) {
        throw new Error(`Unexpected CLI source: ${filename}`);
      }
    }
    return { generated, pin };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
