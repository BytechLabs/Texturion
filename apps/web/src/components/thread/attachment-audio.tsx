"use client";

import { Download, FileMusic } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { HeldFile, isOnHold } from "@/components/attachments/held-file";
import { useT } from "@/i18n/provider";
import { useAttachmentUrl } from "@/lib/api/attachments";
import type { AttachmentSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { attachmentDownloadUrl, attachmentFileName } from "@/lib/attachments/download";


/**
 * An audio MMS attachment, PLAYABLE in the thread.
 *
 * Founder report (live device): a customer sent a voice message and there was
 * nowhere in the app to hear it — audio fell into the generic #189 file chip,
 * so listening meant opening a signed URL in a new tab and leaving the
 * conversation. A voice message is a message; it belongs in the bubble next to
 * the text, the same way a photo does.
 *
 * The native `<audio controls>` element is the right tool: it plays every
 * format carriers deliver (mp3/m4a/amr/wav/ogg/3gp) using the platform decoder,
 * ships keyboard support and a scrubber for free, and respects OS media keys.
 * The download affordance stays alongside it, because a crew often wants to
 * keep the clip.
 */
export function AttachmentAudio({
  attachment,
  fromLabel,
}: {
  attachment: AttachmentSummary;
  /** Whose clip this is, for the accessible name ("Voice message from Dana"). */
  fromLabel: string;
}) {
  const t = useT();
  // #240: audio never has a preview, and a player needs the whole file. Said
  // explicitly so the default cannot quietly change underneath it.
  const url = useAttachmentUrl(attachment.id, !attachment.quarantined_at, "original", {
    refreshBeforeExpiry: true,
  });
  const href = url.data?.url;
  const audioRef = useRef<HTMLAudioElement>(null);
  // A new src restarts playback, so a refreshed URL waits for the clip to pause.
  const [src, setSrc] = useState(href);
  useEffect(() => {
    if (!href || href === src) return;
    const audio = audioRef.current;
    if (!audio || audio.paused) {
      setSrc(href);
      return;
    }
    const apply = () => setSrc(href);
    audio.addEventListener("pause", apply, { once: true });
    return () => audio.removeEventListener("pause", apply);
  }, [href, src]);
  const playable = src ?? href;

  if (isOnHold(attachment, url.error)) return <HeldFile id={attachment.id} name={t("thread.audioMessage")} />;
  if (url.isError) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-border bg-muted/50 px-3 py-2 text-muted-foreground">
        <FileMusic className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="text-sm">{t("thread.audioMessage")}</span>
        <button
          type="button"
          onClick={() => void url.refetch()}
          className="tap-target text-xs underline-offset-2 hover:underline"
        >
          {t("thread.didntLoadRetry")}
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex w-64 max-w-full flex-col gap-1.5 rounded-lg border border-border bg-app-paper px-3 py-2.5",
        !playable && "opacity-70",
      )}
      aria-busy={!playable || undefined}
    >
      <div className="flex items-center gap-2 text-muted-foreground">
        <FileMusic className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">
          {attachment.file_name ?? t("thread.audioMessage")}
        </span>
        {href && (
          <a
            href={attachmentDownloadUrl(href, attachmentFileName(attachment))}
            aria-label={t("thread.downloadAudioAria", { from: fromLabel })}
            className="shrink-0 rounded-md p-0.5 transition-colors duration-150 ease-out hover:text-foreground"
          >
            <Download className="size-4" strokeWidth={1.75} aria-hidden />
          </a>
        )}
      </div>
      {/* `preload="none"` keeps a thread full of clips from pulling every file
          on render — the browser fetches only what someone presses play on. */}
      {playable ? (
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- Audio attachments carry only the original recording.
        <audio
          ref={audioRef}
          controls
          preload="none"
          src={playable}
          aria-label={t("thread.audioMessageAria", { from: fromLabel })}
          className="w-full"
        />
      ) : (
        <div className="h-8 animate-pulse rounded-md bg-muted" aria-hidden />
      )}
    </div>
  );
}
