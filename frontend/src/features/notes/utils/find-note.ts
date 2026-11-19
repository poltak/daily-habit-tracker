// Not in the plugin file, because a local Logic must not import a global plugin.
export function findNote<Note extends { id: string }>(
  {
    notes,
    openedNotes,
  }: { notes: Note[] | null; openedNotes: Record<string, Note> },
  noteId: string,
): Note | undefined {
  return notes?.find(({ id }) => id === noteId) ?? openedNotes[noteId];
}
