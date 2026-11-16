import type {
  ErrorLevel,
  ErrorSource,
} from "@app/common/features/core/errors/types";
import type { Generated, Selectable } from "kysely";
import type { BaseTable } from "../../core/database/standard-columns.js";

interface TrackedErrorTable extends BaseTable {
  userId: string;
  level: ErrorLevel;
  key: string;
  title: string;
  message: string;
  source: ErrorSource;
  path: string | null;
  details: Record<string, unknown> | null;
  count: Generated<number>;
  firstSeenAt: Generated<Date>;
  lastSeenAt: Generated<Date>;
  resolvedAt: Date | null;
  dismissedAt: Date | null;
}

export interface ErrorsTables {
  trackedError: TrackedErrorTable;
}

export type TrackedError = Omit<Selectable<TrackedErrorTable>, "userId">;

export interface ErrorFilters {
  level?: "info" | "warning" | "error" | undefined;
  state?: "open" | "resolved" | "dismissed" | undefined;
  since?: string | undefined;
}
