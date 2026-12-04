import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { git } from "./template-files.ts";

// Mirrors the `key` filter in `.github/workflows/ci.yml`: Markdown outside
// `client`, `server`, and `common` does not invalidate the app test shards.
const APP_TESTS_EXCLUDED_PATTERN = /\.md$/;
const APP_TESTS_INCLUDED_ROOTS = /^(client|server|common)\//;

// Mirrors the `scripts-key` filter in `.github/workflows/ci.yml`: feature
// source and E2E scenario files do not invalidate `Script tests`, except core
// server files, client test helpers, and coss CSS sources.
const SCRIPT_TESTS_EXCLUDED_PATTERNS = [
  /^(client|server|common)\/src\//,
  /^testing\/e2e\/(scenarios|page-objects|mobile)\//,
] as const;
const SCRIPT_TESTS_FORCE_INCLUDE_PATTERNS = [
  /^client\/src\/features\/core\/(ui\/(coss\/|coss\.css$)|tests\/)/,
  /^server\/src\/features\/core\//,
] as const;

export function needsAppTests(changedFiles: readonly string[]): boolean {
  return changedFiles.some(
    (file) =>
      !APP_TESTS_EXCLUDED_PATTERN.test(file) ||
      APP_TESTS_INCLUDED_ROOTS.test(file),
  );
}

export function needsScriptTests(changedFiles: readonly string[]): boolean {
  return changedFiles.some(
    (file) =>
      SCRIPT_TESTS_EXCLUDED_PATTERNS.every((pattern) => !pattern.test(file)) ||
      SCRIPT_TESTS_FORCE_INCLUDE_PATTERNS.some((pattern) => pattern.test(file)),
  );
}

export function changedFilesFromMain(root: string): string[] | undefined {
  const result = git({
    root,
    args: ["diff", "--name-only", "--no-renames", "origin/main...HEAD"],
    allowFailure: true,
  });
  if (result.status !== 0) {
    return undefined;
  }
  return result.stdout.split("\n").filter(Boolean);
}

function hasProjectLocalCiScript(root: string): boolean {
  const packageFile = path.join(root, "package.json");
  if (!existsSync(packageFile)) {
    return false;
  }
  const parsed = JSON.parse(readFileSync(packageFile, "utf8")) as {
    scripts?: Record<string, unknown>;
  };
  return typeof parsed.scripts?.["ci:local:project"] === "string";
}

export function localCiCommands({
  root,
  changedFiles,
}: {
  root: string;
  changedFiles: readonly string[] | undefined;
}): string[][] {
  const runScripts =
    changedFiles === undefined || needsScriptTests(changedFiles);
  const runAppTests = changedFiles === undefined || needsAppTests(changedFiles);
  const commands: string[][] = [
    ["run", runScripts ? "ci:checks" : "ci:checks:fast"],
  ];
  if (runAppTests) {
    commands.push(["run", "test:app"]);
  }
  commands.push(["run", "test:browser", "--forbid-only"]);
  commands.push(["run", "test:live-start"]);
  if (hasProjectLocalCiScript(root)) {
    commands.push(["run", "ci:local:project"]);
  }
  return commands;
}
