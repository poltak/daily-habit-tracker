import type {
  Activity,
  ActivityGroup,
  Goal,
} from "@app/common/features/catalog/types";
import type { Settings } from "@app/common/features/settings/types";
import type { EntityChanges } from "@app/common/features/core/utils/change-envelope";

/**
 * Each kind of entity that a client caches, and that a write route can give in
 * its change envelope. A feature with a cache adds its kind here.
 */
export interface ApiChanges {
  activityGroups?: EntityChanges<ActivityGroup>;
  activities?: EntityChanges<Activity>;
  goals?: EntityChanges<Goal>;
  /** The whole record after the write. Settings has one record and no ID. */
  settings?: Settings;
}
