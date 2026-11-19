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
    ensureNote: (noteId: string) => this.noteLoad.ensure(noteId),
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
    store: (_key, notes) => this.setState({ notes }),
  });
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
        openedNotes: { ...this.state.openedNotes, [noteId]: note },
      }),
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

  /** Back to the state of a new app, for the next user. */
  reset(): void {
    this.notesLoad.reset();
    this.noteLoad.reset();
    this.setState(initialState());
  }

  private forgetNote(noteId: string): void {
    this.noteLoad.forget(noteId);
    const { [noteId]: _deleted, ...openedNotes } = this.state.openedNotes;
    this.setState({ openedNotes });
  }
}
