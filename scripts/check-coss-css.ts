import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const root = path.resolve(
  values.root ?? fileURLToPath(new URL("..", import.meta.url)),
);
const output = await mkdtemp(path.join(os.tmpdir(), "coss-css-"));

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const filename = path.join(directory, entry.name);
        return entry.isDirectory() ? files(filename) : [filename];
      }),
    )
  ).flat();
}

try {
  const build = spawnSync(
    "pnpm",
    ["--filter", "frontend", "exec", "vite", "build", "--outDir", output],
    {
      cwd: root,
      stdio: "inherit",
    },
  );
  if (build.status !== 0) {
    throw new Error("Cannot build the frontend CSS.");
  }
  const styles = (
    await Promise.all(
      (await files(output))
        .filter((filename) => filename.endsWith(".css"))
        .map((filename) => readFile(filename, "utf8")),
    )
  ).join("\n");
  const sources = await files(
    path.join(root, "frontend/src/features/core/ui/coss"),
  );
  const utilities = new Set<string>();
  for (const filename of sources.filter((sourcePath) =>
    /\.[jt]sx?$/.test(sourcePath),
  )) {
    const source = await readFile(filename, "utf8");
    for (const match of source.matchAll(
      /(?<![\w-])(?:animate|font)-[a-z][\w-]*/g,
    )) {
      utilities.add(match[0]);
    }
  }
  const missing = [...utilities].filter(
    (utility) =>
      !new RegExp(`(?:\\.|\\\\:)${utility}(?=[{:,\\s.>+~\\[])`).test(styles),
  );
  if (missing.length) {
    throw new Error(
      `Built CSS has no coss utilities: ${missing.toSorted().join(", ")}`,
    );
  }
  console.log(
    `Checked ${utilities.size} coss animation and font utilities in built CSS.`,
  );
} finally {
  await rm(output, { recursive: true, force: true });
}
