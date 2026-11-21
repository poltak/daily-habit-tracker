import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  BASELINE_FILE,
  PATHS_FILE,
  VERSION_FILE,
  formatted,
  matchesPath,
} from "./template-files.ts";
import type { VersionFile } from "./template-files.ts";

export const STARTER_REASONS = "docs/agents/project/template-changes.json";

/**
 * The `sharedStarter` files of one template commit. Each value is the mode
 * and the blob hash of the file, as `git ls-tree` and the trees of the GitHub
 * API give them, for example `100644 3b18e5…`.
 */
export interface Baseline {
  commit: string;
  files: Record<string, string>;
}

const RUN_SYNC = `Run a template sync, as docs/agents/sync.md says. Its \`finish\` step writes ${BASELINE_FILE}.`;

function git(
  root: string,
  args: string[],
  environment: NodeJS.ProcessEnv = process.env,
  input?: string,
) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: environment,
    input,
    maxBuffer: 32 * 1024 * 1024,
    stdio: "pipe",
  });
}

function starterPaths(root: string): string[] {
  return (
    (
      JSON.parse(readFileSync(path.join(root, PATHS_FILE), "utf8")) as {
        sharedStarter?: string[];
      }
    ).sharedStarter ?? []
  );
}

function api(route: string) {
  return JSON.parse(
    execFileSync("gh", ["api", route], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    }),
  );
}

/**
 * The baseline at a template commit that this clone has. Only a sync,
 * `start-project`, and `--write-baseline` in an adoption call it, because
 * only they have the template commit. The
 * project's `sharedStarter` list selects the files. A sync takes that list
 * from the template, so it is the same list as at the commit.
 */
export function baselineAt({
  root,
  commit,
}: {
  root: string;
  commit: string;
}): Baseline {
  try {
    git(root, ["cat-file", "-e", `${commit}^{commit}`]);
  } catch {
    throw new Error(
      `This clone does not have the template commit ${commit}. Fetch the template, and run the command again.`,
    );
  }
  const paths = starterPaths(root);
  const files: Record<string, string> = {};
  for (const entry of git(root, ["ls-tree", "-r", "-z", commit])
    .split("\0")
    .filter(Boolean)) {
    const [metadata = "", file = ""] = entry.split("\t");
    const [mode, , sha] = metadata.split(" ");
    if (paths.some((pattern) => matchesPath({ entry: pattern, file }))) {
      files[file] = `${mode} ${sha}`;
    }
  }
  return { commit, files };
}

export async function writeBaseline({
  root,
  commit,
}: {
  root: string;
  commit: string;
}) {
  const file = path.join(root, BASELINE_FILE);
  writeFileSync(
    file,
    await formatted({
      file,
      text: `${JSON.stringify(baselineAt({ root, commit }), null, 2)}\n`,
    }),
  );
}

function parseBaseline({
  text,
  version,
}: {
  text: string | undefined;
  version: VersionFile;
}): Baseline {
  if (text === undefined) {
    throw new Error(`${BASELINE_FILE} is missing. ${RUN_SYNC}`);
  }
  const baseline = JSON.parse(text) as Partial<Baseline>;
  if (
    typeof baseline.commit !== "string" ||
    !baseline.files ||
    typeof baseline.files !== "object" ||
    Array.isArray(baseline.files) ||
    !Object.values(baseline.files).every((value) => typeof value === "string")
  ) {
    throw new Error(
      `${BASELINE_FILE} must have "commit" and "files". ${RUN_SYNC}`,
    );
  }
  if (baseline.commit !== version.commit) {
    throw new Error(
      `${BASELINE_FILE} lists the files of template commit ${baseline.commit}, but ${VERSION_FILE} records ${version.commit}. ${RUN_SYNC}`,
    );
  }
  return baseline as Baseline;
}

const shippedFiles = (baseline: Baseline, version: VersionFile) =>
  new Set(
    Object.keys(baseline.files).filter(
      (file) =>
        !version.ownPaths?.some(({ path: entry }) =>
          matchesPath({ entry, file }),
        ),
    ),
  );

/**
 * The mode and the blob hash of each file in the working tree, as `git add`
 * would record them. A temporary index keeps the project's index as it is. A
 * deleted file is not in the result.
 */
