import type { EventEmitter } from "@app/common/features/core/events/event-emitter";
/** A request that changed data on the backend and got an answer that is not an error. */
export type ApiWriteEvent = {
  method: string;
  /** The URL path, such as `/api/notes/123`. */
  path: string;
};
export type ApiWriteEvents = Pick<EventEmitter<ApiWriteEvent>, "listen">;
