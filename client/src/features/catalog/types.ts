import type { CatalogGlobalPlugin } from "./ui/catalog-global-plugin.js";

/** Where a notice about a catalog change shows: the log or the Setup page. */
export type NoticeTarget = "log" | "settings";

/** What a Logic of a page gets in `deps` to read, load and change the catalog. */
export type CatalogReader = CatalogGlobalPlugin["reader"];

/** The fields that a change of a group or an activity can carry. */
export interface ItemPatch {
  name?: string;
  archived?: boolean;
  groupId?: string;
  icon?: string;
}

/** What a change of a goal carries. */
export interface GoalPatch {
  name?: string;
  activityId?: string | null;
  materialIcon?: string;
  repeatType?: "daily" | "weekly";
  scheduleType?: "daily" | "weekdays" | "times_per_week";
  targetPerWeek?: number | null;
  weekdaysMask?: number | null;
  archived?: boolean;
}

/**
 * `catalogChanged`: the catalog changed, so the pages that show it read the
 * open day again, and the page that the owner returns to shows the notice.
 * The catalog itself is in the global `catalog` plugin, which merges the
 * changes of each write.
 */
export type CatalogEvent = {
  type: "catalogChanged";
  /** A message for the page that the owner returns to. */
  notice?: { target: NoticeTarget; text: string };
};
