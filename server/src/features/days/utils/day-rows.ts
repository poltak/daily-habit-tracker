import type {
  DaySelections,
  DayState,
  EffectiveDay,
  Entry,
} from "@app/common/features/days/types";
import type { EntryPageRows } from "../storage/entry-read-storage.js";
import type {
  ActivityLink,
  ActivitySelectionRow,
  DayRows,
  EffectiveDayRow,
  EntryRow,
  EntryWrite,
} from "../storage/types.js";
import type { EntryInput } from "./entry-input.js";

/** The time an entry has when its row has none. */
const DEFAULT_LOCAL_TIME = "23:00";

function toEntry({
  row,
  activityIds,
  completedGoalIds,
  moodId,
}: {
  row: EntryRow;
  activityIds: string[];
  completedGoalIds: string[];
  moodId: string;
}): Entry {
  return {
    id: row.id,
    logicalDate: row.logicalDate,
    localTime: row.localTime ?? DEFAULT_LOCAL_TIME,
    timezone: row.timezone ?? "",
    ...(row.timezoneOffsetMinutes === null
      ? {}
      : { timezoneOffsetMinutes: row.timezoneOffsetMinutes }),
    moodId,
    activityIds,
    completedGoalIds,
    ...(row.legacyNoteTitle === null
      ? {}
      : { legacyNoteTitle: row.legacyNoteTitle }),
    ...(row.legacyNote === null ? {} : { legacyNote: row.legacyNote }),
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.deletedAt === null ? {} : { deletedAt: row.deletedAt }),
  };
}

/** The saved activities, with each tap of the owner applied: on adds, off removes. */
function applySelections({
  saved,
  selections,
}: {
  saved: Iterable<string>;
  selections: readonly ActivitySelectionRow[];
}): Set<string> {
  const activityIds = new Set(saved);
  for (const selection of selections) {
    if (selection.selected) {
      activityIds.add(selection.activityId);
    } else {
      activityIds.delete(selection.activityId);
    }
  }
  return activityIds;
}

export function toDayState({
  logicalDate,
  rows,
}: {
  logicalDate: string;
  rows: DayRows;
}): DayState {
  const moodId = rows.pendingMoodId ?? rows.entry?.moodId ?? null;
  const activityIds = [
    ...applySelections({ saved: rows.links, selections: rows.selections }),
  ];
  const daySelections: DaySelections = {
    logicalDate,
    moodId,
    activityIds,
    moodOverride: rows.pendingMoodId !== undefined,
    activityOverrideIds: rows.selections.map((row) => row.activityId),
  };
  return {
    entry: rows.entry
      ? toEntry({
          row: rows.entry,
          activityIds,
          completedGoalIds: rows.completedGoalIds,
          moodId: moodId ?? rows.entry.moodId,
        })
      : null,
    completedGoalIds: rows.completedGoalIds,
    daySelections,
  };
}

export function toEntries(page: EntryPageRows): Entry[] {
  const linksOf = new Map<string, string[]>();
  for (const link of page.links) {
    linksOf.set(link.entryId, [
      ...(linksOf.get(link.entryId) ?? []),
      link.activityId,
    ]);
  }
  return page.entries.map((row) => {
    const activityIds = applySelections({
      saved: linksOf.get(row.id) ?? [],
      selections: page.selections.filter(
        (selection) => selection.logicalDate === row.logicalDate,
      ),
    });
    return toEntry({
      row,
      activityIds: [...activityIds],
      completedGoalIds: page.completions
        .filter((completion) => completion.logicalDate === row.logicalDate)
        .map((completion) => completion.goalId),
      moodId: row.effectiveMoodId,
    });
  });
}

export function toEffectiveDays(rows: {
  entries: readonly EffectiveDayRow[];
  links: readonly ActivityLink[];
  selections: readonly ActivitySelectionRow[];
}): EffectiveDay[] {
  const linksOf = new Map<string, string[]>();
  for (const link of rows.links) {
    linksOf.set(link.entryId, [
      ...(linksOf.get(link.entryId) ?? []),
      link.activityId,
    ]);
  }
  const selectionsOf = new Map<string, ActivitySelectionRow[]>();
  for (const selection of rows.selections) {
    selectionsOf.set(selection.logicalDate, [
      ...(selectionsOf.get(selection.logicalDate) ?? []),
      selection,
    ]);
  }
  return rows.entries.map((row) => ({
    logicalDate: row.logicalDate,
    moodId: row.effectiveMoodId,
    activityIds: [
      ...applySelections({
        saved: linksOf.get(row.id) ?? [],
        selections: selectionsOf.get(row.logicalDate) ?? [],
      }),
    ],
  }));
}

export function buildEntryWrite({
  logicalDate,
  input,
  persisted,
  timestamp,
}: {
  logicalDate: string;
  input: Pick<
    EntryInput,
    | "moodId"
    | "localTime"
    | "timezone"
    | "timezoneOffsetMinutes"
    | "legacyNoteTitle"
    | "legacyNote"
  >;
  persisted: EntryRow | undefined;
  timestamp: string;
}): EntryWrite {
  const existing = persisted && !persisted.deletedAt ? persisted : undefined;
  return {
    id: persisted?.id ?? `entry-${crypto.randomUUID()}`,
    logicalDate,
    localTime: input.localTime ?? existing?.localTime ?? DEFAULT_LOCAL_TIME,
    timezone: input.timezone ?? existing?.timezone ?? "",
    timezoneOffsetMinutes:
      input.timezoneOffsetMinutes ?? existing?.timezoneOffsetMinutes ?? null,
    moodId: input.moodId,
    legacyNoteTitle: input.legacyNoteTitle ?? existing?.legacyNoteTitle ?? null,
    legacyNote: input.legacyNote ?? existing?.legacyNote ?? null,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
    replaces: {
      version: persisted?.version ?? 0,
      deletedAt: persisted?.deletedAt ?? null,
    },
  };
}
