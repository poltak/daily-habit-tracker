import type { EventEmitter } from "@app/common/features/core/events/event-emitter";
import type { LogicStateStore } from "./use-logic.js";

/**
 * How a local Logic depends on global state: it reads the state, subscribes,
 * listens to events, and calls the load methods in `Loads`. It can reach no
 * other method of the plugin.
 */
export type GlobalReader<
  State extends object,
  Event,
  Loads extends object = Record<never, never>,
> = LogicStateStore<State> & {
  readonly events: Pick<EventEmitter<Event>, "listen">;
} & Readonly<Loads>;

interface ReadablePlugin<
  State extends object,
  Event,
> extends LogicStateStore<State> {
  readonly events: Pick<EventEmitter<Event>, "listen">;
}

/**
 * Returns a new frozen object with only the reader's members. Without it, a
 * cast could give a local Logic the whole plugin.
 */
export function createReader<
  State extends object,
  Event,
  Loads extends object = Record<never, never>,
>(
  plugin: ReadablePlugin<State, Event>,
  loads?: Loads,
): GlobalReader<State, Event, Loads> {
  const reader = {
    ...loads,
    get state() {
      return plugin.state;
    },
    subscribe: (listener: () => void) => plugin.subscribe(listener),
    events: Object.freeze({
      listen: (listener: Parameters<typeof plugin.events.listen>[0]) =>
        plugin.events.listen(listener),
    }),
  };
  return Object.freeze(reader) as GlobalReader<State, Event, Loads>;
}
