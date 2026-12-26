"use client";

import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { useDeleteAttachment } from "@/lib/api/attachments";

import type { AttachmentLike } from "./derived-attachments";

/** Asks before deleting a file, since the person deleting it may not be able to open the Trash. Open while there is a `file`. */
export function DeleteFileDialog({
  file,
  onClose,
}: {
  file: Pick<AttachmentLike, "id" | "file_name"> | null;
  onClose: () => void;
}) {
  const t = useT();
  const deleteFile = useDeleteAttachment();

  const confirm = () => {
    if (!file) return;
    deleteFile.mutate(
      { attachmentId: file.id },
      {
        onSuccess: () => {
          onClose();
          toast.success(t("misc.fileDeleted"));
        },
        // The dialog stays open so the delete can be tried again from here.
        onError: () => toast.error(t("misc.fileDeleteFailed")),
      },
    );
  };

  return (
    <ConfirmDialog
      open={file !== null}
      onOpenChange={(open) => {
        if (!open && !deleteFile.isPending) onClose();
      }}
      title={t("misc.deleteFileTitle")}
      description={
        file?.file_name
          ? t("misc.deleteFileNamedBody", { name: file.file_name })
          : t("misc.deleteFileBody")
      }
      confirmLabel={t("misc.deleteFileAction")}
      pendingLabel={<Loader2 className="size-4 animate-spin" aria-hidden />}
      pending={deleteFile.isPending}
      onConfirm={confirm}
    />
  );
}
