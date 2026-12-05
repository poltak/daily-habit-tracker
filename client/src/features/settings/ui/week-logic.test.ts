import { describe, expect, it } from "vitest";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { withSettingsReader } from "./settings-test-helpers.js";
import { WeekLogic } from "./week-logic.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(
    params,
    async (app) => new WeekLogic(await withSettingsReader(app)),
  );
}

describe("WeekLogic tests", () => {
  it("should end the week on Sunday when nothing is saved", async () => {
    const { global } = await setupTest();

    expect(global.plugins.settings.state.loadSettingsState).toEqual("success");
    expect(global.plugins.settings.state.weekEndsOn).toEqual(0);
  });

  it("should read the day that the old app saved", async () => {
    const { backend, logic, global } = await setupTest({
      skipInitialization: true,
    });
    await backend.db
      .insertInto("appSettings")
      .values({
        key: "week_ends_on",
        value: "4",
        updatedAt: "2025-01-01T00:00:00.000Z",
      })
      .execute();

    await logic.initialize();

    expect(global.plugins.settings.state.weekEndsOn).toEqual(4);
  });

  it("should read a saved value that is not a weekday as the default", async () => {
    const { backend, logic, global } = await setupTest({
      skipInitialization: true,
    });
    await backend.db
      .insertInto("appSettings")
      .values({
        key: "week_ends_on",
        value: "9",
        updatedAt: "2025-01-01T00:00:00.000Z",
      })
      .execute();

    await logic.initialize();

    expect(global.plugins.settings.state.weekEndsOn).toEqual(0);
  });

  it("should show the error when the setting cannot be read without a session", async () => {
    const { global } = await setupTest({ authenticated: false });

    expect(global.plugins.settings.state.loadSettingsState).toEqual("error");
    expect(global.plugins.settings.state.loadSettingsError).toEqual(
      "Sign in to continue.",
    );
  });

  it("should save the day, and replace the saved day on a second change", async () => {
    const { backend, logic, global } = await setupTest();
    const week = logic;
    const settings = global.plugins.settings;

    const saveP = week.changeWeekEnd({ weekEndsOn: 6 });
    expect(week.state.saveState).toEqual("running");
    await saveP;
    expect(week.state.saveState).toEqual("success");
    expect(settings.state.weekEndsOn).toEqual(6);
    await week.changeWeekEnd({ weekEndsOn: 2 });

    expect(settings.state.weekEndsOn).toEqual(2);
    expect(
      await backend.db.selectFrom("appSettings").selectAll().execute(),
    ).toMatchObject([{ key: "week_ends_on", value: "2" }]);
  });

  it("should refuse a day that is not a weekday, and keep the saved day", async () => {
    const { logic, global } = await setupTest();
    const week = logic;
    const settings = global.plugins.settings;
    await week.changeWeekEnd({ weekEndsOn: 3 });

    await week.changeWeekEnd({ weekEndsOn: 7 });

    expect(week.state.saveState).toEqual("error");
    expect(week.state.saveError).toEqual(
      "Choose a weekday for the end of the week.",
    );
    expect(settings.state.weekEndsOn).toEqual(3);
  });

  it("should show the error when the day cannot be saved without a session", async () => {
    const { logic, global } = await setupTest({ authenticated: false });
    const week = logic;
    const settings = global.plugins.settings;

    await week.changeWeekEnd({ weekEndsOn: 3 });

    expect(week.state.saveState).toEqual("error");
    expect(week.state.saveError).toEqual("Sign in to continue.");
    expect(settings.state.weekEndsOn).toEqual(null);
  });
});
