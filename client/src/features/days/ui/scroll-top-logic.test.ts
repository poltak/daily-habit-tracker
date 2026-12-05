import { describe, expect, it } from "vitest";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { ScrollTopLogic } from "./scroll-top-logic.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => new ScrollTopLogic(app.frontend));
}

describe("ScrollTopLogic tests", () => {
  it("should show after scrolling down and hide when scrolling back up", async () => {
    const { frontend, logic } = await setupTest();

    expect(logic.state.visible).toEqual(false);
    frontend.services.device.setScrollY(239);
    expect(logic.state.visible).toEqual(false);

    frontend.services.device.setScrollY(240);
    expect(logic.state.visible).toEqual(true);

    frontend.services.device.setScrollY(100);
    expect(logic.state.visible).toEqual(false);
  });

  it("should scroll smoothly to the top and hide the button", async () => {
    const { frontend, logic } = await setupTest();
    frontend.services.device.setScrollY(600);
    expect(logic.state.visible).toEqual(true);

    logic.scrollToTop();

    expect(frontend.services.device.scrolledToTop).toEqual(1);
    expect(frontend.services.device.lastScrollSmooth).toEqual(true);
    expect(frontend.services.device.scrollY()).toEqual(0);
    expect(logic.state.visible).toEqual(false);
  });

  it("should start visible when the page is already scrolled down", async () => {
    const { frontend, logic } = await setupTest({ skipInitialization: true });
    frontend.services.device.setScrollY(400);

    await logic.initialize();

    expect(logic.state.visible).toEqual(true);
  });
});
