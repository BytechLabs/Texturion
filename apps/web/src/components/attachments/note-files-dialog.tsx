"use client";

import { Loader2, Paperclip } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useOwnerAttachments, useUploadAttachment } from "@/lib/api/attachments";
import type { Attachment } from "@/lib/api/types";
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS_PER_OWNER,
  partitionAttachmentFiles,
} from "@/lib/attachments/validate";
import { useCanDeleteFile } from "@/lib/hooks/use-records-delete";

import { AttachmentItem } from "./attachment-item";
import { DeleteFileDialog } from "./delete-file-dialog";
import { DropOverlay, useFileDrop } from "./use-file-drop";

/** Adds files to a saved internal note, or deletes them. The note itself shows them in the thread. */
export function NoteFilesDialog({ noteId, onClose }: { noteId: string; onClose: () => void }) {
  const t = useT();
  const list = useOwnerAttachments("note", noteId);
  const upload = useUploadAttachment(noteId);
  const canDelete = useCanDeleteFile();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Attachment | null>(null);

  const files = list.data?.data ?? [];

  const uploadAll = async (incoming: File[]) => {
    if (upload.isPending) {
      setError(t("misc.uploadStillRunning"));
      return;
    }
    setError(null);
    const { accepted, rejected } = partitionAttachmentFiles(incoming, files.length, t);
    const failures = rejected.map(({ reason }) => reason);
    let count = files.length;
    // One at a time: the server counts the note's files on each upload.
    for (const file of accepted) {
      try {
        await upload.mutateAsync({ file, currentCount: count });
        count += 1;
      } catch (error_) {
        failures.push(error_ instanceof Error ? error_.message : t("misc.uploadFailed"));
      }
    }
    if (failures.length > 0) setError([...new Set(failures)].join(" "));
  };

  const drop = useFileDrop((dropped) => void uploadAll(Array.from(dropped)));

  return (
    <>
      <Dialog
        open={deleting === null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-md"
          {...drop.handlers}
        >
          <DropOverlay active={drop.active} pending={upload.isPending} />
          <DialogHeader>
            <DialogTitle>{t("thread.noteFilesTitle")}</DialogTitle>
          </DialogHeader>
          {list.isPending && <Skeleton className="h-11 w-full rounded-lg" />}
          {files.length > 0 && (
            <ul className="space-y-1.5">
              {files.map((file) => (
                <li key={file.id}>
                  <AttachmentItem attachment={file} onRemove={canDelete(file) ? () => setDeleting(file) : undefined} />
                </li>
              ))}
            </ul>
          )}
          {list.isError && (
            <LoadError
              variant="inline"
              message={t("misc.attachmentsLoadFailed")}
              onRetry={() => void list.refetch()}
            />
          )}
          {files.length >= MAX_ATTACHMENTS_PER_OWNER ? (
            <p className="text-sm text-muted-foreground">
              {t("misc.attachmentsAtCap", { count: MAX_ATTACHMENTS_PER_OWNER })}
            </p>
          ) : (
            <div className="space-y-2">
              <input
                ref={fileRef}
                type="file"
                accept={ATTACHMENT_ACCEPT}
                multiple
                hidden
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? []);
                  event.target.value = ""; // the same file can be picked again after an error
                  if (picked.length > 0) void uploadAll(picked);
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => fileRef.current?.click()}
                disabled={upload.isPending}
              >
                {upload.isPending ? (
                  <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
                ) : (
                  <Paperclip strokeWidth={1.75} aria-hidden />
                )}
                {upload.isPending ? t("misc.attaching") : t("misc.attachFiles")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("misc.attachHint")}</p>
            </div>
          )}
          {error && (
            <p className="text-sm text-destructive dark:text-red-400" role="alert">
              {error}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <DeleteFileDialog file={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}
