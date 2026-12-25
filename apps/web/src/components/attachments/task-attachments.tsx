"use client";

import { useState } from "react";

import { groupJobPhotos } from "@loonext/shared";
import type { WorkPhase } from "@loonext/shared";

import { useT } from "@/i18n/provider";
import type { TaskAttachmentItem } from "@/lib/api/types";

import { AttachmentItem } from "./attachment-item";
import { DeleteFileDialog } from "./delete-file-dialog";
import { PhotoGroupHeader } from "./photo-group-header";
import { taskAttachmentView } from "./derived-attachments";

/**
 * The task drawer's Attachments section, post-D28: a READ view of the derived
 * union (GET /v1/tasks/:id `attachments` — source-message MMS + files on
 * task-linked notes + legacy task rows). There is deliberately no upload here
 * — files enter through messages and notes only; the discussion composer
 * below is how a file gets "attached to a task". Each item carries its origin
 * tag (Message / Note / Legacy) and signs its own url via the shared per-item
 * hook.
 *
 * Delete stays available ONLY on generic rows (note/legacy-task — the D30
 * free-space path); MMS items are the conversation's carrier record and are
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
 * A CONFIRMATION rather than an undo, and the audit's rule is why: the house
 * pattern is undo for reversible STATE FLIPS (spam, assignment, done, close) and a
 * confirmation for DELETIONS that destroy data. A file is the second kind — the
 * bytes are the thing, and the customer may have sent the only copy they have.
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
  const [pendingDelete, setPendingDelete] = useState<TaskAttachmentItem | null>(
    null,
  );

  if (items.length === 0) {
    return (
      <p className="text-[13px] leading-relaxed text-app-muted">
        {t("misc.taskAttachmentsEmpty")}
      </p>
    );
  }

  return (
    <>
      {/* #294 — grouped into the visits they arrived on, oldest first.
          Before this it was one flat list: a job with four site visits looked
          identical to a job with one, and nothing said which pictures were the
          finished work. The grouping is free — every file already knows the note
          it came in on, and that note has a time, an author and a label. */}
      <div className="space-y-3">
        {groupJobPhotos(items).map(({ note_id: noteId, ...group }) => (
          <section key={noteId ?? "customer"} className="space-y-1.5">
            <PhotoGroupHeader
              phase={group.work_phase}
              at={group.at}
              addedByUserId={group.added_by_user_id}
              fromCustomer={noteId === null}
              names={names}
              onLabel={
                onLabel && noteId !== null && group.items.some((item) => item.kind === "image")
                  ? (phase) => onLabel(noteId, phase, group.work_phase)
                  : undefined
              }
            />
            <ul className="space-y-1.5">
              {group.items.map((item) => {
                const view = taskAttachmentView(item);
                return (
                  <li key={item.id}>
                    <AttachmentItem
                      attachment={item}
                      meta={view.sourceTag}
                      onRemove={
                        view.deletable ? () => setPendingDelete(item) : undefined
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <DeleteFileDialog file={pendingDelete} onClose={() => setPendingDelete(null)} />
    </>
  );
}
