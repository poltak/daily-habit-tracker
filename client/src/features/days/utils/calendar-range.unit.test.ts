import { describe, expect, it } from "vitest";
import { monthCells } from "@app/common/features/days/utils/month-grid";
import { weekDateRange } from "@app/common/features/core/utils/logical-date";
import {
  buildGoalHistory,
  goalCompletionRange,
} from "@app/common/features/goals/utils/goal-history";

describe("calendar ranges", () => {
  it("aligns a leap month with the owner's first weekday", () => {
    const cells = monthCells({ month: "2024-02", weekEndsOn: 0 });
    expect(cells.slice(0, 4)).toEqual([null, null, null, "2024-02-01"]);
    expect(cells).toHaveLength(32);
    expect(cells.at(-1)).toBe("2024-02-29");
  });

  it("limits partial weeks and completion queries to valid dates", () => {
    expect(weekDateRange("0000-01-01", 0)).toEqual({
      startDate: "0000-01-01",
      endDate: "0000-01-02",
    });
    expect(weekDateRange("9999-12-31", 0)).toEqual({
      startDate: "9999-12-27",
      endDate: "9999-12-31",
    });
    expect(goalCompletionRange("0000-01-03", "9999-12-30")).toEqual({
      startDate: "0000-01-01",
      endDate: "9999-12-31",
    });
    expect(goalCompletionRange("2024-02-01", "2024-02-29")).toEqual({
      startDate: "2024-01-26",
      endDate: "2024-03-06",
    });
  });

  it("ends the calendar and goal history at the last four-digit date", () => {
    const cells = monthCells({ month: "9999-12", weekEndsOn: 0 });
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(cells.at(-1)).toBe("9999-12-31");
    const history = buildGoalHistory({
      goal: {
        id: "read",
        name: "Read",
        activityId: null,
        materialIcon: "book",
        repeatType: "daily",
        scheduleType: "daily",
        archived: false,
        sortOrder: 1,
        reminderEnabled: false,
      },
      startDate: "9999-12-30",
      endDate: "9999-12-31",
      asOf: "9999-12-31",
      completedDates: ["9999-12-31"],
      firstCompletedDate: "9999-12-31",
      weekEndsOn: 0,
    });
    expect(history.days.map((day) => day.logicalDate)).toEqual([
      "9999-12-30",
      "9999-12-31",
    ]);
    expect(history.weeks).toMatchObject([
      { weekStart: "9999-12-27", weekEnd: "9999-12-31", completedCount: 1 },
    ]);
  });
});
