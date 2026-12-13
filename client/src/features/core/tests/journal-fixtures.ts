import {
  addDays,
  logicalDateInTimeZone,
} from "@app/common/features/core/utils/logical-date";
import type { FullApplication } from "../../core/tests/full-application.js";

/** Today on the clock of the test device. */
export function todayOf(app: FullApplication): string {
  const { clock } = app.frontend.services;
  return logicalDateInTimeZone({
    now: clock.now(),
    timeZone: clock.timeZone(),
  });
}

export function daysAgo(app: FullApplication, days: number): string {
  return addDays(todayOf(app), -days);
}

/** Save a day on the backend, as another device of the owner does. */
export function saveOnAnotherDevice(
  app: FullApplication,
  input: {
    logicalDate: string;
    moodId: string;
    activityIds?: string[];
    expectedVersion?: number;
  },
) {
  return app.backend.logic.days.saveEntry({
    logicalDate: input.logicalDate,
    input: {
      moodId: input.moodId,
      activityIds: input.activityIds ?? [],
      completedGoalIds: [],
      ...(input.expectedVersion === undefined
        ? {}
        : { expectedVersion: input.expectedVersion }),
    },
  });
}
