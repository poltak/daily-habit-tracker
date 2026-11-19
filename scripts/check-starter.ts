import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { matchesPath, PATHS_FILE, VERSION_FILE } from "./template-files.ts";
import type { VersionFile } from "./template-files.ts";

export const STARTER_REASONS = "docs/agents/project/template-changes.json";

function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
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

class TemplateBaselineUnavailable extends Error {}

function templateTree(root: string, version: VersionFile): Map<string, string> {
  if (!/^[a-f0-9]{40}$/.test(version.commit)) {
    throw new Error(
      `${VERSION_FILE}: commit must be a full template commit hash.`,
    );
  }
  try {
    git(root, "cat-file", "-e", `${version.commit}^{commit}`);
  } catch {
    if (!version.template || version.template.startsWith("-")) {
      throw new Error(
        `${VERSION_FILE}: template must name the template repository.`,
      );
    }
    const token = process.env.TEMPLATE_READ_TOKEN || process.env.GH_TOKEN;
    const url = token
      ? version.template
          .replace(/^git@github\.com:/, "https://github.com/")
          .replace(/^ssh:\/\/git@github\.com\//, "https://github.com/")
      : version.template;
    try {
      execFileSync(
        "git",
        [
          "-c",
          "credential.helper=",
          "-c",
          "credential.helper=!gh auth git-credential",
          "fetch",
          "--no-tags",
          url,
          version.commit,
        ],
        {
          cwd: root,
          stdio: "pipe",
          env: {
            ...process.env,
            GH_TOKEN: token,
            GIT_TERMINAL_PROMPT: "0",
          },
        },
      );
    } catch (error) {
      throw new TemplateBaselineUnavailable(
        "Cannot fetch the template baseline. Check template access and TEMPLATE_READ_TOKEN.",
        { cause: error },
      );
    }
  }
  return new Map(
    git(root, "ls-tree", "-r", "-z", version.commit)
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        const [metadata, filename] = entry.split("\t");
        const [mode, , sha] = metadata!.split(" ");
        return [filename!, `${mode} ${sha}`];
      }),
  );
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

export function checkSharedStarter(root: string, templateCommit?: string) {
  const versionFile = path.join(root, VERSION_FILE);
  if (!existsSync(versionFile)) {
    return 0;
  }
  const version = JSON.parse(readFileSync(versionFile, "utf8")) as VersionFile;
  if (templateCommit) {
    version.commit = templateCommit;
  }
  const paths = starterPaths(root);
  const shipped = new Set(
    [...templateTree(root, version).keys()].filter(
      (file) =>
        paths.some((entry) => matchesPath({ entry, file })) &&
        !version.ownPaths?.some(({ path: entry }) =>
          matchesPath({ entry, file }),
        ),
    ),
  );
  const changed = new Set(
    shipped.size
      ? git(
          root,
          "diff",
          "--no-renames",
          "--name-only",
          "-z",
          version.commit,
          "--",
          ...shipped,
        )
          .split("\0")
          .filter(Boolean)
      : [],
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
  const baseline = templateTree(root, version);
  const paths = starterPaths(root);
  const shipped = new Set(
    [...baseline.keys()].filter(
      (file) =>
        paths.some((entry) => matchesPath({ entry, file })) &&
        !version.ownPaths?.some(({ path: entry }) =>
          matchesPath({ entry, file }),
        ),
    ),
  );
  const current = new Map(
    tree.tree.map((entry) => [entry.path, `${entry.mode} ${entry.sha}`]),
  );
  const changed = new Set(
    [...shipped].filter((file) => baseline.get(file) !== current.get(file)),
  );
  return validateReasons(shipped, changed, read(STARTER_REASONS));
}

if (
  process.argv[1] &&
  // Real paths on both sides: on macOS, /var is a link to /private/var, and
  // Node gives the module its real path.
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const { values } = parseArgs({ options: { root: { type: "string" } } });
  try {
    const count = checkSharedStarter(
      path.resolve(
        values.root ?? fileURLToPath(new URL("..", import.meta.url)),
      ),
      process.env.TEMPLATE_SYNC_VERIFY_COMMIT,
    );
    console.log(`Checked reasons for ${count} changed shared starter files.`);
  } catch (error) {
    if (
      error instanceof TemplateBaselineUnavailable &&
      process.env.GITHUB_ACTIONS === "true" &&
      process.env.GITHUB_EVENT_NAME !== "pull_request_target" &&
      !process.env.TEMPLATE_READ_TOKEN &&
      !process.env.GH_TOKEN &&
      !process.env.TEMPLATE_SYNC_VERIFY_COMMIT
    ) {
      console.log(
        "::notice title=Template baseline unavailable::Skipped check:starter-reasons because the template baseline is not local and the fetch failed without a token. The protected Template-owned files workflow checks pull requests with TEMPLATE_READ_TOKEN. Set that secret in this project repository, or run pnpm run check:starter-reasons locally with template access.",
      );
    } else {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
