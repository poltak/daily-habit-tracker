import {
  useCallback,
  useEffect,
  useRef,
  // oxlint-disable-next-line stack/no-component-state -- This state holds the owned Logic instance, not UI state.
  useState,
  useSyncExternalStore,
} from "react";
import type { Unsubscribe } from "@app/common/features/core/events/event-emitter";
import { InitializationCancelledError } from "@app/common/features/core/logic/logic";
import type { LoggerServiceInterface } from "@app/common/features/core/services/types";
import { useFrontendApp } from "../ui/frontend-app-context.js";

export interface LogicStateStore<State extends object> {
  readonly state: Readonly<State>;
  subscribe(listener: () => void): Unsubscribe;
}

export interface OwnedLogic<
  State extends object,
> extends LogicStateStore<State> {
  initialize(): Promise<void>;
  cleanup(): Promise<void>;
}

type LogicErrorHandler = (error: unknown) => void | Promise<void>;

export interface UseLogicOptions<Deps, Instance extends OwnedLogic<object>> {
  LogicClass: new (deps: Deps) => Instance;
  /**
   * Compared by value: plain objects and arrays by their entries, anything else
   * by identity. A changed value creates a new Logic instance. Do not put a
   * function or object that is new on each render here; pass it through
   * `initialInputs` or a named Logic method.
   */
  deps: Deps;
  /** Receives a failed initialization or cleanup. Without it, the logger does. */
  onError?: LogicErrorHandler | undefined;
}

export interface UseLogicWithInputsOptions<
  Deps,
  Inputs,
  Instance extends OwnedLogic<object>,
> {
  LogicClass: new (deps: Deps & { initialInputs: Inputs }) => Instance;
  /**
   * Compared by value: plain objects and arrays by their entries, anything else
   * by identity. A changed value creates a new Logic instance. Do not put a
   * function or object that is new on each render here; pass it through
   * `initialInputs` or a named Logic method.
   */
  deps: Deps;
  /**
   * Passed to the constructor as `deps.initialInputs`. A changed value does not
   * create a new instance; send later changes through Logic methods.
   */
  initialInputs: Inputs;
  /** Receives a failed initialization or cleanup. Without it, the logger does. */
  onError?: LogicErrorHandler | undefined;
}

interface UseLogicResult<Instance extends OwnedLogic<object>> {
  logic: Instance;
  state: Instance["state"];
}

interface OwnedInstance<Instance> {
  LogicClass: unknown;
  deps: unknown;
  logic: Instance;
}

interface LogicOwner {
  activeEffects: number;
  errorHandler: LogicErrorHandler | undefined;
  logger: LoggerServiceInterface;
  initializationAttempted: boolean;
  initialization?: Promise<void>;
  reportedErrors: WeakSet<object>;
}

function reportDefaultError(error: unknown, owner: LogicOwner): void {
  owner.logger.error("A UI Logic failed to initialize or clean up", { error });
}

