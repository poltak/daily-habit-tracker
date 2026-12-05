import { withCatalogReader } from "../../catalog/ui/catalog-test-helpers.js";
import { describe, expect, it } from "vitest";
import {
  setupLogicTest,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { JournalLogic } from "./journal-logic.js";
import {
  saveOnAnotherDevice,
  seedCatalog,
  todayOf,
} from "./journal-test-helpers.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, async (app) => {
    await seedCatalog(app);
    return new JournalLogic(await withCatalogReader(app));
  });
}

async function tapSomething(logic: JournalLogic) {
  await logic.toggleActivity({ activityId: "activity-gym" });
  await logic.toggleActivity({ activityId: "activity-walk" });
  await logic.toggleMood({ moodId: "mood-good" });
}

describe("JournalLogic auto-saving on mood selection", () => {
  it("should create the entry when a mood is tapped, taking earlier activity taps into the entry", async () => {
    const app = await setupTest();
    const { backend, frontend, logic, transport } = app;
    const today = todayOf(app);
    await logic.toggleActivity({ activityId: "activity-gym" });
    await logic.toggleActivity({ activityId: "activity-walk" });
    expect(logic.state.entry).toEqual(null);
    const held = transport.holdNextRequest();

    const moodP = logic.toggleMood({ moodId: "mood-good" });
    expect(logic.plugins.selection.state.pendingKeys).toEqual(["mood"]);
    expect(frontend.services.device.leaveWarning).toEqual(true);
    await held.reached;
    expect(
      await backend.db.selectFrom("entries").selectAll().execute(),
    ).toEqual([]);
    held.release();
    await moodP;

    expect(logic.plugins.selection.state.pendingKeys).toEqual([]);
    expect(frontend.services.device.leaveWarning).toEqual(false);
    expect(logic.state.entry).toMatchObject({
      logicalDate: today,
      moodId: "mood-good",
      version: 1,
      completedGoalIds: ["goal-move"],
    });
    expect([...(logic.state.entry?.activityIds ?? [])].toSorted()).toEqual([
      "activity-gym",
      "activity-walk",
    ]);
    expect(logic.state.draft).toMatchObject({
      version: 1,
      moodId: "mood-good",
    });
    expect(logic.state.connection).toEqual("online");
    expect(logic.state.notice).toEqual(null);
    const [row] = await backend.db.selectFrom("entries").selectAll().execute();
    expect(row).toMatchObject({
      logicalDate: today,
      moodId: "mood-good",
      version: 1,
      localTime: "23:00",
      deletedAt: null,
    });
    expect(
      (
        await backend.db
          .selectFrom("entryActivities")
          .select("activityId")
          .execute()
      )
        .map((link) => link.activityId)
        .toSorted(),
    ).toEqual(["activity-gym", "activity-walk"]);
    expect(
      await backend.db.selectFrom("dayMoodSelections").selectAll().execute(),
    ).toEqual([]);
    expect(
      await backend.db
        .selectFrom("dayActivitySelections")
        .selectAll()
        .execute(),
    ).toEqual([]);
    expect(
      await backend.db
        .selectFrom("goalCompletions")
        .select("entryId")
        .execute(),
    ).toEqual([{ entryId: row?.id }]);
  });

  it("should update the mood selection when the entry already exists", async () => {
    const app = await setupTest();
    const { backend, logic } = app;
    await tapSomething(logic);

    await logic.toggleMood({ moodId: "mood-bad" });

    expect(logic.state.entry?.moodId).toEqual("mood-bad");
    const row = await backend.db
      .selectFrom("entries")
      .select("version")
      .executeTakeFirst();
    expect(row?.version).toEqual(1);
    expect(
      await backend.db
        .selectFrom("dayMoodSelections")
        .select("moodId")
        .execute(),
    ).toEqual([{ moodId: "mood-bad" }]);
  });

  it("should keep both taps succeeding when two devices pick a mood on an unsaved day at the same time", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, frontend, logic } = app;
    const second = new JournalLogic({
      ...frontend,
      catalog: app.global.plugins.catalog.reader,
    });
    await logic.initialize();
    await second.initialize();

    await Promise.all([
      logic.toggleMood({ moodId: "mood-rad" }),
      second.toggleMood({ moodId: "mood-meh" }),
    ]);

    expect(logic.state.entry).not.toEqual(null);
    expect(second.state.entry).not.toEqual(null);
    expect(
      await backend.db.selectFrom("entries").select("version").execute(),
    ).toEqual([{ version: 1 }]);
    await second.cleanup();
  });

  it("should refuse a day that has not started anywhere, and put the mood back", async () => {
    const app = await setupTest();
    const { backend, frontend, logic } = app;
    frontend.services.clock.advance(3 * 24 * 60 * 60 * 1000);
    frontend.services.timers.fire({ intervalMs: 60_000 });
    await logic.chooseDate({ logicalDate: logic.state.today });

    await logic.toggleMood({ moodId: "mood-good" });

    expect(logic.state.notice?.text).toEqual(
      "That day has not started yet. Choose today or an earlier day. The mood was restored.",
    );
    expect(logic.state.draft.moodId).toEqual("");
    expect(logic.state.entry).toEqual(null);
    expect(
      await backend.db.selectFrom("entries").selectAll().execute(),
    ).toEqual([]);
    expect(
      await backend.db.selectFrom("dayMoodSelections").selectAll().execute(),
    ).toEqual([]);
  });
});

