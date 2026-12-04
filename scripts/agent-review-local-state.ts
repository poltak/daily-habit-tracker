import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LocalApproval } from "./agent-review-local-pass.ts";
import { permitsApproval } from "./agent-review-rules.ts";
import { git, kindOf } from "./agent-review-shared.ts";
import type { Issue, ReviewState } from "./agent-review-types.ts";

export interface LocalState extends ReviewState {
  head: string;
  base?: string | undefined;
  reviewed?: string | undefined;
  pull?: number | null | undefined;
  text?: string | null | undefined;
}

export function localStateFile(branch: string): string {
  const directory = path.join(
    git("rev-parse", "--absolute-git-dir"),
    "agent-review-local",
  );
  return path.join(directory, `${branch.replaceAll("/", "__")}.json`);
}

export function readLocalState(file: string): LocalState | undefined {
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as LocalState)
    : undefined;
}

export function writeLocalState(file: string, state: LocalState): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state, null, 2));
}

export function approvedOf(issues: Issue[]): LocalApproval[] {
  return issues
    .filter(
      (issue) =>
        kindOf(issue) === "F" &&
        issue.status === "accepted" &&
        issue.rule !== undefined &&
        permitsApproval(issue),
    )
    .map((issue) => ({
      rule: issue.rule!,
      file: issue.file,
      line: issue.line,
      quote: issue.quote,
      explanation: issue.explanation,
    }));
}
