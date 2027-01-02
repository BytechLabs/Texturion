"use client";

import { useState } from "react";

import { groupJobPhotos } from "@loonext/shared";
import type { WorkPhase } from "@loonext/shared";

import { useT } from "@/i18n/provider";
import type { TaskAttachmentItem } from "@/lib/api/types";
import { useCanDeleteFile } from "@/lib/hooks/use-records-delete";

import { AttachmentItem, ReportFileDialog } from "./attachment-item";
import { DeleteFileDialog } from "./delete-file-dialog";
import { isPictureAttachment, taskAttachmentView } from "./derived-attachments";
import { PhotoTile } from "./photo-tile";

/**
 * The task drawer's Attachments section, post-D28: a READ view of the derived
 * union (GET /v1/tasks/:id `attachments` — source-message MMS + files on
 * task-linked notes + legacy task rows). There is deliberately no upload here
 * — files enter through messages and notes only; the discussion composer
 * below is how a file gets "attached to a task". Photos are small squares with
 * Before or After on them, and a file that isn't a photo keeps its name.
 *
 * Delete is offered ONLY on generic rows (note/legacy-task), to the person who added
 * the file or somebody who may delete records; MMS items are the conversation's carrier record and are
 * view/download only. The empty state teaches the D28 model instead of
 * pointing at a button that no longer exists.
 *
 * #295 — THIS DELETE HAD NO GUARD OF ANY KIND. The audit classified every
 * destructive action as undoable, confirmed, or neither, and this is the one that
 * came back "neither": a single click on a row's remove control deleted a
 * customer's file and reported success. The other three deletes in the product
 * (task, contact, template) all confirm first, so it was an inconsistency as well
 * as a hazard.
 *
 * A deleted file waits in the Trash for 30 days, and only somebody who may delete
 * records can open the Trash. The person who added a file may not be able to bring it
 * back alone, so this still asks first.
 * See `docs/UNDO-AUDIT.md`.
 */
export function TaskAttachments({
  items,
  names,
  onLabel,
}: {
  items: TaskAttachmentItem[];
  /**
   * #294: user id → display name, for saying WHO took a set of photos.
   *
   * Passed in rather than fetched: the drawer already resolved the crew for the
   * assignee picker and the activity timeline, and a third lookup for the same
   * names would be a third thing that can be a step behind them.
   */
  names?: Map<string, string>;
  /** Says whether one visit's photos are before or after. Absent for a member who only reads. */
  onLabel?: (noteId: string, phase: WorkPhase | null, was: WorkPhase | null) => void;
}) {
  const t = useT();
  const canDelete = useCanDeleteFile();
  const [pendingDelete, setPendingDelete] = useState<TaskAttachmentItem | null>(
    null,
  );
  const [reporting, setReporting] = useState<TaskAttachmentItem | null>(null);

  if (items.length === 0) {
    return (
      <p className="text-[13px] leading-relaxed text-app-muted">
        {t("misc.taskAttachmentsEmpty")}
      </p>
    );
  }

  const isPicture = (file: TaskAttachmentItem) => file.kind === "image" || isPictureAttachment(file);
  // Oldest visit first, so the before sits ahead of the after.
  const listed = groupJobPhotos(items).flatMap(({ items: files, ...visit }) => files.map((file) => ({ file, visit })));
  const photos = listed.filter(({ file }) => isPicture(file));
  const files = listed.filter(({ file }) => !isPicture(file));

  return (
    <>
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {photos.map(({ file, visit }) => {
            const { note_id: noteId, work_phase: phase } = visit;
            const taker = visit.added_by_user_id && names?.get(visit.added_by_user_id);
            return (
              <li key={file.id}>
                <PhotoTile
                  photo={file}
                  phase={phase}
                  who={noteId === null ? t("misc.photosFromCustomer") : taker || t("misc.photosFromCrew")}
                  onLabel={onLabel && noteId !== null ? (next) => onLabel(noteId, next, phase) : undefined}
                  onReport={() => setReporting(file)}
                  onDelete={taskAttachmentView(file).deletable && canDelete(file) ? () => setPendingDelete(file) : undefined}
                />
              </li>
            );
          })}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map(({ file }) => (
            <li key={file.id}>
              <AttachmentItem
                attachment={file}
                onRemove={taskAttachmentView(file).deletable && canDelete(file) ? () => setPendingDelete(file) : undefined}
              />
            </li>
          ))}
        </ul>
      )}

      <ReportFileDialog file={reporting} onClose={() => setReporting(null)} />
      <DeleteFileDialog file={pendingDelete} onClose={() => setPendingDelete(null)} />
    </>
  );
}
