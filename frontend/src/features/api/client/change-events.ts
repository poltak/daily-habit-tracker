import type { EventEmitter } from "@app/common/features/core/events/event-emitter";
import type { ApiChanges as BackendApiChanges } from "backend/api";
import type { JSONParsed } from "hono/utils/types";

/** The `changes` of a change envelope, as the client parses them. */
export type ApiChanges = JSONParsed<BackendApiChanges>;
export interface ApiChangeEvent {
  changes: ApiChanges;
  /**
   * The `performance.now()` time when the request started. A plugin ignores
   * the changes of a request that started before its last reset, so that the
   * write of one user does not reach the cache of the next user.
   */
  startedAt: number;
}

export type ApiChangeEvents = Pick<EventEmitter<ApiChangeEvent>, "listen">;
