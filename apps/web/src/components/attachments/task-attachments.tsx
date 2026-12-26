"use client";

import { useState } from "react";

import { groupJobPhotos } from "@loonext/shared";

import { useT } from "@/i18n/provider";
import type { TaskAttachmentItem } from "@/lib/api/types";
import { useCanDeleteFile } from "@/lib/hooks/use-records-delete";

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
}) {
  const t = useT();
  const canDelete = useCanDeleteFile();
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
        {groupJobPhotos(items).map((group) => (
          <section key={group.note_id ?? "customer"} className="space-y-1.5">
            <PhotoGroupHeader
              phase={group.work_phase}
              at={group.at}
              addedByUserId={group.added_by_user_id}
              fromCustomer={group.note_id === null}
              names={names}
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
                        view.deletable && canDelete(item)
                          ? () => setPendingDelete(item)
                          : undefined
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
