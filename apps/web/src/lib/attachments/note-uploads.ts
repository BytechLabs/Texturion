import { ApiError } from "@/lib/api/error";

/**
 * The files of saved notes that aren't on the server yet (D28, D343). They stand in
 * their note until they are, and one that didn't get there can be tried again from
 * there. Kept apart from React, because an upload goes on when its note is closed.
 * A file lasts as long as the page, so leaving it before they are there is asked about.
 */
export interface NoteUpload {
  id: string;
  file: File;
  failed?: true;
  /** Why the server refused it. Trying again wouldn't help. */
  refusal?: string;
}

interface Batch {
  files: readonly NoteUpload[];
  isRunning: boolean;
  uploadOne: (file: File) => Promise<unknown>;
}

const NONE: readonly NoteUpload[] = [];
const batches = new Map<string, Batch>();
const watchers = new Map<() => void, string>();

export function noteUploads(noteId: string): readonly NoteUpload[] {
  return batches.get(noteId)?.files ?? NONE;
}

/** Calls back when a file of this note starts, arrives or fails. */
export function watchNoteUploads(noteId: string, listener: () => void): () => void {
  watchers.set(listener, noteId);
  return () => { watchers.delete(listener); };
}

/** Whether somebody can see what becomes of its files. */
export function isNoteShown(noteId: string): boolean {
  return [...watchers.values()].includes(noteId);
}

const askBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

function update(noteId: string, batch: Batch, change: Partial<Batch>): void {
  Object.assign(batch, change);
  if (batch.files.length === 0 && !batch.isRunning) batches.delete(noteId);
  // Only while it is needed: a page that asks can't be kept ready for "Back".
  const isUnfinished = [...batches.values()].some(({ files }) => files.some(({ refusal }) => !refusal));
  if (isUnfinished) window.addEventListener("beforeunload", askBeforeLeaving);
  else window.removeEventListener("beforeunload", askBeforeLeaving);
  for (const [listener, watched] of watchers) if (watched === noteId) listener();
}

/** One at a time: the server counts a note's files at each request. Answers how many didn't get there. */
async function run(noteId: string, batch: Batch): Promise<number> {
  if (batch.isRunning) return 0;
  update(noteId, batch, { isRunning: true });
  for (;;) {
    const next = batch.files.find(({ failed }) => !failed);
    // Signing out drops them all.
    if (!next || batches.get(noteId) !== batch) break;
    try {
      await batch.uploadOne(next.file);
      update(noteId, batch, { files: batch.files.filter(({ id }) => id !== next.id) });
    } catch (error) {
      const refusal = error instanceof ApiError && !error.retryable ? error.message : undefined;
      update(noteId, batch, {
        files: batch.files.map((file) => (file.id === next.id ? { ...file, failed: true, refusal } : file)),
      });
    }
  }
  update(noteId, batch, { isRunning: false });
  return batch.files.length;
}

/** Uploads what was picked for a note that is saved now. Never rejects. */
export function uploadToNote(
  noteId: string,
  files: readonly File[],
  uploadOne: (file: File) => Promise<unknown>,
): Promise<number> {
  const batch = batches.get(noteId) ?? { files: NONE, isRunning: false, uploadOne };
  batches.set(noteId, batch);
  batch.files = [...batch.files, ...files.map((file) => ({ id: crypto.randomUUID(), file }))];
  return run(noteId, batch);
}

export function tryUploadsAgain(noteId: string): Promise<number> {
  const batch = batches.get(noteId);
  if (!batch) return Promise.resolve(0);
  update(noteId, batch, { files: batch.files.map(({ id, file, refusal }) => (refusal ? { id, file, failed: true, refusal } : { id, file })) });
  return run(noteId, batch);
}

export function dropNoteUpload(noteId: string, id: string): void {
  const batch = batches.get(noteId);
  if (batch) update(noteId, batch, { files: batch.files.filter((file) => file.id !== id) });
}

/** Signing out keeps nobody's files. */
export function dropAllNoteUploads(): void {
  const all = [...batches];
  batches.clear();
  for (const [noteId, batch] of all) update(noteId, batch, { files: [], isRunning: false });
}
