import { createContext } from "react";
import { Logic } from "@app/common/features/core/logic/logic";

interface KeepAliveScopeDeps {
  initialInputs: { hidden: boolean };
}

interface KeepAliveScopeState {
  hidden: boolean;
}

/**
 * One route that `KeepAliveOutlet` keeps. While the route is hidden, `useLogic`
 * does not clean up the Logic classes of the route, because the route can show
 * again. The cleanup of the scope, when the outlet drops the route, cleans them
 * up.
 */
export class KeepAliveScope extends Logic<
  KeepAliveScopeDeps,
  KeepAliveScopeState
> {
  private readonly deferredCleanups = new Set<() => void>();
  private scrollY = 0;

  constructor(deps: KeepAliveScopeDeps) {
    super({ deps, initialState: { hidden: deps.initialInputs.hidden } });
  }

  protected override onInputsChange(): void {
    this.setState({ hidden: this.currentInputs.hidden });
  }

  /** True after the outlet dropped the route. */
  get isDropped(): boolean {
    return this.signal.aborted;
  }

  /**
   * Runs `cleanup` when the outlet drops the route, or at once when it has
   * dropped it. Gives a function that cancels the cleanup, for a route that
   * shows again.
   */
  deferCleanup(cleanup: () => void): () => void {
    if (this.isDropped) {
      cleanup();
      return () => undefined;
    }
    this.deferredCleanups.add(cleanup);
    return () => this.deferredCleanups.delete(cleanup);
  }

  saveScroll(scrollY: number): void {
    this.scrollY = scrollY;
  }

  get savedScroll(): number {
    return this.scrollY;
  }

  protected override async onCleanup(): Promise<void> {
    const cleanups = [...this.deferredCleanups];
    this.deferredCleanups.clear();
    for (const cleanup of cleanups) {
      cleanup();
    }
  }
}

/** The scope of the kept route around a component, or null outside one. */
export const KeepAliveContext = createContext<KeepAliveScope | null>(null);
