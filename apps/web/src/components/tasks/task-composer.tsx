"use client";

import { Loader2, Paperclip } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { StagedFileChips } from "@/components/attachments/staged-file-chips";
import { DropOverlay, useFileDrop } from "@/components/attachments/use-file-drop";
import { useStagedFiles } from "@/components/attachments/use-staged-files";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { useUploadNoteFiles } from "@/lib/api/attachments";
import { useAddTaskComment, useUploadCommentFiles } from "@/lib/api/task-activity";
import { useCreateTaskNote } from "@/lib/api/tasks";
import { isFilePaste } from "@/lib/attachments/clipboard";
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENTS_PER_OWNER } from "@/lib/attachments/validate";

import { ReferencePicker } from "./reference-picker";
import { useReferenceTrigger } from "./use-reference-trigger";

const NOTE_MAX_LENGTH = 4096;
const COMMENT_MAX_LENGTH = 4000;

/** On a task made from a text, a note goes into the customer's conversation too. */
export function TaskNoteComposer({ taskId, conversationId }: { taskId: string; conversationId: string }) {
  const create = useCreateTaskNote(conversationId);
  const upload = useUploadNoteFiles();
  return (
    <Composer
      maxLength={NOTE_MAX_LENGTH}
      filesAlone
      onPost={(body) => create.mutateAsync({ taskId, body })}
      onUpload={(noteId, files) => upload.mutateAsync({ noteId, files })}
    />
  );
}

export function TaskCommentComposer({ taskId }: { taskId: string }) {
  const add = useAddTaskComment(taskId);
  const upload = useUploadCommentFiles(taskId);
  return (
    <Composer
      maxLength={COMMENT_MAX_LENGTH}
      onPost={(body) => add.mutateAsync({ body })}
      onUpload={(commentId, files) => upload.mutateAsync({ commentId, files })}
    />
  );
}

/** The note posts first, then its files, so a file that fails never loses the words. */
function Composer({
  maxLength,
  filesAlone = false,
  onPost,
  onUpload,
}: {
  maxLength: number;
  /** Files can be posted with nothing written. */
  filesAlone?: boolean;
  onPost: (body: string) => Promise<{ id: string }>;
  onUpload: (id: string, files: File[]) => Promise<{ failed: unknown[] }>;
}) {
  const t = useT();
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const stage = useStagedFiles();
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drop = useFileDrop((files) => stage.admit(files));
  const refs = useReferenceTrigger(() => body, setBody);
  const empty = body.trim() === "" && !(filesAlone && stage.files.length > 0);

  const submit = async () => {
    if (posting || empty) return;
    const draftFiles = stage.files;
    setPosting(true);
    setBody("");
    stage.clear();

    let posted: { id: string };
    try {
      posted = await onPost(body.trim());
    } catch {
      setBody(body);
      stage.restore(draftFiles);
      toast.error(t("tasks.notePostFailed"));
      return;
    } finally {
      setPosting(false);
    }
    ref.current?.focus();

    if (draftFiles.length === 0) return;
    const { failed } = await onUpload(posted.id, draftFiles.map((staged) => staged.file));
    if (failed.length === 0) return;
    toast.error(
      failed.length === draftFiles.length
        ? t("tasks.noteFilesAllFailed")
        : t("tasks.noteFilesSomeFailed", { failed: failed.length, total: draftFiles.length }),
    );
  };

  return (
    <div className="relative shrink-0 border-t border-app-line bg-app-paper px-5 py-3" {...drop.handlers}>
      <DropOverlay active={drop.active} />
      <StagedFileChips files={stage.files} onRemove={(id) => stage.remove(id)} className="pb-2" />
      <div className="flex items-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("tasks.attachFilesAria")}
          onClick={() => fileRef.current?.click()}
          disabled={stage.files.length >= MAX_ATTACHMENTS_PER_OWNER}
          className="-ml-2 text-app-muted"
        >
          <Paperclip strokeWidth={1.75} aria-hidden />
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={ATTACHMENT_ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files?.length) stage.admit(event.target.files);
            event.target.value = "";
          }}
        />
        <ReferencePicker open={refs.open} onOpenChange={(open) => refs.setOpen(open)} onPick={(text) => refs.onPick(text)}>
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 block h-0" />
        </ReferencePicker>
        <Textarea
          ref={ref}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            refs.onTyped(event.target.value, event.target.selectionStart ?? event.target.value.length);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.repeat) return;
            event.preventDefault();
            void submit();
          }}
          onPaste={(event) => {
            // Text copied from an office app carries a picture of itself, which is not a file to attach.
            if (!isFilePaste(event.clipboardData)) return;
            event.preventDefault();
            stage.admit(event.clipboardData.files);
          }}
          rows={1}
          maxLength={maxLength}
          placeholder={t("tasks.notePlaceholder")}
          aria-label={t("tasks.notePlaceholder")}
          className="min-h-9 flex-1 resize-none py-1.5"
        />
        <Button type="button" onClick={() => void submit()} disabled={posting || empty}>
          {posting ? <Loader2 className="animate-spin" aria-hidden /> : t("tasks.notePost")}
        </Button>
      </div>
    </div>
  );
}
