"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { dropNoteUpload, noteUploads, tryUploadsAgain, watchNoteUploads } from "@/lib/attachments/note-uploads";

import { StagedFileChips } from "./staged-file-chips";

/** What this person added to a note and isn't on the server yet, in the note itself. */
export function NoteUploads({ noteId }: { noteId: string }) {
  const t = useT();
  const files = useSyncExternalStore(
    useCallback((listener) => watchNoteUploads(noteId, listener), [noteId]),
    () => noteUploads(noteId),
    () => noteUploads(noteId),
  );
  const going = files.filter(({ failed }) => !failed);
  const failed = files.filter((file) => file.failed);
  const refusals = new Set(failed.flatMap(({ refusal }) => refusal ?? []));
  return (
    <>
      {going.length > 0 && (
        <div className="mt-2 space-y-1.5">
          <StagedFileChips files={going} />
          <p role="status" className="flex items-center gap-1.5 text-[13px]">
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden />
            {t("thread.uploading")}
          </p>
        </div>
      )}
      {failed.length > 0 && (
        <div className="mt-2 space-y-1.5">
          <StagedFileChips files={failed} onRemove={(id) => dropNoteUpload(noteId, id)} />
          <div role="alert" className="text-[13px] text-app-clay">
            {refusals.size > 0 ? [...refusals].map((why) => <p key={why}>{why}</p>) : t("thread.didntUpload")}
          </div>
          {failed.some(({ refusal }) => !refusal) && (
            <Button type="button" variant="outline" size="sm" className="text-app-ink" onClick={() => void tryUploadsAgain(noteId)}>
              {t("common.retry")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
