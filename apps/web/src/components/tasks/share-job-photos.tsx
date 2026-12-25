"use client";

import { CircleCheck, Link2, MoreHorizontal, Send, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useRevokeJobPhotos, useSendJobPhotos, useShareJobPhotos } from "@/lib/api/tasks";
import type { TaskDetail } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format/time";

/**
 * #294, D222: gives the customer a page with the photos of their work.
 *
 * One press texts it to them. A task without a conversation has nobody to text, so
 * its one press copies the link. Once they were texted, the button's place says so,
 * and sending again is behind the dots with the rest. A text that didn't arrive
 * leaves the button, and says that.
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
  const sendTo = name ? t("tasks.sendPhotosTo", { name }) : t("tasks.sendPhotosToCustomer");
  const sendLabel = send.isPending ? t("tasks.photosSending") : sendTo;
  const live = task.photo_share;
  const sent = live?.text === "sent";
  const busy = send.isPending || share.isPending || revoke.isPending;

  const canText = task.conversation_id !== null;
  const stop = () => revoke.mutate(undefined, {
    onSuccess: () => {
      setUncopied(null);
      toast.success(t("tasks.shareLinkOff"));
    },
    onError: () => toast.error(t("tasks.shareLinkOffFailed")),
  });

  const text = () => send.mutate(undefined, {
    onSuccess: () => toast.success(t("tasks.photosSent")),
    onError: failed("tasks.photosSendFailed"),
  });
  const Icon = canText ? Send : Link2;

  return (
    <div className="space-y-1.5 pt-1">
      {live?.text === "failed" && (
        <p className="flex items-center gap-1.5 text-[13px] text-app-amber-ink">
          <TriangleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          {t("tasks.photosNotDelivered")}
        </p>
      )}
      <div className="flex items-center gap-1">
        {live && sent ? (
          <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-app-muted">
            <CircleCheck className="size-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden />
            {t("tasks.shareExpiryNote", { when: formatCalendarDate(live.expires_at, t.locale) })}
          </p>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-auto min-h-8 min-w-0 shrink whitespace-normal text-left"
            disabled={busy}
            onClick={canText ? text : () => void copy()}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {canText ? sendLabel : t("tasks.shareCopy")}
          </Button>
        )}
        {(canText || live) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" disabled={busy} aria-label={t("tasks.shareMoreAria")}>
                <MoreHorizontal strokeWidth={1.75} aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {sent && canText && <DropdownMenuItem onSelect={text}>{sendLabel}</DropdownMenuItem>}
              {canText && <DropdownMenuItem onSelect={() => void copy()}>{t("tasks.shareCopy")}</DropdownMenuItem>}
              {live && <DropdownMenuItem onSelect={stop}>{t("tasks.shareTurnOff")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {uncopied && (
        <p className="text-[12.5px] text-app-muted">
          {t("tasks.shareLinkSelectToCopy")}
          <span className="mt-1 block select-all break-all rounded bg-app-hover px-2 py-1 text-app-ink">{uncopied}</span>
        </p>
      )}
    </div>
  );
}
