// `pnpm run review:approve [--pr <number>] <ID> ...` checks the boxes of agent
// review findings with the `gh` login of this machine, and adds the label that
// makes the verdict read the boxes. docs/agents/agent-review.md describes it.

import {
  BOT_LOGINS,
  BOX,
  LABEL,
  LINE_PATTERN,
  MARKER_FIELDS,
  MASTER_MARKER,
} from "./agent-review-constants.ts";
import { reviewComment } from "./agent-review-plan.ts";
import { permitsApproval, reviewIssues } from "./agent-review-rules.ts";
import {
  callApi,
  git,
  isMaintainer,
  readOne,
  readPages,
  repositoryName,
  stateOf,
} from "./agent-review-shared.ts";
import type { GithubComment } from "./agent-review-types.ts";

const USAGE = "Usage: pnpm run review:approve [--pr <number>] <ID> [<ID> ...]";

class Refusal extends Error {}

interface PullInfo {
  number: number;
  head: { sha: string };
  labels: { name: string }[];
}

interface Box {
  id: string;
  mark: string;
}

const boxLine = (id: string, mark: " " | "[ x]") =>
  new RegExp(
    `^- \\[${mark}\\](?= (?:<a id="[\\w-]+"></a>)?\\*\\*${id} ·)`,
    "m",
  );

function parseArguments(args: string[]): { pr?: number; ids: string[] } {
  const ids: string[] = [];
  let pr: number | undefined;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index] ?? "";
    if (argument === "--pr") {
      const value = args[++index] ?? "";
      if (!/^[1-9]\d*$/.test(value)) {
        throw new Refusal(USAGE);
      }
      pr = Number(value);
    } else if (/^[FN]\d+$/.test(argument)) {
      ids.push(argument);
    } else {
      throw new Refusal(USAGE);
    }
  }
  if (ids.length === 0) {
    throw new Refusal(USAGE);
  }
  return { ...(pr !== undefined && { pr }), ids: [...new Set(ids)] };
}

function pullNumber({
  repository,
  given,
}: {
  repository: string;
  given: number | undefined;
}): number {
  if (given !== undefined) {
    return given;
  }
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  const owner = repository.split("/")[0] ?? "";
  const [pull] = readPages<{ number: number }[]>(
    `repos/${repository}/pulls?head=${owner}:${encodeURIComponent(branch)}&state=open`,
  ).flat();
  if (branch === "HEAD" || !pull) {
    throw new Refusal(
      "No open pull request has this branch. Give the number with --pr.",
    );
  }
  return pull.number;
}

function checkMaintainer(repository: string): void {
  const { login } = readOne<{ login: string }>("user");
  let list: string;
  try {
    list = readOne<{ value: string }>(
      `repos/${repository}/actions/variables/TEMPLATE_MAINTAINERS`,
    ).value;
  } catch {
    console.log(
      `warning: GitHub refused the read of TEMPLATE_MAINTAINERS, so the script cannot confirm that ${login} is a maintainer.`,
    );
    return;
  }
  process.env.TEMPLATE_MAINTAINERS = list;
  if (!isMaintainer(login)) {
    throw new Refusal(
      `${login} is not in TEMPLATE_MAINTAINERS, so the review would not count the box of this login.`,
    );
  }
}

/** The line comments of the bot, for an issue whose box the master lacks. */
function lineComments(repository: string, number: number): GithubComment[] {
  return readPages<GithubComment[]>(
    `repos/${repository}/pulls/${number}/comments?per_page=100`,
  )
    .flat()
    .filter((comment) => BOT_LOGINS.has(comment.user?.login));
}

