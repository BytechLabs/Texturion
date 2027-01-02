import type { QueryClient } from "@tanstack/react-query";

import type { ThreadData } from "./cache";
import { keys } from "./keys";
import type { Attachment, AttachmentSummary, ConversationDetail, Message } from "./types";

/**
 * The read surfaces a new note file touches, invalidated as one set so both
 * upload paths (`useUploadAttachment`, `useUploadNoteFiles`) stay in lockstep:
 *   1. the note's own attachment list (the note files dialog);
 *   2. the tasks root — a task-linked note's files feed the D28 derived task
 *      union (drawer list + checklist attachment_count);
 *   3. the conversation attachments gallery root (§5.2) — a note file is one
 *      of its three union arms, so an in-session gallery would otherwise miss
 *      the new row until a delete happened to refresh it. The root
 *      (`[companyId, "conversations", "attachments"]`, no conversation id) is
 *      the prefix `useDeleteAttachment` also invalidates.
 *
 * A PURE helper deliberately kept OUT of attachments.ts: that module's hooks
 * pull the whole app-data + UI graph (client → env, company/provider →
 * ui/button, …), so co-locating this forced its unit test to `await
 * import("./attachments")` and evaluate that entire graph — which intermittently
 * blew the 5s test timeout under parallel load. Living here, it imports only
 * `keys`, so the test imports it statically (fast, deterministic).
 */
export function invalidateAfterNoteUpload(
  queryClient: QueryClient,
  companyId: string,
  noteId: string,
) {
  void queryClient.invalidateQueries({
    queryKey: keys.ownerAttachments(companyId, "note", noteId),
  });
  void queryClient.invalidateQueries({ queryKey: [companyId, "tasks"] });
  void queryClient.invalidateQueries({
    queryKey: [companyId, "conversations", "attachments"],
  });
}

/** Rewrites the files of every cached message. `update` returns the same list when nothing changes. */
function updateMessageFiles(
  queryClient: QueryClient,
  companyId: string,
  update: (files: AttachmentSummary[], messageId: string) => AttachmentSummary[],
) {
  const patch = (messages: Message[]) =>
    messages.map((message) => {
      const files = message.attachments ?? [];
      const attachments = update(files, message.id);
      return attachments === files ? message : { ...message, attachments };
    });
  queryClient.setQueriesData<ThreadData>(
    { queryKey: keys.threads(companyId) },
    (thread) =>
      thread && {
        ...thread,
        pages: thread.pages.map((page) => ({ ...page, data: patch(page.data) })),
      },
  );
  queryClient.setQueriesData<ConversationDetail>(
    { queryKey: keys.conversations.details(companyId) },
    (detail) =>
      detail && {
        ...detail,
        messages: { ...detail.messages, data: patch(detail.messages.data) },
      },
  );
}

/** Puts an uploaded file on its note in the thread, without waiting for a refetch. */
export function showFileOnNote(
  queryClient: QueryClient,
  companyId: string,
  noteId: string,
  { id, file_name, content_type, size_bytes }: Attachment,
) {
  updateMessageFiles(queryClient, companyId, (files, messageId) =>
    messageId !== noteId || files.some((file) => file.id === id)
      ? files
      : [...files, { id, file_name, content_type: content_type ?? "", size_bytes }],
  );
}

/** Takes a deleted file off its note in the thread. */
export function hideFileFromThread(
  queryClient: QueryClient,
  companyId: string,
  attachmentId: string,
) {
  updateMessageFiles(queryClient, companyId, (files) =>
    files.some((file) => file.id === attachmentId)
      ? files.filter((file) => file.id !== attachmentId)
      : files,
  );
}

/** A reported file stays where it was, on hold, until somebody releases it. */
export function holdFileInThread(
  queryClient: QueryClient,
  companyId: string,
  attachmentId: string,
  isHeld: boolean,
) {
  const quarantined_at = isHeld ? new Date().toISOString() : null;
  updateMessageFiles(queryClient, companyId, (files) =>
    files.some((file) => file.id === attachmentId)
      ? files.map((file) => (file.id === attachmentId ? { ...file, quarantined_at } : file))
      : files,
  );
}
