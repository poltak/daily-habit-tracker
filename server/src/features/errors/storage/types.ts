import type {
  ErrorLevel,
  ErrorSource,
} from "@app/common/features/core/errors/types";
import type { Generated } from "kysely";
import type { BaseTable } from "../../core/database/table-kinds.js";

/**
 * Daymark has one user, the owner, so a row has no user column. Each time is
 * in milliseconds since the Unix epoch, and `details` is JSON text.
 */
interface TrackedErrorTable extends BaseTable {
  level: ErrorLevel;
  key: string;
  title: string;
  message: string;
  source: ErrorSource;
  path: string | null;
  details: string | null;
  count: Generated<number>;
  firstSeenAt: number;
  lastSeenAt: number;
  resolvedAt: number | null;
  dismissedAt: number | null;
}

export interface ErrorsTables {
  trackedError: TrackedErrorTable;
}

/** The row as the client reads it: times as ISO 8601 text. */
export interface TrackedError {
  id: string;
  level: ErrorLevel;
  key: string;
  title: string;
  message: string;
  source: ErrorSource;
  path: string | null;
  details: Record<string, unknown> | null;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  dismissedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ErrorFilters {
  level?: ErrorLevel | undefined;
  state?: "open" | "resolved" | "dismissed" | undefined;
  since?: string | undefined;
}
