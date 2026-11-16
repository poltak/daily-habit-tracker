import type { ErrorReport } from "@app/common/features/core/errors/types";
import { sql } from "kysely";
import type { BackendStorageProps } from "../../core/storage/types.js";
import type { TrackedError } from "./types.js";

const COLUMNS = [
  "id",
  "level",
  "key",
  "title",
  "message",
  "source",
  "path",
  "details",
  "count",
  "firstSeenAt",
  "lastSeenAt",
  "resolvedAt",
  "dismissedAt",
  "createdAt",
  "updatedAt",
] as const;

export class ErrorsStorage {
  constructor(private readonly deps: BackendStorageProps) {}

  list({ userId }: { userId: string }): Promise<TrackedError[]> {
    return this.deps.db
      .selectFrom("trackedError")
      .select(COLUMNS)
      .where("userId", "=", userId)
      .orderBy("lastSeenAt", "desc")
      .orderBy("id")
      .execute();
  }

  capture({
    userId,
    ...report
  }: ErrorReport & { userId: string }): Promise<TrackedError> {
    return this.deps.db
      .insertInto("trackedError")
      .values({
        ...report,
        userId,
        path: report.path ?? null,
        details: report.details ?? null,
        resolvedAt: null,
        dismissedAt: null,
      })
      .onConflict((conflict) =>
        conflict
          .columns(["userId", "key"])
          .where("resolvedAt", "is", null)
          .where("dismissedAt", "is", null)
          .doUpdateSet({
            level: report.level,
            title: report.title,
            message: report.message,
            source: report.source,
            path: report.path ?? null,
            details: report.details ?? null,
            count: sql`tracked_error.count + 1`,
            lastSeenAt: sql`clock_timestamp()`,
          }),
      )
      .returning(COLUMNS)
      .executeTakeFirstOrThrow();
  }

  async resolve({
    userId,
    key,
  }: {
    userId: string;
    key: string;
  }): Promise<void> {
    await this.deps.db
      .updateTable("trackedError")
      .set({ resolvedAt: sql`clock_timestamp()` })
      .where("userId", "=", userId)
      .where("key", "=", key)
      .where("resolvedAt", "is", null)
      .where("dismissedAt", "is", null)
      .execute();
  }

  dismiss({
    userId,
    id,
  }: {
    userId: string;
    id: string;
  }): Promise<TrackedError | undefined> {
    return this.deps.db
      .updateTable("trackedError")
      .set({ dismissedAt: sql`clock_timestamp()` })
      .where("userId", "=", userId)
      .where("id", "=", id)
      .where("resolvedAt", "is", null)
      .where("dismissedAt", "is", null)
      .returning(COLUMNS)
      .executeTakeFirst();
  }
}
