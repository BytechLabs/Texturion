import { useCallback } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { useUploadNoteFiles } from "@/lib/api/attachments";
import { useCreateNote } from "@/lib/api/conversations";
import { filesOfUnsavedNote } from "@/lib/messaging/composer-drafts";
import type { UnansweredText } from "@/lib/messaging/composer-drafts";
import { resolveMentions } from "./mentions";

/** Saves a note that already stands in the conversation, and then its files (D28). False when it didn't save. */
export function useSaveNote(conversationId: string): (text: UnansweredText) => Promise<boolean> {
  const t = useT();
  const { mutateAsync: createNote } = useCreateNote(conversationId);
  const { mutateAsync: uploadFiles } = useUploadNoteFiles();

  return useCallback(async ({ key, body, note }) => {
    if (!note) return false;
    // Read first: they go with the note once it is saved.
    const files = filesOfUnsavedNote(key);
    let saved: Awaited<ReturnType<typeof createNote>>;
    try {
      // `mutateAsync` answers even when the conversation is closed by then, so
      // the files still go up.
      saved = await createNote({
        body,
        idempotencyKey: key,
        mentionUserIds: resolveMentions(body, note.mentions),
        workPhase: note.workPhase,
      });
    } catch {
      return false;
    }
    if (note.fileCount === 0) return true;

    const { failed } = files.length > 0
      ? await uploadFiles({ noteId: saved.id, files: [...files] })
      : { failed: { length: note.fileCount } };
    if (failed.length > 0) {
      // The note is saved, and its menu is where files are added again.
      toast.error(failed.length === note.fileCount
        ? t("thread.noteFilesAllFailed")
        : t("thread.noteFilesSomeFailed", { failed: failed.length, total: note.fileCount }));
    }
    return true;
  }, [createNote, t, uploadFiles]);
}
