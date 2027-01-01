"use client";

import { WORK_PHASE_LABELS, WORK_PHASES } from "@loonext/shared";
import type { WorkPhase } from "@loonext/shared";
import { ImageOff, MoreHorizontal, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";

import { PlaySign, useThumbnailReveal } from "@/components/thread/attachment-image";
import { AttachmentViewer } from "@/components/thread/attachment-viewer";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { useAttachmentUrl } from "@/lib/api/attachments";
import type { TaskAttachmentItem } from "@/lib/api/types";
import { attachmentFileName } from "@/lib/attachments/download";
import { heldReason } from "@/lib/attachments/held";
import { formatTimestamp } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { isVideoAttachment } from "./derived-attachments";

/**
 * One photo of the work, as a small square. The only words on it are Before or After.
 * Who took it, when, and what can be done with it are a press away, with the photo large.
 */
export function PhotoTile({
  photo,
  phase,
  who,
  onLabel,
  onReport,
  onDelete,
}: {
  photo: TaskAttachmentItem;
  phase: WorkPhase | null;
  who: string;
  /** Absent for a photo the customer sent, or a member who only reads. */
  onLabel?: (phase: WorkPhase | null) => void;
  onReport: () => void;
  /** Absent for a photo that belongs to the conversation. */
  onDelete?: () => void;
}) {
  const t = useT();
  const url = useAttachmentUrl(photo.id);
  const { loaded, failed, onLoad, onError, reset } = useThumbnailReveal(url.data?.url);
  const [open, setOpen] = useState(false);
  // A video plays without its still, so a lost one takes nothing away.
  const isVideo = isVideoAttachment(photo);
  const label = phase && t(WORK_PHASE_LABELS[phase]);
  const about = `${who}, ${formatTimestamp(photo.created_at, { style: "long", t })}`;
  const held = heldReason(url.error);
  const frame = "relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-border bg-muted";

  if (held) {
    return (
      <div className={cn(frame, "border-app-amber-line bg-app-amber-bg text-app-amber")} role="img" aria-label={held} title={held}>
        <ShieldAlert className="size-5" strokeWidth={1.75} aria-hidden />
      </div>
    );
  }
  if (!isVideo && (url.isError || failed)) {
    return (
      <button
        type="button"
        className={cn(frame, "w-full flex-col gap-1 px-1 text-center text-xs text-app-muted")}
        onClick={() => {
          reset();
          void url.refetch();
        }}
      >
        <ImageOff className="size-5" strokeWidth={1.75} aria-hidden />
        {t("thread.didntLoadRetry")}
      </button>
    );
  }

  const act = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!loaded && !isVideo}
        aria-label={isVideo ? t("misc.attachmentPlayAria", { name: [t("thread.mediaVideo"), label, about].filter(Boolean).join(", ") }) : t("thread.openPhotoAria", { alt: [label, about].filter(Boolean).join(", ") })}
        className={cn(frame, "w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}
      >
        {!loaded && !failed && <span aria-hidden className="absolute inset-0 animate-pulse bg-muted" />}
        {url.data && !failed && (
          // A signed URL is short-lived, so next/image has nothing to optimize.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url.data.url}
            alt=""
            decoding="async"
            onLoad={onLoad}
            onError={onError}
            className={cn("size-full object-cover transition-opacity duration-200 ease-out", loaded ? "opacity-100" : "opacity-0")}
          />
        )}
        {isVideo && <PlaySign className="size-9 p-2.5" />}
        {label && (
          <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-background/90 px-1.5 py-0.5 text-[11px] font-medium text-app-ink">
            {label}
          </span>
        )}
      </button>
      {open && (
        <AttachmentViewer
          id={photo.id}
          kind={isVideo ? "video" : "image"}
          label={label ?? t(isVideo ? "thread.mediaVideo" : "thread.photo")}
          title={about}
          fileName={attachmentFileName(photo)}
          preview={url.data?.url}
          original={url.data?.variant === "original" ? url.data.url : undefined}
          onClose={() => setOpen(false)}
          choices={onLabel && WORK_PHASES.map((option) => (
            <ChoiceChip
              key={option}
              chosen={phase === option}
              aria-pressed={phase === option}
              onClick={() => onLabel(phase === option ? null : option)}
            >
              {t(WORK_PHASE_LABELS[option])}
            </ChoiceChip>
          ))}
          menu={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" aria-label={t("misc.photoActionsAria")}>
                  <MoreHorizontal strokeWidth={1.75} aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={act(onReport)}>
                  <ShieldAlert className="size-4" strokeWidth={1.75} aria-hidden />
                  {t("misc.reportFile")}
                </DropdownMenuItem>
                {onDelete && (
                  <DropdownMenuItem onSelect={act(onDelete)}>
                    <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
                    {t("common.delete")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
      )}
    </>
  );
}
