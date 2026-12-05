import {
  planRaw,
  type PlannedStatement,
} from "../../core/database/planned-statement.js";
import type { EntryWrite } from "../storage/types.js";

/**
 * Write an entry. The mood that the owner tapped wins over `moodId`. When
 * the row exists, the new version is the old one plus one, and any other
 * version sets the version to `null`. `NOT NULL` then stops the whole batch,
 * so a save that lost a race changes nothing.
 */
export function planUpsertEntry(write: EntryWrite): PlannedStatement<never> {
  return planRaw({
    sql: `INSERT INTO entries (id, logical_date, local_time, timezone, timezone_offset_minutes, mood_id, legacy_note_title, legacy_note, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, COALESCE((SELECT mood_id FROM day_mood_selections WHERE logical_date = ?), ?), ?, ?, 1, ?, ?)
      ON CONFLICT(logical_date) DO UPDATE SET
        local_time = excluded.local_time, timezone = excluded.timezone,
        timezone_offset_minutes = excluded.timezone_offset_minutes, mood_id = excluded.mood_id,
        legacy_note_title = excluded.legacy_note_title, legacy_note = excluded.legacy_note,
        version = CASE WHEN entries.version = ? AND entries.deleted_at IS ? THEN entries.version + 1 ELSE NULL END,
        created_at = excluded.created_at, updated_at = excluded.updated_at, deleted_at = NULL`,
    parameters: [
      write.id,
      write.logicalDate,
      write.localTime,
      write.timezone,
      write.timezoneOffsetMinutes,
      write.logicalDate,
      write.moodId,
      write.legacyNoteTitle,
      write.legacyNote,
      write.createdAt,
      write.updatedAt,
      write.replaces.version,
      write.replaces.deletedAt,
    ],
  });
}

export function planDeleteEntryActivities({
  entryId,
}: {
  entryId: string;
}): PlannedStatement<never> {
  return planRaw({
    sql: "DELETE FROM entry_activities WHERE entry_id = ?",
    parameters: [entryId],
  });
}

/**
 * The activities of the entry: the given ones, without those that the owner
 * tapped off, and with those that the owner tapped on.
 */
export function planInsertEntryActivities({
  entryId,
  logicalDate,
  activityIds,
}: {
  entryId: string;
  logicalDate: string;
  activityIds: readonly string[];
}): PlannedStatement<never> {
  return planRaw({
    sql: `INSERT INTO entry_activities (entry_id, activity_id)
      SELECT ?, value FROM json_each(?) WHERE NOT EXISTS (
        SELECT 1 FROM day_activity_selections WHERE logical_date = ? AND activity_id = value AND selected = 0
      )
      UNION SELECT ?, activity_id FROM day_activity_selections WHERE logical_date = ? AND selected = 1`,
    parameters: [
      entryId,
      JSON.stringify(activityIds),
      logicalDate,
      entryId,
      logicalDate,
    ],
  });
}

export function planLinkCompletionsToEntry({
  logicalDate,
  entryId,
  timestamp,
}: {
  logicalDate: string;
  entryId: string;
  timestamp: string;
}): PlannedStatement<never> {
  return planRaw({
    sql: "UPDATE goal_completions SET entry_id = ?, updated_at = ? WHERE logical_date = ?",
    parameters: [entryId, timestamp, logicalDate],
  });
}

export function planClearMoodSelection({
  logicalDate,
}: {
  logicalDate: string;
}): PlannedStatement<never> {
  return planRaw({
    sql: "DELETE FROM day_mood_selections WHERE logical_date = ?",
    parameters: [logicalDate],
  });
}

/** Clear pending taps only when the delete marked the entry deleted in the same batch. */
export function planClearSelectionsOfDeletedEntry({
  logicalDate,
}: {
  logicalDate: string;
}): PlannedStatement<never>[] {
  return [
    planRaw({
      sql: `DELETE FROM day_mood_selections
        WHERE logical_date = ?
          AND EXISTS (SELECT 1 FROM entries WHERE logical_date = ? AND deleted_at IS NOT NULL)`,
      parameters: [logicalDate, logicalDate],
    }),
    planRaw({
      sql: `DELETE FROM day_activity_selections
        WHERE logical_date = ?
          AND EXISTS (SELECT 1 FROM entries WHERE logical_date = ? AND deleted_at IS NOT NULL)`,
      parameters: [logicalDate, logicalDate],
    }),
  ];
}

/** Mark the entry deleted. It changes no row when the version is not `version`. */
export function planDeleteEntry({
  logicalDate,
  version,
  timestamp,
}: {
  logicalDate: string;
  version: number;
  timestamp: string;
}): PlannedStatement<never> {
  return planRaw({
    sql: `UPDATE entries SET deleted_at = ?, updated_at = ?, version = version + 1
      WHERE logical_date = ? AND version = ? AND deleted_at IS NULL`,
    parameters: [timestamp, timestamp, logicalDate, version],
  });
}
