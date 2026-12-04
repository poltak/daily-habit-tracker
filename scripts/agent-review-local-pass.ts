// The sign-off of a local review. `pnpm run review:local` writes its result,
// `pnpm run pr:ship` posts the marker on the pull request, and the plan of the
// "Agent review" workflow reads it. This module imports no other script, so
// that `scripts/pr-ready.ts` can use it alone.
import { createHash } from "node:crypto";

export const LOCAL_PASS_MARKER = "<!-- agent-review-local-pass ";
const LOCAL_PASS_FIELDS =
  /^<!-- agent-review-local-pass head=([0-9a-f]{40,64}) base=([0-9a-f]{40,64}) text=([0-9a-f]{64}) -->/;

/**
 * What `review:local` writes when each model gave a result and no finding is
 * open. `pull` is null when the branch had no open pull request, so the
 * review could not check the rules about the description.
 */
export interface LocalReviewResult {
  head: string;
  base: string;
  pull: number | null;
  text: string | null;
}

export interface LocalPass {
  head: string;
  base: string;
  text: string;
}

/**
 * A hash of the title and the description, so that a sign-off is void after
 * an edit of either. A missing text counts as an empty one.
 */
export const pullTextHash = ({
  title,
  body,
}: {
  title?: string | null | undefined;
  body?: string | null | undefined;
}): string =>
  createHash("sha256")
    .update(JSON.stringify([title ?? "", body ?? ""]))
    .digest("hex");

export const localPassBody = ({ head, base, text }: LocalPass): string =>
  `${LOCAL_PASS_MARKER}head=${head} base=${base} text=${text} -->\n\`pnpm run review:local\` passed at ${head}, with this title and description. For this head, the agent review runs only the checks of its scripts.`;

export function parseLocalPass(
  body: string | undefined,
): LocalPass | undefined {
  const match = body?.match(LOCAL_PASS_FIELDS);
  return match
    ? { head: match[1]!, base: match[2]!, text: match[3]! }
    : undefined;
}
