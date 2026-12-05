import type { ErrorReport } from "@app/common/features/core/errors/types";
import { sql, type Selectable } from "kysely";
import type { BackendStorageProps } from "../../core/storage/types.js";
import type { ErrorFilters, ErrorsTables, TrackedError } from "./types.js";

type TrackedErrorRow = Selectable<ErrorsTables["trackedError"]>;

function isoTime(time: number): string {
  return new Date(time).toISOString();
}

function toTrackedError(row: TrackedErrorRow): TrackedError {
  return {
    ...row,
    details:
      row.details === null
        ? null
        : (JSON.parse(row.details) as Record<string, unknown>),
    firstSeenAt: isoTime(row.firstSeenAt),
    lastSeenAt: isoTime(row.lastSeenAt),
    resolvedAt: row.resolvedAt === null ? null : isoTime(row.resolvedAt),
    dismissedAt: row.dismissedAt === null ? null : isoTime(row.dismissedAt),
    createdAt: isoTime(row.createdAt),
    updatedAt: isoTime(row.updatedAt),
  };
}

export class ErrorsStorage {
  constructor(private readonly deps: BackendStorageProps) {}

  async list(filters: ErrorFilters): Promise<TrackedError[]> {
    let query = this.deps.db.selectFrom("trackedError").selectAll();
    if (filters.level) {
      query = query.where("level", "=", filters.level);
    }
    if (filters.state === "open") {
      query = query
        .where("resolvedAt", "is", null)
        .where("dismissedAt", "is", null);
    } else if (filters.state === "resolved") {
      query = query.where("resolvedAt", "is not", null);
    } else if (filters.state === "dismissed") {
      query = query.where("dismissedAt", "is not", null);
    }
    if (filters.since) {
      query = query.where("lastSeenAt", ">=", Date.parse(filters.since));
    }
    const rows = await query
      .orderBy("lastSeenAt", "desc")
      .orderBy("id")
      .execute();
    return rows.map(toTrackedError);
  }

  /** Add the error, or count it again when an open error has its key. */
  async capture({
    id,
    now,
    report,
  }: {
    id: string;
    now: number;
    report: ErrorReport;
  }): Promise<TrackedError> {
    const changes = {
      level: report.level,
      title: report.title,
      message: report.message,
      source: report.source,
      path: report.path ?? null,
      details:
        report.details === undefined || report.details === null
          ? null
          : JSON.stringify(report.details),
    };
    const row = await this.deps.db
      .insertInto("trackedError")
      .values({
        ...changes,
        id,
        key: report.key,
        firstSeenAt: now,
        lastSeenAt: now,
        resolvedAt: null,
        dismissedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      // The target names the partial unique index on the key of open errors.
      .onConflict((conflict) =>
        conflict
          .column("key")
          .where("resolvedAt", "is", null)
          .where("dismissedAt", "is", null)
          .doUpdateSet({
            ...changes,
            count: sql<number>`tracked_error.count + 1`,
            lastSeenAt: now,
            updatedAt: now,
          }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();
    return toTrackedError(row);
  }

  async resolve({ key, now }: { key: string; now: number }): Promise<void> {
    await this.deps.db
      .updateTable("trackedError")
      .set({ resolvedAt: now, updatedAt: now })
      .where("key", "=", key)
      .where("resolvedAt", "is", null)
      .where("dismissedAt", "is", null)
      .execute();
  }

  async dismiss({
    id,
    now,
  }: {
    id: string;
    now: number;
  }): Promise<TrackedError | undefined> {
    const row = await this.deps.db
      .updateTable("trackedError")
      .set({ dismissedAt: now, updatedAt: now })
      .where("id", "=", id)
      .where("resolvedAt", "is", null)
      .where("dismissedAt", "is", null)
      .returningAll()
      .executeTakeFirst();
    return row && toTrackedError(row);
  }
}
