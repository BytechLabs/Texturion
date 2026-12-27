"use client";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";

interface FailedNote {
  id: string;
  body: string;
  /** Why the server refused it. */
  refusal: string | null;
  /** Null when saving it again would be refused again. */
  saveAgain: (() => void) | null;
}

/**
 * Holds a note for the crew that didn't save while something else is being
 * written in its place. It is the only copy, so a swipe doesn't take it away.
 */
export function showFailedNote(note: FailedNote) {
  toast.custom((id) => <FailedNoteNotice note={note} close={() => toast.dismiss(id)} />, {
    id: note.id, duration: Infinity, dismissible: false,
  });
}

function FailedNoteNotice({ note, close }: { note: FailedNote; close: () => void }) {
  const t = useT();
  const { body, refusal, saveAgain } = note;

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      toast.success(t("thread.copied"));
    } catch {
      toast.error(t("thread.copyFailed"));
    }
  }

  return (
    <div role="alert" className="w-full space-y-2 rounded-xl border border-border bg-background p-3 text-sm shadow-lg">
      <p className="font-medium">{refusal ?? t("thread.noteNotSaved")}</p>
      <p className="max-h-24 overflow-y-auto whitespace-pre-line text-app-muted">{body}</p>
      <div className="flex flex-wrap gap-2">
        {saveAgain ? (
          <Button type="button" size="sm" onClick={() => { close(); saveAgain(); }}>{t("common.retry")}</Button>
        ) : (
          <Button type="button" size="sm" onClick={() => void copy()}>{t("thread.copyText")}</Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={close}>{t("common.delete")}</Button>
      </div>
    </div>
  );
}