function workingTree(root: string, files: string[]): Map<string, string> {
  const directory = mkdtempSync(path.join(os.tmpdir(), "starter-index-"));
  try {
    const environment = {
      ...process.env,
      GIT_INDEX_FILE: path.join(directory, "index"),
    };
    git(root, ["read-tree", "HEAD"], environment);
    git(
      root,
      ["update-index", "--add", "--remove", "-z", "--stdin"],
      environment,
      files.map((file) => `${file}\0`).join(""),
    );
    const wanted = new Set(files);
    const entries = new Map<string, string>();
    for (const entry of git(root, ["ls-files", "-s", "-z"], environment)
      .split("\0")
      .filter(Boolean)) {
      const [metadata = "", file = ""] = entry.split("\t");
      const [mode, sha] = metadata.split(" ");
      if (wanted.has(file)) {
        entries.set(file, `${mode} ${sha}`);
      }
    }
    return entries;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function validateReasons(
  shipped: Set<string>,
  changed: Set<string>,
  text: string | undefined,
) {
  const reasons: unknown = JSON.parse(text ?? "{}");
  if (!reasons || typeof reasons !== "object" || Array.isArray(reasons)) {
    throw new Error(
      `${STARTER_REASONS} must map each changed sharedStarter file to a short reason.`,
    );
  }
  const problems: string[] = [];
  for (const [file, reason] of Object.entries(reasons)) {
    if (!shipped.has(file)) {
      problems.push(
        `${file}: This is not a sharedStarter file at the recorded template commit. Remove its reason entry.`,
      );
    } else if (!changed.has(file)) {
      problems.push(`${file}: The file is unchanged. Remove its reason entry.`);
    } else if (typeof reason !== "string" || !reason.trim()) {
      problems.push(`${file}: Give a short reason for the project change.`);
    }
  }
  for (const file of changed) {
    if (!Object.hasOwn(reasons, file)) {
      problems.push(
        `${file}: Record why the project changes this sharedStarter file in ${STARTER_REASONS}.`,
      );
    }
  }
  if (problems.length) {
    throw new Error(
      `Shared starter reasons do not match the project changes:\n${problems.map((problem) => `  ${problem}`).join("\n")}`,
    );
  }
  return changed.size;
}

/**
 * Compares the working tree with the baseline list. A sync gives the commit
 * that it reaches, because the list and the version file still name the old
 * commit until `finish`. The sync has that commit, so the check reads it
 * from Git.
 */
export function checkSharedStarter(root: string, templateCommit?: string) {
  const versionFile = path.join(root, VERSION_FILE);
  if (!existsSync(versionFile)) {
    return 0;
  }
  const version = JSON.parse(readFileSync(versionFile, "utf8")) as VersionFile;
  const listFile = path.join(root, BASELINE_FILE);
  const baseline = templateCommit
    ? baselineAt({ root, commit: templateCommit })
    : parseBaseline({
        text: existsSync(listFile) ? readFileSync(listFile, "utf8") : undefined,
        version,
      });
  const shipped = shippedFiles(baseline, version);
  const current = workingTree(root, [...shipped]);
  const changed = new Set(
    [...shipped].filter((file) => baseline.files[file] !== current.get(file)),
  );
  const record = path.join(root, STARTER_REASONS);
  return validateReasons(
    shipped,
    changed,
    existsSync(record) ? readFileSync(record, "utf8") : undefined,
  );
}

interface GitHubTree {
  truncated?: boolean;
  tree: { path: string; mode: string; sha: string; type: string }[];
}

export function checkPullSharedStarter(
  root: string,
  repository: string,
  number: number,
) {
  if (!starterPaths(root).length) {
    return 0;
  }
  const pull = api(`repos/${repository}/pulls/${number}`) as {
    head: { sha: string };
  };
  const tree = api(
    `repos/${repository}/git/trees/${pull.head.sha}?recursive=1`,
  ) as GitHubTree;
  if (tree.truncated) {
    throw new Error(
      "GitHub truncated the pull request tree. Shared starter reasons cannot be checked.",
    );
  }
  const read = (filename: string): string | undefined => {
    const item = tree.tree.find(
      (entry) => entry.path === filename && entry.type === "blob",
    );
    if (!item) {
      return undefined;
    }
    const blob = api(`repos/${repository}/git/blobs/${item.sha}`) as {
      content: string;
      encoding: string;
    };
    if (blob.encoding !== "base64") {
      throw new Error(
        `GitHub returned an unsupported encoding for ${filename}.`,
      );
    }
    return Buffer.from(blob.content, "base64").toString("utf8");
  };
  const versionText = read(VERSION_FILE);
  if (!versionText) {
    throw new Error(`The project pull request must keep ${VERSION_FILE}.`);
  }
  const version = JSON.parse(versionText) as VersionFile;
  const baseline = parseBaseline({ text: read(BASELINE_FILE), version });
  const shipped = shippedFiles(baseline, version);
  const current = new Map(
    tree.tree.map((entry) => [entry.path, `${entry.mode} ${entry.sha}`]),
  );
  const changed = new Set(
    [...shipped].filter((file) => baseline.files[file] !== current.get(file)),
  );
  return validateReasons(shipped, changed, read(STARTER_REASONS));
}

if (
  process.argv[1] &&
  // Real paths on both sides: on macOS, /var is a link to /private/var, and
  // Node gives the module its real path.
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      // A repository that adopts the template with a merge has the template
      // commit, and no sync or `start-project` writes its list.
      "write-baseline": { type: "boolean" },
    },
  });
  const root = path.resolve(
    values.root ?? fileURLToPath(new URL("..", import.meta.url)),
  );
  try {
    if (values["write-baseline"]) {
      const { commit } = JSON.parse(
        readFileSync(path.join(root, VERSION_FILE), "utf8"),
      ) as VersionFile;
      await writeBaseline({ root, commit });
      console.log(`Wrote ${BASELINE_FILE} for template commit ${commit}.`);
    }
    const count = checkSharedStarter(
      root,
      process.env.TEMPLATE_SYNC_VERIFY_COMMIT,
    );
    console.log(`Checked reasons for ${count} changed shared starter files.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
