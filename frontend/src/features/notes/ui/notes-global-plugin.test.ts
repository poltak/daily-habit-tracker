import { describe, expect, it } from "vitest";
import {
  createFullApplication,
  setupLogicTest,
  type FullApplication,
  type LogicTestParams,
} from "../../core/tests/full-application.js";
import { OPENED_NOTES_LIMIT } from "./notes-global-plugin.js";

function setupTest(params: LogicTestParams = {}) {
  return setupLogicTest(params, (app) => app.global.plugins.notes);
}

async function seedNote(
  { frontend }: Pick<FullApplication, "frontend">,
  content: { title: string; body: string },
) {
  const response = await frontend.api.notes.$post({ json: content });
  if (response.status !== 201) {
    throw new Error("Seeding a note failed");
  }
  const note = (await response.json()).changes.notes?.upsert?.[0];
  if (!note) {
    throw new Error("The created note is not in the changes");
  }
  return note;
}

function countRequests(
  { backend }: Pick<FullApplication, "backend">,
  method: string,
  path: string,
) {
  return backend.services.logger.entries.filter(
    ({ message, fields }) =>
      message === "Request handled" &&
      fields?.["method"] === method &&
      fields["path"] === path,
  ).length;
}

const FIRST = { title: "First", body: "The first note" };
const SECOND = { title: "Second", body: "The second note" };

