import { describe, expect, it } from "vitest";
import {
  setupLogicTest,
  type FullApplication,
  type LogicTestParams,
} from "../../core/tests/full-application.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, async (app) => {
    // The starting catalog is added by the first read of an empty catalog.
    await app.backend.logic.catalog.read();
    return app.global.plugins.catalog;
  });
}

function countCatalogReads({ backend }: Pick<FullApplication, "backend">) {
  return backend.services.logger.entries.filter(
    ({ message, fields }) =>
      message === "Request handled" &&
      fields?.["method"] === "GET" &&
      fields["path"] === "/api/catalog",
  ).length;
}

/** The state must equal what a new read gives, so no change is missing. */
async function expectStateOfServer(app: FullApplication, state: object) {
  const { groups, activities, goals } = await app.backend.logic.catalog.read();
  expect(state).toMatchObject({ groups, activities, goals });
}

describe("CatalogGlobalPlugin tests", () => {
  it("should load nothing when it starts, and read the catalog when a page asks", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    expect(logic.state.loadCatalogState).toEqual("pristine");
    expect(logic.state.catalogLoaded).toEqual(false);
    expect(logic.state.moods).toEqual([]);
    expect(countCatalogReads(app)).toEqual(0);
    const held = transport.holdNextRequest();

    const loadP = logic.reader.ensureCatalog();
    expect(logic.state.loadCatalogState).toEqual("running");
    await held.reached;
    expect(logic.state.catalogLoaded).toEqual(false);
    held.release();
    await loadP;

    expect(logic.state.loadCatalogState).toEqual("success");
    expect(logic.state.catalogLoaded).toEqual(true);
    expect(logic.state.moods).toMatchObject([
      { id: "mood-rad", name: "Rad", score: 5, color: "#ee8f6d" },
      { id: "mood-good" },
      { id: "mood-meh" },
      { id: "mood-bad" },
      { id: "mood-awful", score: 1 },
    ]);
    expect(logic.state.groups.map(({ id }) => id)).toEqual([
      "group-health",
      "group-work",
      "group-home",
      "group-people",
      "group-leisure",
    ]);
    expect(logic.state.activities[0]).toMatchObject({
      id: "activity-gym",
      groupId: "group-health",
      name: "Gym",
      icon: "fitness_center",
      archived: false,
    });
    expect(logic.state.goals).toMatchObject([
      {
        id: "goal-move",
        activityId: "activity-gym",
        repeatType: "weekly",
        scheduleType: "times_per_week",
        targetPerWeek: 3,
      },
      { id: "goal-read", repeatType: "daily", scheduleType: "daily" },
    ]);
    expect(countCatalogReads(app)).toEqual(1);
  });

  it("should not read again while a page holds the catalog, and read again for a page that holds none", async () => {
    const app = await setupTest();
    const { logic } = app;
    const release = logic.reader.holdCatalog();

    await logic.reader.ensureCatalog();
    await logic.reader.ensureCatalog();

    expect(countCatalogReads(app)).toEqual(1);
    release();
    await logic.reader.ensureCatalog();
    expect(countCatalogReads(app)).toEqual(2);
    await logic.reader.refreshCatalog();
    expect(countCatalogReads(app)).toEqual(3);
  });

  it("should show an archived activity as archived, and the icon of an old placeholder", async () => {
    const { backend, logic } = await setupTest();
    await backend.db
      .updateTable("activities")
      .set({ archivedAt: "2026-01-01T00:00:00.000Z", materialIcon: "✨" })
      .where("id", "=", "activity-cook")
      .execute();

    await logic.reader.ensureCatalog();

    expect(
      logic.state.activities.find(({ id }) => id === "activity-cook"),
    ).toMatchObject({ archived: true, icon: "restaurant" });
  });

  it("should report the failure, and keep the catalog it has", async () => {
    const { logic, transport } = await setupTest();
    await logic.reader.ensureCatalog();
    transport.goOffline();

    await logic.reader.refreshCatalog();

    expect(logic.state.loadCatalogState).toEqual("error");
    expect(logic.state.loadCatalogError).toEqual(
      "No connection. Check your internet connection and try again.",
    );
    expect(logic.state.moods).toHaveLength(5);
    expect(logic.state.catalogLoaded).toEqual(true);
  });

  it("should not mark the catalog loaded when the first read fails, and read again on the next ask", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    transport.goOffline();

    await logic.reader.ensureCatalog();

    expect(logic.state.loadCatalogState).toEqual("error");
    expect(logic.state.catalogLoaded).toEqual(false);
    transport.goOnline();
    await logic.reader.ensureCatalog();
    expect(logic.state.loadCatalogState).toEqual("success");
    expect(logic.state.catalogLoaded).toEqual(true);
  });

  it("should keep the object of each item that a read did not change", async () => {
    const { backend, logic } = await setupTest();
    await logic.reader.ensureCatalog();
    const { groups } = logic.state;

    await logic.reader.refreshCatalog();
    // An equal read gives no new list, so no component renders again.
    expect(logic.state.groups).toBe(groups);

    await backend.db
      .updateTable("activityGroups")
      .set({ name: "Job" })
      .where("id", "=", "group-work")
      .execute();
    await logic.reader.refreshCatalog();

    expect(logic.state.groups).not.toBe(groups);
    expect(logic.state.groups[0]).toBe(groups[0]);
    expect(logic.state.groups[1]).not.toBe(groups[1]);
    expect(logic.state.groups[1]?.name).toEqual("Job");
  });

  it("should merge the changes of each write into the state, and read the catalog no more", async () => {
    const app = await setupTest();
    const { logic } = app;
    await logic.reader.ensureCatalog();

    const group = await logic.reader.createGroup({ name: "Travel" });
    const activity = await logic.reader.createActivity({
      name: "Swimming",
      groupId: group.id,
      icon: "pool",
    });
    const goal = await logic.reader.createGoal({
      name: "Swim",
      startDate: "2026-03-01",
    });

    expect(logic.state.groups.at(-1)).toEqual(group);
    expect(logic.state.activities).toContainEqual(activity);
    expect(logic.state.goals.at(-1)).toEqual(goal);
    await logic.reader.patchItem({
      kind: "group",
      id: "group-work",
      patch: { name: "Job", archived: true },
    });
    await logic.reader.patchItem({
      kind: "activity",
      id: "activity-gym",
      patch: { groupId: "group-home", icon: "pool" },
    });
    const patched = await logic.reader.patchGoal({
      id: "goal-read",
      patch: { name: "Read more", repeatType: "weekly", targetPerWeek: 4 },
    });
    expect(
      logic.state.groups.find(({ id }) => id === "group-work"),
    ).toMatchObject({ name: "Job", archived: true });
    expect(
      logic.state.activities.find(({ id }) => id === "activity-gym"),
    ).toMatchObject({ groupId: "group-home", icon: "pool" });
    expect(logic.state.goals.find(({ id }) => id === "goal-read")).toEqual(
      patched,
    );
    await logic.reader.remove({ kind: "goal", id: "goal-move" });
    expect(logic.state.goals.map(({ id }) => id)).not.toContain("goal-move");
    await expectStateOfServer(app, logic.state);
    expect(countCatalogReads(app)).toEqual(1);
  });

  it("should remove the activities of a deleted group", async () => {
    const app = await setupTest();
    const { logic } = app;
    await logic.reader.ensureCatalog();
    expect(
      logic.state.activities.some(({ groupId }) => groupId === "group-home"),
    ).toEqual(true);

    await logic.reader.remove({ kind: "group", id: "group-home" });

    expect(logic.state.groups.map(({ id }) => id)).not.toContain("group-home");
    expect(
      logic.state.activities.some(({ groupId }) => groupId === "group-home"),
    ).toEqual(false);
    await expectStateOfServer(app, logic.state);
    expect(logic.state.activities).toHaveLength(
      (await app.backend.logic.catalog.read()).activities.length,
    );
    expect(countCatalogReads(app)).toEqual(1);
  });

  it("should keep the order of the server after a reorder", async () => {
    const app = await setupTest();
    const { logic } = app;
    await logic.reader.ensureCatalog();

    await logic.reader.reorder({
      kind: "group",
      updates: [
        { id: "group-health", sortOrder: 1, expectedSortOrder: 0 },
        { id: "group-work", sortOrder: 0, expectedSortOrder: 1 },
      ],
    });

    expect(logic.state.groups.map(({ id }) => id).slice(0, 2)).toEqual([
      "group-work",
      "group-health",
    ]);
    await expectStateOfServer(app, logic.state);
    expect(countCatalogReads(app)).toEqual(1);
  });

  it("should not merge the changes of a write into a catalog that is not loaded", async () => {
    const { logic } = await setupTest();

    await logic.reader.createGroup({ name: "Travel" });

    expect(logic.state.groups).toEqual([]);
    expect(logic.state.catalogLoaded).toEqual(false);
  });

  it("should drop the data when it resets, and ignore a change of a request from before the reset", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    await logic.reader.ensureCatalog();
    const held = transport.holdNextRequest();
    const writeP = logic.reader.createGroup({ name: "Travel" });
    await held.reached;

    logic.reset();

    expect(logic.state.catalogLoaded).toEqual(false);
    expect(logic.state.groups).toEqual([]);
    expect(logic.state.loadCatalogState).toEqual("pristine");
    await logic.reader.ensureCatalog();
    const loaded = logic.state.groups;
    held.release();
    await writeP;

    expect(logic.state.groups).toBe(loaded);
    expect(logic.state.groups.map(({ name }) => name)).not.toContain("Travel");
  });
});
