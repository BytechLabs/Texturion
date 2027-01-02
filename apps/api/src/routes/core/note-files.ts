import type { getDb } from "../../db";
import { previewFlag } from "./attachments";
import { unwrap } from "./http";

// Far longer than any upload takes, so an older row without a hash is a file
// whose hash was never written, not one still on its way.
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;

interface NoteFile {
  id: string;
  file_name: string | null;
  content_type: string;
  size_bytes: number | null;
  uploaded_by_user_id: string | null;
  has_preview?: true;
  /** Set while a reported file is on hold: it is shown, and its link is refused (D349). */
  quarantined_at: string | null;
}

type NoteFileRow = Omit<NoteFile, "content_type" | "has_preview"> & {
  owner_id: string;
  content_type: string | null;
  preview_path: string | null;
};

/**
 * The files on each internal note of a page, in the order they were added. A
 * note's files live in `attachments`; only texts have `message_attachments`.
 *
 * A row is written before its bytes are stored and gets its hash after, so a
 * recent row without one is left out: its link would not open yet.
 */
export async function loadNoteFiles(
  db: ReturnType<typeof getDb>,
  companyId: string,
  messages: readonly { id: string; direction?: unknown }[],
): Promise<Map<string, NoteFile[]>> {
  const files = new Map<string, NoteFile[]>();
  const noteIds = messages
    .filter((message) => message.direction === "note")
    .map((message) => message.id);
  if (noteIds.length === 0) return files;
  const uploadedBefore = new Date(Date.now() - UPLOAD_WINDOW_MS).toISOString();
  const rows = unwrap<NoteFileRow[]>(
    await db
      .from("attachments")
      .select("id,owner_id,file_name,content_type,size_bytes,uploaded_by_user_id,quarantined_at,preview_path")
      .eq("company_id", companyId)
      .eq("owner_type", "note")
      .in("owner_id", noteIds)
      .is("deleted_at", null)
      .or(`content_sha256.not.is.null,created_at.lt.${uploadedBefore}`)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    "note files lookup",
  );
  for (const { owner_id, content_type, preview_path, ...file } of rows) {
    const noteFiles = files.get(owner_id) ?? [];
    // The phone apps read a type on every file and fail the page without one.
    noteFiles.push({ ...file, content_type: content_type ?? "application/octet-stream", ...previewFlag(preview_path) });
    files.set(owner_id, noteFiles);
  }
  return files;
}