describe("NotesGlobalPlugin tests", () => {
  it("should load nothing when it starts, and load the list when a page asks", async () => {
    const app = await setupTest();
    const { logic } = app;
    const first = await seedNote(app, FIRST);

    expect(logic.state.notes).toEqual(null);
    expect(logic.state.loadNotesState).toEqual("pristine");
    expect(countRequests(app, "GET", "/api/notes")).toEqual(0);

    const loadP = logic.reader.ensureNotes();
    expect(logic.state.loadNotesState).toEqual("running");
    expect(logic.state.notes).toEqual(null);
    await loadP;

    expect(logic.state.loadNotesState).toEqual("success");
    expect(logic.state.loadNotesError).toEqual(null);
    expect(logic.state.notes).toEqual([first]);
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);
  });

  it("should keep the list in state while a second ensure reloads it", async () => {
    const app = await setupTest();
    const { backend, logic, owner, transport } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();

    const held = transport.holdNextRequest();
    const reloadP = logic.reader.ensureNotes();
    await held.reached;
    // A note that another device made, which the list does not have yet.
    const second = await backend.db
      .insertInto("note")
      .values({ userId: owner.id, ...SECOND })
      .returning("id")
      .executeTakeFirstOrThrow();
    expect(logic.state.loadNotesState).toEqual("running");
    expect(logic.state.notes).toEqual([first]);
    expect(logic.reader.ensureNotes()).toBe(reloadP);
    held.release();
    await reloadP;

    expect(logic.state.loadNotesState).toEqual("success");
    expect(logic.state.notes?.map(({ id }) => id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  it("should keep the object of each note that a reload did not change", async () => {
    const app = await setupTest();
    const { backend, logic } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);
    await logic.reader.ensureNotes();
    const loaded = logic.state.notes;
    const [loadedSecond, loadedFirst] = loaded ?? [];

    await logic.reader.ensureNotes();
    // An equal reload gives no new list, so no component renders again.
    expect(logic.state.notes).toBe(loaded);

    await backend.db
      .updateTable("note")
      .set({ body: "Changed on another device" })
      .where("id", "=", first.id)
      .execute();
    await logic.reader.ensureNotes();

    expect(logic.state.notes).not.toBe(loaded);
    expect(logic.state.notes?.find(({ id }) => id === second.id)).toBe(
      loadedSecond,
    );
    const reloadedFirst = logic.state.notes?.find(({ id }) => id === first.id);
    expect(reloadedFirst).not.toBe(loadedFirst);
    expect(reloadedFirst?.body).toEqual("Changed on another device");
  });

  it("should merge the changes of each write, and load nothing after it", async () => {
    const app = await setupTest();
    const { logic } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();
    await logic.reader.ensureNote(first.id);
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);

    const second = await seedNote(app, SECOND);
    expect(logic.state.loadNotesState).toEqual("success");
    expect(logic.state.notes).toEqual([second, first]);

    const putResponse = await app.frontend.api.notes[":noteId"].$put({
      param: { noteId: first.id },
      json: { title: "Changed", body: FIRST.body },
    });
    expect(putResponse.status).toEqual(200);
    expect(logic.state.openedNotes[first.id]?.title).toEqual("Changed");
    expect(logic.state.notes?.map(({ id, title }) => [id, title])).toEqual([
      [first.id, "Changed"],
      [second.id, SECOND.title],
    ]);

    const deleteResponse = await app.frontend.api.notes[":noteId"].$delete({
      param: { noteId: first.id },
    });
    expect(deleteResponse.status).toEqual(200);
    expect(logic.state.notes).toEqual([second]);
    expect(logic.state.openedNotes).toEqual({});

    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);
    expect(countRequests(app, "GET", `/api/notes/${first.id}`)).toEqual(1);
  });

  it("should show a saved note before the response, and put the old version back when the save fails", async () => {
    const app = await setupTest();
    const { backend, logic, transport } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();
    await logic.reader.ensureNote(first.id);
    const changed = { title: "Changed", body: "The new body" };

    const held = transport.holdNextRequest();
    const saveP = logic.reader.saveNote(first.id, changed);
    await held.reached;
    expect(logic.state.openedNotes[first.id]).toMatchObject(changed);
    expect(logic.state.notes?.[0]).toMatchObject(changed);
    held.release();
    await saveP;
    expect(logic.state.openedNotes[first.id]).toMatchObject(changed);
    const saved = logic.state.openedNotes[first.id];

    transport.failNextRequestAtGateway(503);
    await expect(
      logic.reader.saveNote(first.id, { title: "Lost", body: "" }),
    ).rejects.toThrow();

    expect(logic.state.openedNotes[first.id]).toBe(saved);
    expect(logic.state.notes?.[0]).toMatchObject(changed);
    expect(
      await backend.db
        .selectFrom("note")
        .select(["title", "body"])
        .where("id", "=", first.id)
        .executeTakeFirst(),
    ).toEqual(changed);
  });

  it("should not let a load that a write overtook replace the list", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);

    const held = transport.holdNextResponse();
    const loadP = logic.reader.ensureNotes();
    // The backend has read the list without the second note.
    await held.reached;
    const second = await seedNote(app, SECOND);
    await loadP;

    expect(logic.state.loadNotesState).toEqual("success");
    expect(logic.state.notes).toEqual([second, first]);
  });

  it("should not touch the list for a request that is not a write to notes", async () => {
    const app = await setupTest();
    const { logic } = app;
    await seedNote(app, FIRST);
    await logic.reader.ensureNotes();

    const response = await app.frontend.api.me.$get();
    expect(response.status).toEqual(200);

    expect(logic.state.loadNotesState).toEqual("success");
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);
  });

  it("should load the newest version of a note each time a page opens it", async () => {
    const app = await setupTest();
    const { backend, logic } = app;
    const first = await seedNote(app, FIRST);
    const noteUrl = `/api/notes/${first.id}`;
    await logic.reader.ensureNotes();

    await logic.reader.ensureNote(first.id);
    expect(logic.state.openedNotes).toEqual({ [first.id]: first });
    expect(countRequests(app, "GET", noteUrl)).toEqual(1);

    // Another device changes the note, so the cached version is old.
    await backend.db
      .updateTable("note")
      .set({ title: "Changed elsewhere" })
      .where("id", "=", first.id)
      .execute();
    await logic.reader.ensureNote(first.id);

    expect(countRequests(app, "GET", noteUrl)).toEqual(2);
    expect(logic.state.openedNotes[first.id]?.title).toEqual(
      "Changed elsewhere",
    );
  });

  it("should not load a held list again, and load it again after the last release", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);

    const releaseFirst = logic.reader.holdNotes();
    const releaseSecond = logic.reader.holdNotes();
    await logic.reader.ensureNotes();
    await logic.reader.ensureNotes();
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);

    releaseFirst();
    await logic.reader.ensureNotes();
    expect(countRequests(app, "GET", "/api/notes")).toEqual(1);

    releaseSecond();
    const held = transport.holdNextRequest();
    const reloadP = logic.reader.ensureNotes();
    await held.reached;
    // A stale list stays in state while it loads again.
    expect(logic.state.loadNotesState).toEqual("running");
    expect(logic.state.notes).toEqual([first]);
    held.release();
    await reloadP;

    expect(countRequests(app, "GET", "/api/notes")).toEqual(2);
  });

  it("should keep at most the limit of opened notes, and never drop a held one", async () => {
    const app = await setupTest();
    const { logic } = app;
    const notes = [];
    for (let index = 0; index <= OPENED_NOTES_LIMIT + 1; index += 1) {
      notes.push(await seedNote(app, { title: `Note ${index}`, body: "" }));
    }
    const [held, firstFree, secondFree] = notes;
    const release = logic.reader.holdNote(held!.id);
    for (const note of notes.slice(0, OPENED_NOTES_LIMIT)) {
      await logic.reader.ensureNote(note.id);
    }
    expect(Object.keys(logic.state.openedNotes)).toHaveLength(
      OPENED_NOTES_LIMIT,
    );

    await logic.reader.ensureNote(notes[OPENED_NOTES_LIMIT]!.id);

    expect(Object.keys(logic.state.openedNotes)).toHaveLength(
      OPENED_NOTES_LIMIT,
    );
    expect(logic.state.openedNotes[held!.id]).toEqual(held);
    expect(logic.state.openedNotes[firstFree!.id]).toBeUndefined();

    release();
    await logic.reader.ensureNote(notes[OPENED_NOTES_LIMIT + 1]!.id);

    // The released note is now the least recently used one.
    expect(logic.state.openedNotes[held!.id]).toBeUndefined();
    expect(logic.state.openedNotes[secondFree!.id]).toEqual(secondFree);
  });

  it("should forget a note that the server no longer has", async () => {
    const app = await setupTest();
    const { backend, logic } = app;
    const first = await seedNote(app, FIRST);
    const noteUrl = `/api/notes/${first.id}`;
    await logic.reader.ensureNote(first.id);

    await backend.db.deleteFrom("note").where("id", "=", first.id).execute();
    await logic.reader.ensureNote(first.id);

    expect(logic.state.loadNoteState).toEqual("error");
    expect(logic.state.openedNotes).toEqual({});
    // A later write does not reload the deleted note.
    await seedNote(app, SECOND);
    expect(countRequests(app, "GET", noteUrl)).toEqual(2);
  });

  it("should set the error state when the note does not exist", async () => {
    const { logic } = await setupTest();

    const loadP = logic.reader.ensureNote(
      "00000000-0000-4000-8000-000000000000",
    );
    expect(logic.state.loadNoteState).toEqual("running");
    await loadP;

    expect(logic.state.loadNoteState).toEqual("error");
    expect(logic.state.loadNoteError).toEqual("This note does not exist");
    expect(logic.state.openedNotes).toEqual({});
  });

  it("should go back to its first state on reset", async () => {
    const app = await setupTest();
    const { logic } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();
    await logic.reader.ensureNote(first.id);

    logic.reset();

    expect(logic.state).toMatchObject({
      notes: null,
      openedNotes: {},
      loadNotesState: "pristine",
      loadNotesError: null,
      loadNoteState: "pristine",
      loadNoteError: null,
    });
  });

  it("should cancel a running load on reset, and load again for the next ensure", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);

    const held = transport.holdNextRequest();
    const oldP = logic.reader.ensureNotes();
    await held.reached;
    logic.reset();
    const newP = logic.reader.ensureNotes();
    await oldP;

    expect(logic.state.notes).toEqual(null);
    await newP;
    expect(logic.state.loadNotesState).toEqual("success");
    expect(logic.state.notes).toEqual([first]);
  });

  it("should reset when the signed-in user changes", async () => {
    const { global, frontend } = await createFullApplication();
    await global.initialize();
    const { auth, notes } = global.plugins;
    await frontend.api.notes.$post({ json: FIRST });
    await notes.reader.ensureNotes();
    expect(auth.state.isSignedIn).toEqual(true);
    expect(notes.state.notes).toHaveLength(1);

    await auth.signOut();

    expect(auth.state.isSignedIn).toEqual(false);
    expect(notes.state.notes).toEqual(null);
    expect(notes.state.loadNotesState).toEqual("pristine");
  });

  it("should remove a note from the list before the request ends, and put it back when the request fails", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);
    await logic.reader.ensureNotes();
    await logic.reader.ensureNote(first.id);
    expect(logic.state.notes).toEqual([second, first]);

    transport.goOffline();
    const failedP = logic.reader.removeNote(first.id);
    expect(logic.state.notes).toEqual([second]);
    await expect(failedP).rejects.toThrow();
    expect(logic.state.notes).toEqual([second, first]);
    transport.goOnline();

    const held = transport.holdNextRequest();
    const removeP = logic.reader.removeNote(first.id);
    await held.reached;
    expect(logic.state.notes).toEqual([second]);
    expect(logic.state.openedNotes).toEqual({});
    held.release();
    await removeP;
    expect(logic.state.notes).toEqual([second]);
  });

  it("should put a created note at the top of the list when the response arrives, and throw a failure unchanged", async () => {
    const app = await setupTest();
    const { logic } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();

    await logic.reader.createNote(SECOND);
    expect(logic.state.notes).toMatchObject([SECOND, first]);

    await expect(
      logic.reader.createNote({ title: "  ", body: "Empty title" }),
    ).rejects.toMatchObject({
      issues: [
        expect.objectContaining({ path: "title", message: "Enter a title" }),
      ],
    });
    expect(logic.state.notes).toMatchObject([SECOND, first]);
  });

  it("should keep a note out of a list that reloads while its delete runs", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);
    const second = await seedNote(app, SECOND);
    await logic.reader.ensureNotes();

    const held = transport.holdNextRequest();
    const removeP = logic.reader.removeNote(first.id);
    await held.reached;
    // The backend still has the note, because the delete has not reached it.
    await logic.reader.ensureNotes();
    expect(logic.state.notes).toEqual([second]);

    held.release();
    await removeP;
    expect(logic.state.notes).toEqual([second]);
  });

  it("should show a note again after a reset during its delete", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();

    const held = transport.holdNextRequest();
    const removeP = logic.reader.removeNote(first.id);
    await held.reached;
    logic.reset();
    await logic.reader.ensureNotes();

    expect(logic.state.notes).toEqual([first]);
    held.release();
    await removeP;
  });

  it("should not change the list for a write that a reset overtook", async () => {
    const app = await setupTest();
    const { logic, transport } = app;
    const first = await seedNote(app, FIRST);
    await logic.reader.ensureNotes();

    const held = transport.holdNextResponse();
    const createP = logic.reader.createNote(SECOND);
    await held.reached;
    // The next user signs in, and their list, which does not have the new
    // note, loads before the response arrives.
    logic.reset();
    await app.backend.db
      .deleteFrom("note")
      .where("title", "=", SECOND.title)
      .execute();
    await logic.reader.ensureNotes();
    held.release();
    await createP;

    expect(logic.state.notes).toEqual([first]);
  });
});
