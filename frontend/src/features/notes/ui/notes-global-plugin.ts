import { type TaskState } from "@app/common/features/core/logic/logic";
import { LogicPlugin } from "@app/common/features/core/logic/logic-plugin";
import {
  ApiRequestError,
  encodeApiParam,
  requireApiSuccess,
} from "../../api/client/api-client.js";
import type { App } from "../../core/types.js";
import type { FrontendLogicProps } from "../../core/logic/types.js";
import { CachedLoad } from "../../core/logic/cached-load.js";
import { createReader } from "../../core/logic/global-reader.js";
import { keepUnchanged, removeIds } from "../../core/logic/keep-unchanged.js";

type NotesGlobalProps = FrontendLogicProps<never, never, "notes"> &
  Pick<App, "apiWriteEvents">;

export interface Note {
  id: string;
  title: string;
  body: string;
  /** ISO 8601 timestamps, as the API sends them. */
  createdAt: string;
  updatedAt: string;
}

interface NotesGlobalState {
  /** The user's notes, newest change first. `null` until the first load ends. */
  notes: Note[] | null;
  /**
   * The newest saved version of each note that an edit page opened. The form
   * starts from it, so that a save does not overwrite a change from another
   * device.
   */
  openedNotes: Record<string, Note>;
  loadNotesState: TaskState;
  loadNotesError: string | null;
  loadNoteState: TaskState;
  loadNoteError: string | null;
}

/** The most notes that stay in `openedNotes` when no page holds them. */
export const OPENED_NOTES_LIMIT = 20;

function initialState(): NotesGlobalState {
  return {
    notes: null,
    openedNotes: {},
    loadNotesState: "pristine",
    loadNotesError: null,
    loadNoteState: "pristine",
    loadNoteError: null,
  };
}

/**
 * The user's notes for the life of the app. It loads only what a page asks
 * for. A write to `/api/notes` reloads what it holds.
 */
export class NotesGlobalPlugin extends LogicPlugin<
  NotesGlobalProps,
  NotesGlobalState
> {
  readonly reader = createReader(this, {
    ensureNotes: () => this.notesLoad.ensure(),
    holdNotes: () => this.notesLoad.hold(),
    // The form starts from the newest saved version, so it always loads.
    ensureNote: (noteId: string) => this.noteLoad.refresh(noteId),
    holdNote: (noteId: string) => this.noteLoad.hold(noteId),
    removeNote: (noteId: string) => this.removeNote(noteId),
    createNote: (content: { title: string; body: string }) =>
      this.createNote(content),
  });
  private readonly notesLoad = new CachedLoad<void, Note[]>({
    signal: this.signal,
    run: (work) => this.executeTask("loadNotes", work),
    fetch: async (_key, signal) => {
      const response = await this.deps.api.notes.$get(undefined, {
        init: { signal },
      });
      await requireApiSuccess(response);
      if (response.status !== 200) {
        throw new Error("Unexpected notes response");
      }
      return (await response.json()).notes;
    },
    // A reload that ends during a delete must not show the note again.
    store: (_key, notes) =>
      this.setState({
        notes: keepUnchanged(
          this.state.notes,
          notes.filter(({ id }) => !this.pendingDeletes.has(id)),
        ),
      }),
  });
  private readonly pendingDeletes = new Set<string>();
  private readonly noteLoad = new CachedLoad<string, Note>({
    signal: this.signal,
    run: (work) => this.executeTask("loadNote", work),
    fetch: async (noteId, signal) => {
      const response = await this.deps.api.notes[":noteId"].$get(
        { param: { noteId: encodeApiParam(noteId) } },
        { init: { signal } },
      );
      try {
        await requireApiSuccess(response);
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === "NOT_FOUND") {
          this.forgetNote(noteId);
        }
        throw error;
      }
      if (response.status !== 200) {
        throw new Error("Unexpected notes response");
      }
      return (await response.json()).note;
    },
    store: (noteId, note) =>
      this.setState({
        openedNotes: keepUnchanged(this.state.openedNotes, {
          ...this.state.openedNotes,
          [noteId]: note,
        }),
      }),
    limit: OPENED_NOTES_LIMIT,
    evict: (noteId) => this.removeOpenedNote(noteId),
  });

  constructor(deps: NotesGlobalProps) {
    super({ deps, initialState: initialState() });
  }

  protected override async onInitialize(): Promise<void> {
    this.listen(this.deps.apiWriteEvents, ({ path }) => {
      if (path === "/api/notes" || path.startsWith("/api/notes/")) {
        this.notesLoad.invalidate();
        this.noteLoad.invalidate();
      }
    });
  }

  /** A write that a reset overtook must not put one user's note in the next user's list. */
  private resets = 0;

  /** Back to the state of a new app, for the next user. */
  reset(): void {
    this.resets += 1;
    this.notesLoad.reset();
    this.noteLoad.reset();
    // A delete that a reset overtook does not restore its note on failure,
    // so the next list must show the note until the server removes it.
    this.pendingDeletes.clear();
    this.setState(initialState());
  }

  /**
   * Optimistic. The caller runs it in its own task, so the task state and the
   * error show at the place of the change.
   */
  private async removeNote(noteId: string): Promise<void> {
    const previous = this.state.notes;
    const index = previous?.findIndex((note) => note.id === noteId) ?? -1;
    const removed = index >= 0 ? previous?.[index] : undefined;
    if (previous && removed) {
      this.setState({ notes: previous.filter((note) => note.id !== noteId) });
    }
    this.forgetNote(noteId);
    const resets = this.resets;
    this.pendingDeletes.add(noteId);
    try {
      const response = await this.deps.api.notes[":noteId"].$delete(
        { param: { noteId: encodeApiParam(noteId) } },
        { init: { signal: this.signal } },
      );
      await requireApiSuccess(response);
    } catch (error) {
      const gone =
        error instanceof ApiRequestError && error.code === "NOT_FOUND";
      if (gone || resets !== this.resets) {
        throw error;
      }
      const current = this.state.notes;
      if (current && removed && !current.some((note) => note.id === noteId)) {
        const notes = [...current];
        notes.splice(Math.min(index, notes.length), 0, removed);
        this.setState({ notes });
      }
      throw error;
    } finally {
      this.pendingDeletes.delete(noteId);
    }
  }

  /**
   * The backend gives the ID, so the note shows after the response. The caller
   * runs it in its own task, so the task state and the error show at the
   * place of the change.
   */
  private async createNote(content: {
    title: string;
    body: string;
  }): Promise<void> {
    const resets = this.resets;
    const response = await this.deps.api.notes.$post(
      { json: content },
      { init: { signal: this.signal } },
    );
    await requireApiSuccess(response);
    if (response.status !== 201) {
      throw new Error("Unexpected notes response");
    }
    const { note } = await response.json();
    if (resets !== this.resets) {
      return;
    }
    const { notes } = this.state;
    if (notes && !notes.some(({ id }) => id === note.id)) {
      this.setState({ notes: [note, ...notes] });
    }
  }

  private forgetNote(noteId: string): void {
    this.noteLoad.forget(noteId);
    this.removeOpenedNote(noteId);
  }

  private removeOpenedNote(noteId: string): void {
    this.setState({
      openedNotes: removeIds(this.state.openedNotes, [noteId]),
    });
  }
}
