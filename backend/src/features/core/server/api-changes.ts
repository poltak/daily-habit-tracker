import type { EntityChanges } from "@app/common/features/core/utils/change-envelope";
import type { Note } from "../../notes/storage/types.js";

/**
 * Each kind of entity that a client caches, and that a write route can give in
 * its change envelope. A feature with a cache adds its kind here.
 */
export interface ApiChanges {
  notes?: EntityChanges<Note>;
}
