import { describe, expect, it } from "vitest";
import { ApiRequestError } from "../../api/client/api-client.js";
import { setupLogicTest } from "../../core/tests/full-application.js";
import type { GoalPatch, ItemPatch } from "../types.js";

function setupTest() {
  return setupLogicTest({}, async (app) => {
    await app.backend.logic.catalog.read();
    return app.global.plugins.catalog;
  });
}

describe("CatalogGlobalPlugin writes", () => {
  it("should reorder items, and refuse a move from a stale view", async () => {
    const { logic } = await setupTest();
    await logic.reader.ensureCatalog();

    await logic.reader.reorder({
      kind: "group",
      updates: [
        { id: "group-health", sortOrder: 1, expectedSortOrder: 0 },
        { id: "group-work", sortOrder: 0, expectedSortOrder: 1 },
      ],
    });
    const stale = logic.reader.reorder({
      kind: "group",
      updates: [{ id: "group-health", sortOrder: 9, expectedSortOrder: 0 }],
    });

    await expect(stale).rejects.toMatchObject({
      status: 409,
      message: "Setup changed on another device. Refresh before reordering.",
    });
    expect(logic.state.groups.map((group) => group.id).slice(0, 2)).toEqual([
      "group-work",
      "group-health",
    ]);
  });

  it("should throw the text that the owner reads when the backend refuses", async () => {
    const { logic } = await setupTest();

    const error = await logic.reader
      .createGroup({ name: "   " })
      .catch((e) => e);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({
      status: 400,
      message: "Group name is required.",
    });
    await expect(
      logic.reader.createActivity({
        name: "Yoga",
        groupId: "group-missing",
        icon: "category",
      }),
    ).rejects.toMatchObject({ message: "Choose an activity group." });
    await expect(
      logic.reader.patchGoal({
        id: "goal-read",
        patch: { activityId: "activity-missing" },
      }),
    ).rejects.toMatchObject({ message: "Choose an activity for the goal." });
    await expect(
      logic.reader.remove({ kind: "activity", id: "activity-missing" }),
    ).rejects.toMatchObject({ message: "Activity not found." });
  });

  it("should give a goal with a weekday mask the weekdays schedule", async () => {
    const { logic } = await setupTest();

    const goal = await logic.reader.patchGoal({
      id: "goal-read",
      patch: {
        repeatType: "daily",
        weekdaysMask: 0b0111110,
        materialIcon: "star",
        activityId: null,
      },
    });

    expect(goal).toMatchObject({
      scheduleType: "weekdays",
      weekdaysMask: 0b0111110,
      materialIcon: "star",
      activityId: null,
    });
  });

  it("should pick the icon of an activity from its name when the owner chose no icon", async () => {
    const { logic } = await setupTest();
    await logic.reader.ensureCatalog();

    const created = await logic.reader.createActivity({
      name: "Test reading",
      groupId: "group-health",
      icon: "category",
    });
    await logic.reader.patchItem({
      kind: "activity",
      id: "activity-gym",
      patch: { name: "Running", icon: "category", groupId: "group-home" },
    });

    expect(created).toMatchObject({ icon: "menu_book" });
    expect(
      logic.state.activities.find((activity) => activity.id === "activity-gym"),
    ).toMatchObject({ name: "Running", icon: "fitness_center" });
  });

  it("should refuse the rules of the catalog with the text that the owner reads, and change nothing", async () => {
    const { logic, backend } = await setupTest();
    const readRows = async () => ({
      groups: await backend.db
        .selectFrom("activityGroups")
        .selectAll()
        .execute(),
      activities: await backend.db
        .selectFrom("activities")
        .selectAll()
        .execute(),
      goals: await backend.db.selectFrom("goals").selectAll().execute(),
    });
    const patchGoal = (patch: Record<string, unknown>) =>
      logic.reader.patchGoal({ id: "goal-read", patch: patch as GoalPatch });
    const rows: [string, () => Promise<unknown>, string][] = [
      [
        "an empty name",
        () => logic.reader.createGroup({ name: " " }),
        "Group name is required.",
      ],
      [
        "an activity with no group",
        () =>
          logic.reader.createActivity({
            name: "Yoga",
            groupId: undefined as unknown as string,
            icon: "category",
          }),
        "Choose an activity group.",
      ],
      [
        "an activity in an unknown group",
        () =>
          logic.reader.createActivity({
            name: "Yoga",
            groupId: "group-gone",
            icon: "category",
          }),
        "Choose an activity group.",
      ],
      [
        "a goal for an unknown activity",
        () => patchGoal({ activityId: "activity-gone" }),
        "Choose an activity for the goal.",
      ],
      [
        "an unknown schedule",
        () => patchGoal({ scheduleType: "monthly" }),
        "Choose Daily or Weekly for goal repeat.",
      ],
      [
        "the weekday mask 0",
        () => patchGoal({ repeatType: "daily", weekdaysMask: 0 }),
        "Daily goals must include at least one weekday.",
      ],
      [
        "the weekday mask 128",
        () => patchGoal({ repeatType: "daily", weekdaysMask: 128 }),
        "Daily goals must include at least one weekday.",
      ],
      [
        "a weekly goal with 0 days",
        () => patchGoal({ repeatType: "weekly", targetPerWeek: 0 }),
        "Weekly goals must target between 1 and 7 days.",
      ],
      [
        "a weekly goal with 8 days",
        () => patchGoal({ repeatType: "weekly", targetPerWeek: 8 }),
        "Weekly goals must target between 1 and 7 days.",
      ],
      [
        "a start date that is not a date",
        () =>
          logic.reader.createGoal({ name: "Swim", startDate: "2026-02-30" }),
        "Choose a valid goal start date.",
      ],
      [
        "the reminder time 25:00",
        () => patchGoal({ reminderTime: "25:00" }),
        "Choose a valid reminder time.",
      ],
      [
        "the reminder time 8:30",
        () => patchGoal({ reminderTime: "8:30" }),
        "Choose a valid reminder time.",
      ],
      [
        "a field that an activity does not have",
        () =>
          logic.reader.patchItem({
            kind: "activity",
            id: "activity-gym",
            patch: { reminderTime: "08:30" } as ItemPatch,
          }),
        "Unsupported activity field: reminderTime.",
      ],
      [
        "a field that a goal does not have",
        () => patchGoal({ startDate: "2026-01-01" }),
        "Unsupported goal field: startDate.",
      ],
      [
        "an empty list of moves",
        () => logic.reader.reorder({ kind: "group", updates: [] }),
        "Choose items to reorder.",
      ],
      [
        "a move of the same item twice",
        () =>
          logic.reader.reorder({
            kind: "group",
            updates: [
              { id: "group-work", sortOrder: 0, expectedSortOrder: 1 },
              { id: "group-work", sortOrder: 1, expectedSortOrder: 1 },
            ],
          }),
        "Reorder item IDs must be unique non-empty strings.",
      ],
      [
        "a move of an item that does not exist",
        () =>
          logic.reader.reorder({
            kind: "group",
            updates: [
              { id: "group-missing", sortOrder: 0, expectedSortOrder: 0 },
            ],
          }),
        "Catalog item not found.",
      ],
    ];
    const before = await readRows();

    for (const [name, send, text] of rows) {
      const error = await send().catch((e: unknown) => e);

      expect(error, name).toBeInstanceOf(ApiRequestError);
      const { status, message, issues } = error as ApiRequestError;
      expect(status, name).toBe(400);
      expect(
        [message, ...(issues ?? []).map((issue) => issue.message)].join(" "),
        name,
      ).toContain(text);
      expect(await readRows(), name).toEqual(before);
    }
  });
});