function approve(): void {
  const { pr, ids } = parseArguments(
    process.argv.slice(2).filter((argument) => argument !== "--"),
  );
  const repository = repositoryName();
  const number = pullNumber({ repository, given: pr });
  const pull = readOne<PullInfo>(`repos/${repository}/pulls/${number}`);
  const master = reviewComment({ repository, number });
  if (!master?.body.startsWith(MASTER_MARKER)) {
    throw new Refusal(
      `Pull request ${number} has no master comment of the agent review yet.`,
    );
  }
  if (master.body.match(MARKER_FIELDS)?.[1] !== pull.head.sha) {
    throw new Refusal(
      "The review of the head commit has not finished. Run the command again after it finishes.",
    );
  }
  const state = stateOf(master.body);
  if (!state) {
    throw new Refusal("The master comment has no stored issues.");
  }
  const issues = new Map(
    reviewIssues(state.issues).map((issue) => [issue.id, issue]),
  );
  const masterBoxes = new Map<string, Box>(
    [...master.body.matchAll(BOX)].flatMap(([, mark, id]) =>
      id && mark ? [[id, { id, mark }] as const] : [],
    ),
  );
  const refusals: string[] = [];
  const todo = ids.filter((id) => {
    const issue = issues.get(id);
    if (!issue) {
      refusals.push(`${id} is not an issue of this review.`);
    } else if (issue.status === "fixed") {
      refusals.push(`${id} is already fixed.`);
    } else if (!permitsApproval(issue)) {
      refusals.push(`${id} has a rule that requires a fix.`);
    } else {
      return true;
    }
    return false;
  });
  // A long master comment leaves out the oldest issues. Their boxes are only
  // in their line comments.
  const lines = todo.some((id) => !masterBoxes.has(id))
    ? lineComments(repository, number)
    : [];
  const lineOf = new Map(
    todo.flatMap((id) => {
      const comment = masterBoxes.has(id)
        ? undefined
        : lines.find(
            (candidate) =>
              candidate.body?.match(LINE_PATTERN)?.[1] === id &&
              boxLine(id, "[ x]").test(candidate.body),
          );
      return comment ? [[id, comment]] : [];
    }),
  );
  for (const id of todo) {
    if (!masterBoxes.has(id) && !lineOf.has(id)) {
      refusals.push(`${id} has no box to check.`);
    }
  }
  if (refusals.length > 0) {
    throw new Refusal(refusals.join("\n"));
  }
  checkMaintainer(repository);

  let body = master.body;
  const checked: string[] = [];
  for (const id of todo) {
    const line = lineOf.get(id);
    if (line && boxLine(id, " ").test(line.body)) {
      callApi({
        method: "PATCH",
        route: `repos/${repository}/pulls/comments/${line.id}`,
        body: { body: line.body.replace(boxLine(id, " "), "- [x]") },
      });
      checked.push(id);
    } else if (!line && masterBoxes.get(id)?.mark === " ") {
      body = body.replace(boxLine(id, " "), "- [x]");
      checked.push(id);
    } else if (issues.get(id)?.status === "open") {
      // Only a maintainer's check counts, and the history of the box is not
      // read here.
      console.log(
        `warning: The box of ${id} is checked, but no review counted it yet. If a person who is not a maintainer checked it, clear the box and run the command again.`,
      );
    } else {
      console.log(`The box of ${id} is checked already.`);
    }
  }
  if (body !== master.body) {
    callApi({
      method: "PATCH",
      route: `repos/${repository}/issues/comments/${master.id}`,
      body: { body },
    });
  }
  // GitHub starts a run only when a label is added.
  if (pull.labels.some((label) => label.name === LABEL)) {
    callApi({
      method: "DELETE",
      route: `repos/${repository}/issues/${number}/labels/${LABEL}`,
    });
  }
  callApi({
    method: "POST",
    route: `repos/${repository}/issues/${number}/labels`,
    body: { labels: [LABEL] },
  });
  console.log(
    checked.length > 0
      ? `Checked the boxes of ${checked.join(", ")}.`
      : "No box needed a change.",
  );
  console.log(`Added the label ${LABEL}.`);
  console.log(
    `The "Agent review" check gives the result in about a minute: https://github.com/${repository}/pull/${number}/checks`,
  );
}

try {
  approve();
} catch (error) {
  console.log(
    error instanceof Refusal
      ? error.message
      : `The approval stopped: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 2;
}
