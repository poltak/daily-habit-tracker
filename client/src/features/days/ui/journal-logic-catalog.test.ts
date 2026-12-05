import { withCatalogReader } from "../../catalog/ui/catalog-test-helpers.js";
import { describe, expect, it } from "vitest";
import { setupLogicTest } from "../../core/tests/full-application.js";
import { JournalLogic } from "./journal-logic.js";
import {
  saveOnAnotherDevice,
  seedCatalog,
  todayOf,
} from "./journal-test-helpers.js";

function setupTest() {
  return setupLogicTest({ skipInitialization: true }, async (app) => {
    await seedCatalog(app);
    return new JournalLogic(await withCatalogReader(app));
  });
}

describe("JournalLogic when a page changes the catalog", () => {
  it("should read the open day again, so that a deleted activity leaves the day and the catalog", async () => {
    const app = await setupTest();
    const { frontend, global, logic } = app;
    await saveOnAnotherDevice(app, {
      logicalDate: todayOf(app),
      moodId: "mood-good",
      activityIds: ["activity-gym", "activity-walk"],
    });
    await logic.initialize();
    expect(logic.state.draft.activityIds.toSorted()).toEqual([
      "activity-gym",
      "activity-walk",
    ]);
    await frontend.api.catalog.activity[":id"].$delete({
      param: { id: "activity-gym" },
    });
    // The change envelope of the write already merged into the catalog.
    expect(
      global.plugins.catalog.state.activities.map((activity) => activity.id),
    ).not.toContain("activity-gym");

    await frontend.catalogEvents.emit({ type: "catalogChanged" });

    expect(logic.state.draft.activityIds).toEqual(["activity-walk"]);
    expect(logic.state.entry?.activityIds).toEqual(["activity-walk"]);
    expect(logic.state.notice).toEqual(null);
  });

  it("should keep the loaded catalog when a read of it fails, and read it again at the retry", async () => {
    const { global, logic, transport } = await setupTest();
    await logic.initialize();
    const catalog = global.plugins.catalog;
    expect(catalog.state.catalogLoaded).toEqual(true);

    transport.goOffline();
    await catalog.reader.refreshCatalog();

    expect(catalog.state.catalogLoaded).toEqual(true);
    expect(catalog.state.moods).toHaveLength(5);
    expect(catalog.state.loadCatalogState).toEqual("error");
    expect(catalog.state.loadCatalogError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    transport.goOnline();
    await logic.loadJournal();
    expect(catalog.state.loadCatalogState).toEqual("success");
    expect(catalog.state.loadCatalogError).toEqual(null);
  });

  it("should show the notice that a page leaves for the log, and no other", async () => {
    const { frontend, logic } = await setupTest();
    await logic.initialize();

    await frontend.catalogEvents.emit({
      type: "catalogChanged",
      notice: { target: "settings", text: "Archived." },
    });
    expect(logic.state.notice).toEqual(null);
    await frontend.catalogEvents.emit({
      type: "catalogChanged",
      notice: { target: "log", text: "Activity added." },
    });

    expect(logic.state.notice).toEqual({
      kind: "success",
      text: "Activity added.",
    });
  });
});
