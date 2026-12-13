import {
  addDays,
  calendarDayCount,
  daysSinceWeekStart,
  monthDateRange,
} from "../../core/utils/logical-date.js";

/**
 * The cells of a calendar month, one row for each week. A `null` cell pads the
 * first week, so the first day of the month falls under its weekday.
 */
export function monthCells({
  month,
  weekEndsOn,
}: {
  month: string;
  weekEndsOn: number;
}): (string | null)[] {
  const { startDate, endDate } = monthDateRange(month);
  const blanks = daysSinceWeekStart(startDate, weekEndsOn);
  const cells: (string | null)[] = Array.from({ length: blanks }, () => null);
  const count = calendarDayCount(startDate, endDate);
  for (let offset = 0; offset < count; offset++) {
    cells.push(addDays(startDate, offset));
  }
  return cells;
}
