// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { Activity, useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Logic, type TaskState } from "@app/common/features/core/logic/logic";
import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import { useLogic } from "./use-logic.js";
import { useLogicState } from "./use-logic-state.js";
import { renderInApp } from "./use-logic-test-app.js";

afterEach(cleanup);

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

interface ActivityDeps {
  trace: string[];
  /** A source outside the Logic, such as a socket, that sends ticks. */
  ticks: Set<() => void>;
  cleanupGate?: Promise<void>;
}

interface ActivityInputs {
  label: string;
}

interface ActivityState {
  count: number;
  label: string;
  loadState: TaskState;
  loadError: string | null;
}

class VisitsPlugin extends LogicPlugin<ActivityDeps, { visits: number }> {
  constructor(deps: ActivityDeps) {
    super({ deps, initialState: { visits: 0 } });
  }

  protected override async onInitialize(): Promise<void> {
    this.deps.trace.push("plugin:init");
    this.setState({ visits: this.state.visits + 1 });
  }

  protected override async onCleanup(): Promise<void> {
    this.deps.trace.push("plugin:cleanup");
  }
}

class ActivityLogic extends Logic<
  ActivityDeps & { initialInputs: ActivityInputs },
  ActivityState,
  never,
  { visits: VisitsPlugin }
> {
  readonly signals: AbortSignal[] = [];

  constructor(deps: ActivityDeps & { initialInputs: ActivityInputs }) {
    super({
      deps,
      initialState: {
        count: 0,
        label: deps.initialInputs.label,
        loadState: "pristine",
        loadError: null,
      },
      plugins: { visits: (pluginDeps) => new VisitsPlugin(pluginDeps) },
    });
  }

  increment(): void {
    this.setState({ count: this.state.count + 1 });
  }

  load(gate: Promise<void>): Promise<void> {
    return this.executeTask("load", () => gate);
  }

  protected override onInputsChange(): void {
    this.setState({ label: this.currentInputs.label });
  }

  protected override async onInitialize(): Promise<void> {
    this.deps.trace.push("init");
    this.signals.push(this.signal);
    const onTick = () => this.increment();
    this.deps.ticks.add(onTick);
    this.registerCleanup(() => this.deps.ticks.delete(onTick));
  }

  protected override async onCleanup(): Promise<void> {
    this.deps.trace.push("cleanup");
    await this.deps.cleanupGate;
  }
}

function Observer({ logic }: { logic: ActivityLogic }) {
  const state = useLogicState(logic);
  return <output aria-label="observer">{state.count}</output>;
}

interface ViewProps {
  deps: ActivityDeps;
  label: string;
  onLogic: (logic: ActivityLogic) => void;
}

function ActivityView({ deps, label, onLogic }: ViewProps) {
  const { logic, state } = useLogic({
    LogicClass: ActivityLogic,
    deps,
    inputs: { label },
  });
  const visits = useLogicState(logic.plugins.visits).visits;

  useEffect(() => {
    onLogic(logic);
  }, [logic, onLogic]);

  return (
    <>
      <button onClick={() => logic.increment()}>
        {`${state.label}:${state.count}:${state.loadState}:${visits}`}
      </button>
      <Observer logic={logic} />
    </>
  );
}

function Host({
  mode,
  strict = false,
  ...props
}: ViewProps & { mode: "visible" | "hidden"; strict?: boolean }) {
  const view = (
    <Activity mode={mode}>
      <ActivityView {...props} />
    </Activity>
  );
  return strict ? <React.StrictMode>{view}</React.StrictMode> : view;
}

function setup(extraDeps: Partial<ActivityDeps> = {}) {
  const deps: ActivityDeps = { trace: [], ticks: new Set(), ...extraDeps };
  const logics: ActivityLogic[] = [];
  const onLogic = (logic: ActivityLogic) => {
    logics.push(logic);
  };
  const count = (entry: string) =>
    deps.trace.filter((item) => item === entry).length;
  const tick = () =>
    act(() => {
      for (const listener of deps.ticks) {
        listener();
      }
    });
  return { deps, logics, onLogic, count, tick };
}

const button = () => screen.getByRole("button", { hidden: true });
const observer = () =>
  screen.getByLabelText("observer", { selector: "output" });

