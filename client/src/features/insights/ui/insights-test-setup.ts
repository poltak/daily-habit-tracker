import {
  todayOf,
  saveOnAnotherDevice,
} from "../../core/tests/journal-fixtures.js";
import { addDays } from "@app/common/features/core/utils/logical-date";
import type {
  FullApplication,
  LogicTestParams,
} from "../../core/tests/full-application.js";

export type InsightsTestParams = LogicTestParams & {
  seed?: (app: FullApplication) => Promise<unknown>;
};

export async function insightsInputs(
  app: FullApplication,
  seed: InsightsTestParams["seed"],
) {
  await app.backend.logic.catalog.read();
  await seed?.(app);
  return { ...app.frontend, initialInputs: { weekEndsOn: 0 } };
}

/** Five days up to today: Gym on the good days, Cook on the bad ones. */
export async function saveFiveDays(app: FullApplication) {
  const today = todayOf(app);
  const days = [
    { back: 0, moodId: "mood-rad", activityIds: ["activity-gym"] },
    { back: 1, moodId: "mood-good", activityIds: ["activity-gym"] },
    { back: 2, moodId: "mood-meh", activityIds: ["activity-cook"] },
    {
      back: 3,
      moodId: "mood-good",
      activityIds: ["activity-gym", "activity-reading"],
    },
    { back: 4, moodId: "mood-bad", activityIds: ["activity-cook"] },
  ];
  for (const day of days) {
    await saveOnAnotherDevice(app, {
      logicalDate: addDays(today, -day.back),
      moodId: day.moodId,
      activityIds: day.activityIds,
    });
  }
  return today;
}

/** Save `count` days that end `endBack` days before today. */
export async function saveRun(
  app: FullApplication,
  input: { endBack: number; count: number; moodId: (back: number) => string },
) {
  const today = todayOf(app);
  for (let back = input.endBack; back < input.endBack + input.count; back++) {
    await saveOnAnotherDevice(app, {
      logicalDate: addDays(today, -back),
      moodId: input.moodId(back),
    });
  }
}