function reportError(error: unknown, owner: LogicOwner): void {
  if (typeof error === "object" && error !== null) {
    if (owner.reportedErrors.has(error)) {
      return;
    }
    owner.reportedErrors.add(error);
  }

  if (!owner.errorHandler) {
    reportDefaultError(error, owner);
    return;
  }

  try {
    void Promise.resolve(owner.errorHandler(error)).catch(
      (handlerError: unknown) => {
        reportDefaultError(
          new AggregateError(
            [error, handlerError],
            "The Logic error handler failed",
          ),
          owner,
        );
      },
    );
  } catch (handlerError) {
    reportDefaultError(
      new AggregateError(
        [error, handlerError],
        "The Logic error handler failed",
      ),
      owner,
    );
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Plain objects and arrays are the same when their entries are the same by this
 * check. Anything else, such as a service or a function, must be the same value.
 */
function sameDeps(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let index = 0; index < a.length; index += 1) {
      if (!sameDeps(a[index], b[index])) {
        return false;
      }
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) {
      return false;
    }
    for (const key of keys) {
      if (!Object.hasOwn(b, key) || !sameDeps(a[key], b[key])) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function createLogic<Instance extends OwnedLogic<object>>(
  options:
    | UseLogicOptions<unknown, Instance>
    | UseLogicWithInputsOptions<unknown, unknown, Instance>,
): OwnedInstance<Instance> {
  const { LogicClass, deps } = options;
  const construct = LogicClass as new (deps: unknown) => Instance;
  const logic =
    "initialInputs" in options
      ? new construct({
          ...(deps as object),
          initialInputs: options.initialInputs,
        })
      : new construct(deps);
  return { LogicClass, deps, logic };
}

/**
 * Create and own one Logic instance for the lifetime of the current class and
 * dependency values. Constructors and plugin factories must be pure.
 * Keep this hook above React trees that disconnect effects for delayed periods,
 * such as a hidden Activity. The Logic lifecycle cannot restart after cleanup.
 */
export function useLogic<Deps, Instance extends OwnedLogic<object>>(
  options: UseLogicOptions<Deps, Instance>,
): UseLogicResult<Instance>;
export function useLogic<Deps, Inputs, Instance extends OwnedLogic<object>>(
  options: UseLogicWithInputsOptions<Deps, Inputs, Instance>,
): UseLogicResult<Instance>;
export function useLogic<Instance extends OwnedLogic<object>>(
  options:
    | UseLogicOptions<unknown, Instance>
    | UseLogicWithInputsOptions<unknown, unknown, Instance>,
): UseLogicResult<Instance> {
  const { LogicClass, deps, onError } = options;
  // Held in state, not useMemo, so `initialInputs` can be read without being a
  // dependency. Only a new class or changed deps values create a new instance.
  const [owned, setOwned] = useState(() => createLogic(options));
  let logic = owned.logic;
  if (owned.LogicClass !== LogicClass || !sameDeps(owned.deps, deps)) {
    const next = createLogic(options);
    logic = next.logic;
    setOwned(next);
  }
  const ownersRef = useRef(new WeakMap<object, LogicOwner>());
  const { logger } = useFrontendApp().services;

  const subscribe = useCallback(
    (listener: () => void) => logic.subscribe(listener),
    [logic],
  );
  const getSnapshot = useCallback(
    () => logic.state as Instance["state"],
    [logic],
  );
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    const owners = ownersRef.current;
    let owner = owners.get(logic);
    if (!owner) {
      owner = {
        activeEffects: 0,
        errorHandler: onError,
        logger,
        initializationAttempted: false,
        reportedErrors: new WeakSet<object>(),
      };
      owners.set(logic, owner);
    }
    owner.activeEffects += 1;
    owner.errorHandler = onError;
    owner.logger = logger;

    if (!owner.initializationAttempted) {
      owner.initializationAttempted = true;
      try {
        owner.initialization = logic.initialize();
        void owner.initialization.catch((error: unknown) => {
          // Unmounting before initialization finishes is expected.
          if (!(error instanceof InitializationCancelledError)) {
            reportError(error, owner);
          }
        });
      } catch (error) {
        reportError(error, owner);
      }
    }

    return () => {
      owner.activeEffects -= 1;
      queueMicrotask(() => {
        if (owner.activeEffects !== 0) {
          return;
        }

        owners.delete(logic);
        try {
          void logic.cleanup().catch((error: unknown) => {
            reportError(error, owner);
          });
        } catch (error) {
          reportError(error, owner);
        }
      });
    };
  }, [logic, onError, logger]);

  return { logic, state };
}

/** Observe a Logic instance owned by another component or provider. */
export function useLogicInstance<State extends object>(
  logic: LogicStateStore<State>,
): Readonly<State> {
  const subscribe = useCallback(
    (listener: () => void) => logic.subscribe(listener),
    [logic],
  );
  const getSnapshot = useCallback(() => logic.state, [logic]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Observe one value of a Logic's state; the component rerenders only when that
 * value changes. `select` must return a value the state already holds, such as a
 * field. A new object or array on each call breaks React's snapshot contract.
 */
export function useLogicValue<State extends object, Value>(
  logic: LogicStateStore<State>,
  select: (state: Readonly<State>) => Value,
): Value {
  const subscribe = useCallback(
    (listener: () => void) => logic.subscribe(listener),
    [logic],
  );
  const getSnapshot = useCallback(() => select(logic.state), [logic, select]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
