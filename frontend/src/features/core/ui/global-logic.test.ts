import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import { describe, expect, it } from "vitest";
import { createReader } from "../logic/global-reader.js";
import { setupLogicTest } from "../tests/full-application.js";
import { TEST_OWNER_CREDENTIALS } from "../tests/test-owner.js";
import { GlobalLogic } from "./global-logic.js";
import { globalPluginFactories } from "./global-plugins.js";

/** Counts its resets, which the plugins of the real list do not do. */
class ProbePlugin extends LogicPlugin<Record<never, never>, object> {
  readonly reader = createReader(this);
  resetCount = 0;

  constructor() {
    super({ deps: {}, initialState: {} });
  }

  reset(): void {
    this.resetCount += 1;
  }
}

const factoriesWithProbe = {
  ...globalPluginFactories,
  probe: () => new ProbePlugin(),
};

function setupTest({ authenticated }: { authenticated: boolean }) {
  return setupLogicTest(
    { authenticated },
    (app) => new GlobalLogic(app.frontend, factoriesWithProbe),
  );
}

function readProbe(logic: GlobalLogic): ProbePlugin {
  return (logic.plugins as unknown as { probe: ProbePlugin }).probe;
}

describe("GlobalLogic tests", () => {
  it("should not reset the plugins when the session loads at start", async () => {
    const { logic } = await setupTest({ authenticated: true });

    expect(logic.plugins.auth.state.isSignedIn).toEqual(true);
    expect(readProbe(logic).resetCount).toEqual(0);
  });

  it("should reset the plugins when the user signs out", async () => {
    const { logic } = await setupTest({ authenticated: true });

    await logic.plugins.auth.signOut();

    expect(logic.plugins.auth.state.userId).toEqual(null);
    expect(readProbe(logic).resetCount).toEqual(1);
  });

  it("should reset the plugins when a user signs in after a sign-out", async () => {
    const { logic } = await setupTest({ authenticated: false });
    const { auth } = logic.plugins;
    expect(readProbe(logic).resetCount).toEqual(0);

    auth.setEmail(TEST_OWNER_CREDENTIALS.email);
    auth.setPassword(TEST_OWNER_CREDENTIALS.password);
    await auth.signIn();

    expect(auth.state.isSignedIn).toEqual(true);
    expect(readProbe(logic).resetCount).toEqual(1);
  });

  it("should not reset the plugins when the session check keeps the user", async () => {
    const { logic } = await setupTest({ authenticated: true });

    await logic.plugins.auth.refresh();

    expect(logic.plugins.auth.state.isSignedIn).toEqual(true);
    expect(readProbe(logic).resetCount).toEqual(0);
  });

  it("should reset the plugins but not auth when the data is reset", async () => {
    const { logic } = await setupTest({ authenticated: true });

    logic.resetData();

    expect(logic.plugins.auth.state.isSignedIn).toEqual(true);
    expect(readProbe(logic).resetCount).toEqual(1);
  });
});
