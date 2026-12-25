"use client";

import { Link2, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useRevokeJobPhotos, useSendJobPhotos, useShareJobPhotos } from "@/lib/api/tasks";
import type { TaskDetail } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format/time";

/**
 * #294, D222: gives the customer a page with the photos of their work.
 *
 * One press texts it to them. A task without a conversation has nobody to text, so
 * it gets the link alone. While a link is live, every visit to the task says so and
 * can turn it off. A failed text leaves no link behind; the server takes it back.
 */
export function ShareJobPhotos({ task }: { task: TaskDetail }) {
  const t = useT();
  const send = useSendJobPhotos(task.id);
  const share = useShareJobPhotos(task.id);
  const revoke = useRevokeJobPhotos(task.id);
  /** The link itself, when the browser would not copy it. */
  const [uncopied, setUncopied] = useState<string | null>(null);

  // The customer's page shows what the crew took, so their own photos alone are nothing to send.
  if (!task.attachments.some((item) => item.kind === "image" && item.source === "note")) return null;

  const failed = (fallback: Parameters<typeof t>[0]) => (error: unknown) =>
    toast.error(error instanceof ApiError ? error.message : t(fallback));

  const copy = async () => {
    const link = share.mutateAsync();
    try {
      // Safari only copies when it is asked during the press, so it gets the link as a promise.
      const text = link.then(({ url }) => new Blob([url], { type: "text/plain" }));
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      setUncopied(null);
      toast.success(t("tasks.shareLinkCopied"));
    } catch {
      await link.then(({ url }) => setUncopied(url)).catch(failed("tasks.shareLinkFailed"));
    }
  };

  const name = task.contact?.name;
  const sendLabel = name ? t("tasks.sendPhotosTo", { name }) : t("tasks.sendPhotosToCustomer");
  const live = task.photo_share;
  const busy = send.isPending || share.isPending || revoke.isPending;

  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        {task.conversation_id !== null && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-auto min-h-8 max-w-full whitespace-normal text-left"
            disabled={busy}
            onClick={() => send.mutate(undefined, {
              onSuccess: () => toast.success(t("tasks.photosSent")),
              onError: failed("tasks.photosSendFailed"),
            })}
          >
            <Send className="size-3.5 shrink-0" aria-hidden />
            {send.isPending ? t("tasks.photosSending") : sendLabel}
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void copy()}>
          <Link2 className="size-3.5" aria-hidden />
          {t("tasks.shareCopy")}
        </Button>
      </div>
      {uncopied && (
        <p className="text-[12.5px] text-app-muted">
          {t("tasks.shareLinkSelectToCopy")}
          <span className="mt-1 block select-all break-all rounded bg-app-hover px-2 py-1 text-app-ink">{uncopied}</span>
        </p>
      )}
      {live && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-[12.5px] text-app-muted">
            {t("tasks.shareExpiryNote", { when: formatCalendarDate(live.expires_at, t.locale) })}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => revoke.mutate(undefined, {
              onSuccess: () => {
                setUncopied(null);
                toast.success(t("tasks.shareLinkOff"));
              },
              onError: () => toast.error(t("tasks.shareLinkOffFailed")),
            })}
          >
            {t("tasks.shareTurnOff")}
          </Button>
        </div>
      )}
    </div>
  );
}
