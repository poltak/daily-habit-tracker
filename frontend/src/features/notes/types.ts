import type { NotesGlobalPlugin } from "./ui/notes-global-plugin.js";

/** What a Logic of another screen gets in `deps` to read and load notes. */
export type NotesReader = NotesGlobalPlugin["reader"];
