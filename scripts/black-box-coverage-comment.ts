import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  analyzeBlackBoxCoverage,
  COVERAGE_COMMENT_MARKER,
  COVERAGE_MANIFEST_PATH,
  formatBlackBoxCoverageMarkdown,
} from "./check-black-box-coverage.ts";

interface IssueComment {
  id: number;
  body?: string;
  user?: { login?: string; type?: string };
}

export interface RenderedCoverageReport {
  hasWarnings: boolean;
  markdown: string;
}

export interface CommentSyncOptions {
  root?: string;
  rendered?: RenderedCoverageReport;
  repository: string;
  pullNumber: string;
  gh?: (args: string[], input?: string) => string;
}

function defaultGh(args: string[], input?: string): string {
  const result = spawnSync("gh", args, {
    encoding: "utf8",
    ...(input !== undefined ? { input } : {}),
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `gh ${args.join(" ")} failed: ${result.error?.message ?? result.stderr}`,
    );
  }
  return result.stdout;
}

function flattenPages<Item>(raw: string): Item[] {
  const parsed = JSON.parse(raw) as Item[] | Item[][];
  return Array.isArray(parsed) && parsed.every((entry) => Array.isArray(entry))
    ? (parsed as Item[][]).flat()
    : (parsed as Item[]);
}

function isBotAuthor(user: IssueComment["user"]): boolean {
  return user?.type === "Bot" || user?.login === "github-actions[bot]";
}

export function syncBlackBoxCoverageComment(
  options: CommentSyncOptions,
): "created" | "updated" | "unchanged" {
  const gh = options.gh ?? defaultGh;
  let hasWarnings: boolean;
  let body: string;

  if (options.rendered) {
    hasWarnings = options.rendered.hasWarnings;
    body = options.rendered.markdown;
    if (!body.includes(COVERAGE_COMMENT_MARKER)) {
      throw new Error("Rendered report is missing coverage comment marker.");
    }
  } else {
    const report = analyzeBlackBoxCoverage(options.root ?? process.cwd());
    if (report.errors.length > 0) {
      throw new Error(
        `Invalid ${COVERAGE_MANIFEST_PATH}:\n${report.errors.map((e) => `- ${e}`).join("\n")}`,
      );
    }
    hasWarnings = report.hasWarnings;
    body = formatBlackBoxCoverageMarkdown(report);
  }

  const rawComments = gh([
    "api",
    "--method",
    "GET",
    "--paginate",
    "--slurp",
    `repos/${options.repository}/issues/${options.pullNumber}/comments?per_page=100`,
  ]);
  const comments = flattenPages<IssueComment>(rawComments);
  const existing = comments.find(
    (comment) =>
      isBotAuthor(comment.user) &&
      (comment.body ?? "").includes(COVERAGE_COMMENT_MARKER),
  );

  if (!hasWarnings) {
    if (!existing) {
      return "unchanged";
    }
    if ((existing.body ?? "").trim() === body.trim()) {
      return "unchanged";
    }
    gh(
      [
        "api",
        "--method",
        "PATCH",
        `repos/${options.repository}/issues/comments/${existing.id}`,
        "--input",
        "-",
      ],
      JSON.stringify({ body }),
    );
    return "updated";
  }

  if (existing) {
    if ((existing.body ?? "").trim() === body.trim()) {
      return "unchanged";
    }
    gh(
      [
        "api",
        "--method",
        "PATCH",
        `repos/${options.repository}/issues/comments/${existing.id}`,
        "--input",
        "-",
      ],
      JSON.stringify({ body }),
    );
    return "updated";
  }

  gh(
    [
      "api",
      "--method",
      "POST",
      `repos/${options.repository}/issues/${options.pullNumber}/comments`,
      "--input",
      "-",
    ],
    JSON.stringify({ body }),
  );
  return "created";
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  const pullNumber = process.env.PR_NUMBER ?? "";
  if (!repository || !/^\d+$/.test(pullNumber)) {
    throw new Error("Set GITHUB_REPOSITORY and numeric PR_NUMBER.");
  }
  const args = process.argv.slice(2);
  let rendered: RenderedCoverageReport | undefined;
  if (args[0] === "--report" && args[1]) {
    rendered = JSON.parse(
      readFileSync(args[1], "utf8"),
    ) as RenderedCoverageReport;
  }
  const action = syncBlackBoxCoverageComment({
    ...(rendered ? { rendered } : { root: process.cwd() }),
    repository,
    pullNumber,
  });
  console.log(`Black box coverage PR comment: ${action}.`);
}