describe("useLogic inside an Activity", () => {
  for (const strict of [false, true]) {
    it(`keeps the state and starts the same instance again each time it shows${strict ? " in Strict Mode" : ""}`, async () => {
      const { deps, logics, onLogic, count, tick } = setup();
      const props = { deps, label: "a", onLogic, strict };
      const { rerender, unmount } = renderInApp(
        <Host {...props} mode="visible" />,
      );
      await waitFor(() => expect(count("init")).toBe(1));
      fireEvent.click(button());
      await tick();
      expect(button().textContent).toBe("a:2:pristine:1");

      for (let cycle = 1; cycle <= 3; cycle += 1) {
        rerender(<Host {...props} mode="hidden" />);
        await waitFor(() => expect(count("cleanup")).toBe(cycle));
        expect(count("plugin:cleanup")).toBe(cycle);
        expect(deps.ticks.size).toBe(0);
        expect(logics[0]?.signals.at(-1)?.aborted).toBe(true);

        rerender(<Host {...props} mode="visible" />);
        await waitFor(() => expect(count("init")).toBe(cycle + 1));
        expect(count("plugin:init")).toBe(cycle + 1);
        expect(deps.ticks.size).toBe(1);
        expect(logics[0]?.signals.at(-1)?.aborted).toBe(false);

        // The state stayed, and the owner and an observer render new state.
        await tick();
        await waitFor(() =>
          expect(button().textContent).toBe(
            `a:${2 + cycle}:pristine:${1 + cycle}`,
          ),
        );
        expect(observer().textContent).toBe(String(2 + cycle));
      }
      expect(new Set(logics).size).toBe(1);

      unmount();
      await waitFor(() => expect(count("cleanup")).toBe(4));
      expect(deps.ticks.size).toBe(0);
      expect(count("init")).toBe(4);
    });
  }

  it("cleans up once when it unmounts while hidden", async () => {
    const { deps, onLogic, count } = setup();
    const props = { deps, label: "a", onLogic };
    const { rerender, unmount } = renderInApp(
      <Host {...props} mode="visible" />,
    );
    await waitFor(() => expect(count("init")).toBe(1));

    rerender(<Host {...props} mode="hidden" />);
    await waitFor(() => expect(count("cleanup")).toBe(1));
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(count("cleanup")).toBe(1);
    expect(count("init")).toBe(1);
    expect(deps.ticks.size).toBe(0);
  });

  it("gives the Logic the inputs that changed while hidden", async () => {
    const { deps, onLogic, count } = setup();
    const { rerender } = renderInApp(
      <Host deps={deps} label="a" onLogic={onLogic} mode="visible" />,
    );
    await waitFor(() => expect(count("init")).toBe(1));

    rerender(<Host deps={deps} label="a" onLogic={onLogic} mode="hidden" />);
    await waitFor(() => expect(count("cleanup")).toBe(1));
    rerender(<Host deps={deps} label="b" onLogic={onLogic} mode="hidden" />);
    rerender(<Host deps={deps} label="b" onLogic={onLogic} mode="visible" />);
    await waitFor(() => expect(button().textContent).toBe("b:0:pristine:2"));
  });

  it("lets a task that hiding interrupted run again, and ignores its late end", async () => {
    const { deps, logics, onLogic, count } = setup();
    const props = { deps, label: "a", onLogic };
    const { rerender } = renderInApp(<Host {...props} mode="visible" />);
    await waitFor(() => expect(count("init")).toBe(1));

    const interrupted = createDeferred();
    act(() => {
      void logics[0]?.load(interrupted.promise);
    });
    expect(button().textContent).toBe("a:0:running:1");

    rerender(<Host {...props} mode="hidden" />);
    await waitFor(() => expect(count("cleanup")).toBe(1));
    rerender(<Host {...props} mode="visible" />);
    await waitFor(() => expect(button().textContent).toBe("a:0:pristine:2"));

    const next = createDeferred();
    act(() => {
      void logics[0]?.load(next.promise);
    });
    expect(button().textContent).toBe("a:0:running:2");
    await act(async () => {
      interrupted.resolve();
      await interrupted.promise;
    });
    expect(button().textContent).toBe("a:0:running:2");
    await act(async () => {
      next.resolve();
      await next.promise;
    });
    expect(button().textContent).toBe("a:0:success:2");
  });

  it("starts again after a slow cleanup ends, and keeps the new subscriptions", async () => {
    const gate = createDeferred();
    const { deps, onLogic, count, tick } = setup({ cleanupGate: gate.promise });
    const props = { deps, label: "a", onLogic };
    const { rerender } = renderInApp(<Host {...props} mode="visible" />);
    await waitFor(() => expect(count("init")).toBe(1));

    rerender(<Host {...props} mode="hidden" />);
    await waitFor(() => expect(count("cleanup")).toBe(1));
    rerender(<Host {...props} mode="visible" />);
    fireEvent.click(button());
    expect(button().textContent).toBe("a:1:pristine:1");
    expect(count("init")).toBe(1);

    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
    await waitFor(() => expect(count("init")).toBe(2));
    await tick();
    fireEvent.click(button());
    expect(button().textContent).toBe("a:3:pristine:2");
    expect(observer().textContent).toBe("3");
  });
});
