import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { generateRegistry, registryList } from "./ui-registry.ts";
import type { Registry } from "./ui-registry.ts";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const root = path.resolve(
  values.root ?? fileURLToPath(new URL("..", import.meta.url)),
);
const withoutUseClient = (content: Buffer) =>
  Buffer.from(
    content.toString("utf8").replace(/^"use client";?\r?\n(?:\r?\n)?/, ""),
  );

async function files(
  directory: string,
  prefix: string,
): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>();
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    },
  )) {
    const filename = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) {
      for (const [name, content] of await files(
        path.join(directory, entry.name),
        filename,
      )) {
        result.set(name, content);
      }
    } else if (entry.isFile()) {
      result.set(filename, await readFile(path.join(directory, entry.name)));
    } else {
      throw new Error(`Not a generated file: ${filename}`);
    }
  }
  return result;
}

async function check(registry: Registry) {
  const names = await registryList(root, registry);
  const directory = `src/features/core/ui/${registry}`;
  const actual = await files(path.join(root, "frontend", directory), directory);
  if (!names.length) {
    if (actual.size) {
      throw new Error(
        `Unexpected ${registry} files with an empty component list.`,
      );
    }
    return;
  }
  const { generated, pin } = await generateRegistry(root, registry, names);
  const css = `src/features/core/ui/${registry}.css`;
  if (generated.has(css)) {
    actual.set(
      css,
      await readFile(path.join(root, "frontend", css)).catch(() =>
        Buffer.alloc(0),
      ),
    );
  }
  if (registry === "coss") {
    const license = actual.get(`${directory}/LICENSE`);
    if (
      !license ||
      createHash("sha256").update(license).digest("hex") !==
        "c5fd4e7b2b9cc46c144299257369d50ad025fda76e7d731928c7301810c02227"
    ) {
      throw new Error(
        "The coss LICENSE is missing or changed. Restore the upstream MIT LICENSE.",
      );
    }
    actual.delete(`${directory}/LICENSE`);
  }
  const differences = [...new Set([...generated.keys(), ...actual.keys()])]
    .filter((filename) => {
      const expected = generated.get(filename);
      const content = actual.get(filename);
      return (
        !expected ||
        !content ||
        !withoutUseClient(expected).equals(withoutUseClient(content))
      );
    })
    .toSorted();
  if (differences.length) {
    throw new Error(
      `Generated ${registry} files differ:\n${differences.map((filename) => `  ${filename}`).join("\n")}\n${registry === "coss" ? "Run pnpm exec node scripts/install-coss.ts." : "Run pnpm exec shadcn add --cwd frontend --yes --overwrite <component>."} Put a fork in core/ui/registry/, not ${registry}/.`,
    );
  }
  console.log(`Checked ${generated.size} ${registry} files with CLI ${pin}.`);
}

try {
  await check("shadcn");
  await check("coss");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
