// @vitest-environment jsdom
import { act, cleanup, screen } from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
  type Location,
  type NavigateFunction,
} from "react-router";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Logic } from "@app/common/features/core/logic/logic";
import { useLogic } from "../logic/use-logic.js";
import { renderInApp } from "../logic/use-logic-test-app.js";
import { KeepAliveOutlet } from "./keep-alive-outlet.js";

afterEach(cleanup);

interface PageDeps {
  pageId: string;
  trace: string[];
  /** The initialization waits for it, and then for the route to show. */
  gate?: Promise<void> | undefined;
}

class PageLogic extends Logic<PageDeps, { value: number }> {
  constructor(deps: PageDeps) {
    super({ deps, initialState: { value: 0 } });
  }

  increment(): void {
    this.setState({ value: this.state.value + 1 });
  }

  /** A poll that runs only while the page shows. */
  async nextPollRound(): Promise<void> {
    await this.whenActive();
    this.deps.trace.push(`poll:${this.deps.pageId}`);
  }

  protected override async onInitialize(): Promise<void> {
    this.deps.trace.push(`init:${this.deps.pageId}`);
    if (!this.deps.gate) {
      return;
    }
    await this.deps.gate;
    await this.whenActive();
    if (this.signal.aborted) {
      return;
    }
    this.deps.trace.push(`ready:${this.deps.pageId}`);
  }

  protected override onActiveChange(active: boolean): void {
    this.deps.trace.push(`${active ? "show" : "hide"}:${this.deps.pageId}`);
  }

  protected override async onCleanup(): Promise<void> {
    this.deps.trace.push(`cleanup:${this.deps.pageId}`);
  }
}

function setup(
  routeKey?: (location: Location) => string,
  gates = new Map<string, Promise<void>>(),
) {
  const trace: string[] = [];
  const logics = new Map<string, PageLogic>();
  const router: { navigate?: NavigateFunction } = {};

  function Page() {
    const pageId = useParams().pageId ?? "";
    const [params] = useSearchParams();
    const { logic, state } = useLogic({
      LogicClass: PageLogic,
      deps: { pageId, trace, gate: gates.get(pageId) },
    });
    // Effect: gives the test the Logic of each page.
    useEffect(() => {
      logics.set(pageId, logic);
    }, [pageId, logic]);
    return (
      <p>
        page {pageId} value {state.value}
        {params.get("tab") && ` tab ${params.get("tab")}`}
      </p>
    );
  }

  function Navigator() {
    const navigate = useNavigate();
    // Effect: gives the test the router's navigate function.
    useEffect(() => {
      router.navigate = navigate;
    }, [navigate]);
    return null;
  }

  const view = renderInApp(
    <MemoryRouter initialEntries={["/pages/1"]}>
      <Navigator />
      <Routes>
        <Route element={<KeepAliveOutlet routeKey={routeKey} />}>
          <Route path="/pages/:pageId" element={<Page />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  const go = async (path: string, options?: { replace: boolean }) => {
    await act(async () => {
      await router.navigate?.(path, options);
    });
  };
  return { ...view, trace, logics, go };
}

/** A hidden Activity hides each of its top elements with `display: none`. */
const isHidden = (text: string) =>
  screen.getByText(text).style.getPropertyValue("display") === "none";

describe("KeepAliveOutlet", () => {
  it("keeps the Logic of a hidden route, and gives it back when the route shows again", async () => {
    const { trace, logics, go } = setup();
    await act(async () => {});
    const first = logics.get("1");
    act(() => first?.increment());
    expect(screen.getByText("page 1 value 1")).toBeTruthy();

    await go("/pages/2");

    expect(trace).toEqual(["init:1", "hide:1", "init:2"]);
    expect(first?.isActive).toEqual(false);
    // The hidden route keeps its own params and state.
    expect(isHidden("page 1 value 1")).toEqual(true);
    expect(isHidden("page 2 value 0")).toEqual(false);

    await go("/pages/1");

    expect(logics.get("1")).toBe(first);
    expect(first?.isActive).toEqual(true);
    expect(trace).toEqual(["init:1", "hide:1", "init:2", "hide:2", "show:1"]);
    expect(isHidden("page 1 value 1")).toEqual(false);
  });

  it("holds back a poll while its route is hidden", async () => {
    const { trace, logics, go } = setup();
    await act(async () => {});
    await go("/pages/2");

    const pollP = logics.get("1")?.nextPollRound();
    await act(async () => {});
    expect(trace).not.toContain("poll:1");

    await go("/pages/1");
    await pollP;
    expect(trace.at(-1)).toEqual("poll:1");
  });

  it("drops the least recently shown route after the limit, and cleans up its Logic", async () => {
    const { trace, go } = setup();
    for (const pageId of ["2", "3", "4", "5"]) {
      await go(`/pages/${pageId}`);
    }
    await go("/pages/1");
    expect(trace).not.toContain("cleanup:1");

    await go("/pages/6");
    await act(async () => {});

    expect(trace.filter((entry) => entry.startsWith("cleanup:"))).toEqual([
      "cleanup:2",
    ]);
    expect(screen.queryByText("page 2 value 0")).toEqual(null);
    expect(screen.getByText("page 1 value 0")).toBeTruthy();
  });

  it("cleans up a dropped route whose Logic waits to be active in its initialization", async () => {
    let open: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { trace, go } = setup(undefined, new Map([["1", gate]]));
    await act(async () => {});
    await go("/pages/2");
    await act(async () => {
      open?.();
    });

    for (const pageId of ["3", "4", "5", "6"]) {
      await go(`/pages/${pageId}`);
    }
    await act(async () => {});

    expect(trace).toContain("cleanup:1");
    expect(trace).not.toContain("ready:1");
  });

  it("drops the route that a replace navigation leaves", async () => {
    const { trace, go } = setup();
    await go("/pages/2", { replace: true });
    await act(async () => {});

    expect(trace).toContain("cleanup:1");
    expect(screen.queryByText("page 1 value 0")).toEqual(null);

    await go("/pages/1");
    expect(trace.filter((entry) => entry === "init:1")).toHaveLength(2);
  });

  it("gives each route its own window scroll position", async () => {
    const { app, go } = setup();
    const { windowScroll } = app.services;
    await act(async () => {});
    windowScroll.scroll(300);

    await go("/pages/2");
    expect(windowScroll.position).toEqual(0);
    windowScroll.scroll(40);

    await go("/pages/1");
    expect(windowScroll.position).toEqual(300);
    await go("/pages/2");
    expect(windowScroll.position).toEqual(40);
  });

  it("keeps the page of a key when the query changes, with a key of the path only", async () => {
    const { trace, logics, go } = setup(({ pathname }) => pathname);
    await act(async () => {});
    const first = logics.get("1");
    act(() => first?.increment());

    await go("/pages/1?tab=notes", { replace: true });

    expect(trace).toEqual(["init:1"]);
    expect(screen.getByText("page 1 value 1 tab notes")).toBeTruthy();

    await go("/pages/2");
    expect(isHidden("page 1 value 1 tab notes")).toEqual(true);
    await go("/pages/1?tab=notes");

    expect(logics.get("1")).toBe(first);
    expect(isHidden("page 1 value 1 tab notes")).toEqual(false);
  });
});
