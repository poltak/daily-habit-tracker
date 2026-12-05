import { describe, expect, it } from "vitest";
import {
  setupLogicTest,
  type FullApplication,
  type LogicTestParams,
} from "../../core/tests/full-application.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => app.global.plugins.settings);
}

function countSettingsReads({ backend }: Pick<FullApplication, "backend">) {
  return backend.services.logger.entries.filter(
    ({ message, fields }) =>
      message === "Request handled" &&
      fields?.["method"] === "GET" &&
      fields["path"] === "/api/settings",
  ).length;
}

describe("SettingsGlobalPlugin tests", () => {
  it("should load nothing when it starts, and read the settings when a page asks", async () => {
    const app = await setupTest();
    const { logic } = app;
    expect(logic.state.weekEndsOn).toEqual(null);
    expect(logic.state.loadSettingsState).toEqual("pristine");
    expect(countSettingsReads(app)).toEqual(0);

    await logic.reader.ensureSettings();

    expect(logic.state.loadSettingsState).toEqual("success");
    expect(logic.state.weekEndsOn).toEqual(0);
    expect(countSettingsReads(app)).toEqual(1);
  });

  it("should not read again while a page holds the settings, and read again for a page that holds none", async () => {
    const app = await setupTest();
    const { logic } = app;
    const release = logic.reader.holdSettings();

    await logic.reader.ensureSettings();
    await logic.reader.ensureSettings();

    expect(countSettingsReads(app)).toEqual(1);
    release();
    await logic.reader.ensureSettings();
    expect(countSettingsReads(app)).toEqual(2);
    await logic.reader.refreshSettings();
    expect(countSettingsReads(app)).toEqual(3);
  });

  it("should merge the envelope of a save into the state, and read the settings no more", async () => {
    const app = await setupTest();
    const { logic } = app;
    await logic.reader.ensureSettings();

    await logic.reader.saveWeekEnd({ weekEndsOn: 5 });

    expect(logic.state.weekEndsOn).toEqual(5);
    expect(countSettingsReads(app)).toEqual(1);
    expect(await app.backend.logic.settings.read()).toEqual({ weekEndsOn: 5 });
  });

  it("should keep the value when a save fails", async () => {
    const { logic } = await setupTest();
    await logic.reader.ensureSettings();
    await logic.reader.saveWeekEnd({ weekEndsOn: 5 });

    await expect(logic.reader.saveWeekEnd({ weekEndsOn: 9 })).rejects.toThrow();

    expect(logic.state.weekEndsOn).toEqual(5);
  });

  it("should report a failed read, and keep the value it has", async () => {
    const { logic, transport } = await setupTest();
    await logic.reader.ensureSettings();
    transport.goOffline();

    await logic.reader.refreshSettings();

    expect(logic.state.loadSettingsState).toEqual("error");
    expect(logic.state.loadSettingsError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(logic.state.weekEndsOn).toEqual(0);
  });

  it("should drop the value when it resets, and ignore a change of a request from before the reset", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    await logic.reader.ensureSettings();
    const held = transport.holdNextRequest();
    const saveP = logic.reader.saveWeekEnd({ weekEndsOn: 5 });
    await held.reached;

    logic.reset();

    expect(logic.state.weekEndsOn).toEqual(null);
    expect(logic.state.loadSettingsState).toEqual("pristine");
    held.release();
    await saveP;

    expect(logic.state.weekEndsOn).toEqual(null);
  });
});
