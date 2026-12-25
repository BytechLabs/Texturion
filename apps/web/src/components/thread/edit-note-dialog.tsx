"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useEditNote } from "@/lib/api/messages";

const NOTE_MAX_LENGTH = 4096;

/** Changes the words of a note. Its files have their own place. */
export function EditNoteDialog({ note, onClose }: {
  note: { id: string; body: string; hasFiles: boolean };
  onClose: () => void;
}) {
  const t = useT();
  const edit = useEditNote();
  const [draft, setDraft] = useState(note.body);
  const words = draft.trim();

  const save = () => {
    if (words === note.body) {
      onClose();
      return;
    }
    edit.mutate({ id: note.id, body: words }, {
      onSuccess: onClose,
      onError: (error) => toast.error(error instanceof ApiError ? error.message : t("tasks.commentSaveFailed")),
    });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !edit.isPending) onClose(); }}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md"
        onInteractOutside={(event) => { if (words !== note.body) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>{t("thread.editNote")}</DialogTitle>
        </DialogHeader>
        <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={5} maxLength={NOTE_MAX_LENGTH}
          aria-label={t("thread.internalNote")} className="max-h-[50dvh]" />
        <DialogFooter>
          <Button type="button" onClick={save} disabled={edit.isPending || (words === "" && !note.hasFiles)}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
