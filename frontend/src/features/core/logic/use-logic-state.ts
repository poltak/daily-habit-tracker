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

/**
 * The reads of the renders of one state. `proxy-compare` writes each read
 * here. Until the commit, a read can start the record of an object. After
 * it, a read from a handler, an effect or a Logic that got part of the state
 * can only add a field to an object that render read into. Without that
 * limit, a map that render only passed on, such as one in the `inputs` of a
 * Logic, would get a record when the Logic reads one entry. The component
 * would then compare the map by that entry, and miss a new entry.
 *
 * The record of the state itself can start at any time. Without it the
 * component renders again for no write, so a record can only add writes that
 * render it again. React Compiler can keep this object for a later render of
 * the same state, such as one that shows a field for the first time.
 */
class RenderReads {
  private open = true;

  constructor(
    private readonly reads: WeakMap<object, unknown>,
    readonly state: object,
  ) {}

  get(key: object): unknown {
    return this.reads.get(key);
  }

  set(key: object, value: unknown): this {
    if (this.open || key === this.state) {
      this.reads.set(key, value);
    }
    return this;
  }

  // `proxy-compare` deletes a record to compare the object by identity, which
  // only makes the component follow more.
  delete(key: object): boolean {
    return this.reads.delete(key);
  }

  close(): void {
    this.open = false;
  }
}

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
  // One for each state. When React Compiler keeps a render of the same state,
  // its reads after the commit can only add fields, as above.
  const renderReads = new RenderReads(record.reads, state);

  // Effect: keeps the state of the last commit, which the subscription
  // compares each later state of the Logic with, and closes the record of
  // its render.
  useLayoutEffect(() => {
    renderedRef.current = state;
    renderReads.close();
  });

  return createProxy(
    state,
    renderReads as unknown as WeakMap<object, unknown>,
    record.proxies,
    checkedObjects,
  );
}
