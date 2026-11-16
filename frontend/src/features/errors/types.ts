import type { ErrorReport } from "@app/common/features/core/errors/types";

export interface TrackedErrorView extends ErrorReport {
  id: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  dismissedAt: string | null;
}

export function isOpenError(error: TrackedErrorView): boolean {
  return error.resolvedAt === null && error.dismissedAt === null;
}
