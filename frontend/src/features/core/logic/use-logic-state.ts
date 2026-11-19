import {
  useCallback,
  useLayoutEffect,
  useRef,
  // oxlint-disable-next-line stack/no-component-state -- This state holds the record of the fields that the component read, not UI state.
  useState,
  useSyncExternalStore,
} from "react";
import { createProxy, isChanged } from "proxy-compare";
import type { Unsubscribe } from "@app/common/features/core/events/event-emitter";

export interface LogicStateStore<State extends object> {
  readonly state: Readonly<State>;
  subscribe(listener: () => void): Unsubscribe;
}

// `createProxy` checks each key of an object for a property that a proxy
// cannot give, and without this it checks again on each read. All hooks
// share the result, so a map with 2,000 keys is checked once, not once for
// each read of each component.
const checkedObjects = new WeakMap<object, unknown>();

/** Whether a field that the last commit read differs in the next state. */
function readChanged(
  rendered: object | null,
  next: object,
  reads: WeakMap<object, unknown>,
): boolean {
  if (rendered === null) {
    return true;
  }
  // Without a read, `isChanged` compares the two states by identity, and each
  // write would render a component that shows no field.
  return reads.has(rendered) && isChanged(rendered, next, reads, new WeakMap());
}

/**
 * Observe the fields of a Logic's state that the component reads. The
 * component renders again only when one of those fields changes. The state
 * that it returns records each read during render, to any depth, so no code
 * names the fields a second time.
 *
 * The record lasts as long as the component, and a read stays in it while the
 * object that it was read from stays in the state. So a read in a part of the
 * render that React Compiler skips later is still in the record. The Logic
 * must keep the objects of the state that did not change, as `setState` does
 * for each field that it does not get.
 */
export function useLogicState<State extends object>(
  logic: LogicStateStore<State>,
): Readonly<State> {
  const [record] = useState(() => ({
    reads: new WeakMap<object, unknown>(),
    proxies: new WeakMap<object, unknown>(),
  }));
  const renderedRef = useRef<Readonly<State> | null>(null);

  const subscribe = useCallback(
    (listener: () => void) =>
      logic.subscribe(() => {
        if (readChanged(renderedRef.current, logic.state, record.reads)) {
          listener();
        }
      }),
    [logic, record],
  );
  const getSnapshot = useCallback(() => logic.state, [logic]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Effect: keeps the state of the last commit, which the subscription
  // compares each later state of the Logic with.
  useLayoutEffect(() => {
    renderedRef.current = state;
  });

  return createProxy(state, record.reads, record.proxies, checkedObjects);
}