describe("JournalLogic deleting the entry", () => {
  it("should delete the entry after the owner agrees, clear pending taps, and keep its row", async () => {
    const app = await setupTest();
    const { backend, frontend, logic, transport } = app;
    await logic.toggleMood({ moodId: "mood-good" });
    await logic.toggleActivity({ activityId: "activity-gym" });
    await logic.toggleMood({ moodId: "mood-rad" });
    const held = transport.holdNextRequest();

    const deleteP = logic.deleteEntry();
    expect(logic.plugins.entryActions.state.deleteState).toEqual("running");
    expect(frontend.services.dialogs.questions).toHaveLength(1);
    expect(frontend.services.dialogs.questions[0]).toMatch(
      /^Delete the entry for [A-Z][a-z]+, [A-Z][a-z]+ \d{1,2}, \d{4}\?$/,
    );
    await held.reached;
    expect(
      (
        await backend.db
          .selectFrom("entries")
          .select("deletedAt")
          .executeTakeFirst()
      )?.deletedAt,
    ).toEqual(null);
    held.release();
    await deleteP;

    expect(logic.plugins.entryActions.state.deleteState).toEqual("success");
    expect(logic.state.entry).toEqual(null);
    expect(logic.state.draft).toMatchObject({
      moodId: "",
      activityIds: [],
      completedGoalIds: ["goal-move"],
    });
    expect(logic.state.notice).toEqual({
      kind: "success",
      text: "Entry deleted.",
    });
    const row = await backend.db
      .selectFrom("entries")
      .select(["version", "deletedAt"])
      .executeTakeFirstOrThrow();
    expect(row.version).toEqual(2);
    expect(row.deletedAt).not.toEqual(null);
    expect(
      await backend.db.selectFrom("dayMoodSelections").selectAll().execute(),
    ).toEqual([]);
    expect(
      await backend.db
        .selectFrom("dayActivitySelections")
        .selectAll()
        .execute(),
    ).toEqual([]);
  });

  it("should save the day again after the delete, on the same row", async () => {
    const app = await setupTest();
    const { backend, logic } = app;
    await logic.toggleMood({ moodId: "mood-good" });
    await logic.deleteEntry();

    await logic.toggleMood({ moodId: "mood-bad" });

    expect(logic.state.entry).toMatchObject({ moodId: "mood-bad", version: 3 });
    expect(
      await backend.db.selectFrom("entries").select("deletedAt").execute(),
    ).toEqual([{ deletedAt: null }]);
  });

  it("should keep the entry when the owner does not agree", async () => {
    const app = await setupTest();
    const { backend, frontend, logic } = app;
    await logic.toggleMood({ moodId: "mood-good" });
    frontend.services.dialogs.answerWith(false);

    await logic.deleteEntry();

    expect(logic.plugins.entryActions.state.deleteState).toEqual("pristine");
    expect(logic.state.entry).not.toEqual(null);
    expect(
      (
        await backend.db
          .selectFrom("entries")
          .select("deletedAt")
          .executeTakeFirst()
      )?.deletedAt,
    ).toEqual(null);
  });

  it("should not delete while the device is offline", async () => {
    const app = await setupTest();
    const { frontend, logic } = app;
    await logic.toggleMood({ moodId: "mood-good" });
    frontend.services.device.setOnline(false);

    await logic.deleteEntry();

    expect(logic.state.notice).toEqual({
      kind: "error",
      text: "You’re offline. Reconnect before deleting an entry.",
    });
    expect(logic.state.entry).not.toEqual(null);
  });

  it("should do nothing for a day with no entry", async () => {
    const { frontend, logic } = await setupTest();

    await logic.deleteEntry();

    expect(frontend.services.dialogs.questions).toEqual([]);
    expect(logic.plugins.entryActions.state.deleteState).toEqual("pristine");
  });

  it("should keep the entry and say so when another device changed it", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { backend, logic } = app;
    const today = todayOf(app);
    await saveOnAnotherDevice(app, { logicalDate: today, moodId: "mood-good" });
    await logic.initialize();
    await saveOnAnotherDevice(app, {
      logicalDate: today,
      moodId: "mood-bad",
      expectedVersion: 1,
    });

    await logic.deleteEntry();

    expect(logic.plugins.entryActions.state.deleteState).toEqual("error");
    expect(logic.state.notice?.text).toEqual(
      "This entry changed on another device.",
    );
    expect(logic.state.entry).not.toEqual(null);
    expect(
      (
        await backend.db
          .selectFrom("entries")
          .select("deletedAt")
          .executeTakeFirst()
      )?.deletedAt,
    ).toEqual(null);
  });

  it("should wait for a tap before it deletes", async () => {
    const app = await setupTest({ skipInitialization: true });
    const { logic, transport } = app;
    await saveOnAnotherDevice(app, {
      logicalDate: todayOf(app),
      moodId: "mood-good",
    });
    await logic.initialize();
    const held = transport.holdNextRequest();

    const tapP = logic.toggleActivity({ activityId: "activity-walk" });
    await logic.deleteEntry();
    expect(logic.state.notice?.kind).toEqual("info");
    await held.reached;
    held.release();
    await tapP;

    expect(logic.state.entry).not.toEqual(null);
  });
});
