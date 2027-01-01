"use client";

import { Download, ImageOff, ZoomIn, ZoomOut } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import { useAttachmentUrl } from "@/lib/api/attachments";
import { downloadAttachment } from "@/lib/attachments/download";
import { heldReason } from "@/lib/attachments/held";
import { cn } from "@/lib/utils";

/** `MediaError`: 3 is a video it can't read, 4 a kind it doesn't know. Below that it didn't load. */
const MEDIA_ERR_DECODE = 3;

/** As wide as there is room for, in its own shape. */
const VIDEO_FIT = "h-auto max-h-[min(65dvh,40rem)] w-full object-contain";

const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;

export function AttachmentViewer({
  id,
  kind,
  label,
  fileName,
  preview,
  original: initialOriginal,
  title,
  choices,
  menu,
  onClose,
}: {
  id: string;
  kind: "image" | "video";
  label: string;
  fileName: string;
  preview?: string;
  original?: string;
  /** What the heading says, when more is known than that this is a photo. */
  title?: string;
  /** What can be said about this photo, pressed under it. */
  choices?: ReactNode;
  /** What else can be done with it. */
  menu?: ReactNode;
  onClose: () => void;
}) {
  const t = useT();
  const [refresh, setRefresh] = useState(false);
  const original = useAttachmentUrl(id, !initialOriginal || refresh, "original");
  const src = original.data?.url ?? initialOriginal;
  const [failedSrc, setFailedSrc] = useState<string>();
  const [cannotPlay, setCannotPlay] = useState(false);
  const [failedPreview, setFailedPreview] = useState<string>();
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOM_LEVELS[zoomIndex] ?? 1;
  const viewport = useRef<HTMLDivElement>(null);
  const previousZoom = useRef(1);
  const focusBeforeOpen = useRef<HTMLElement>(null);
  const failed = failedSrc !== undefined && failedSrc === src;
  const usablePreview = preview === failedPreview ? undefined : preview;
  const imageReady = usablePreview !== undefined || (!failed && loadedSrc === src && src !== undefined);

  useLayoutEffect(() => {
    const stage = viewport.current;
    const ratio = zoom / previousZoom.current;
    if (stage) {
      stage.scrollLeft = (stage.scrollLeft + stage.clientWidth / 2) * ratio - stage.clientWidth / 2;
      stage.scrollTop = (stage.scrollTop + stage.clientHeight / 2) * ratio - stage.clientHeight / 2;
    }
    previousZoom.current = zoom;
  }, [zoom]);

  function retry() {
    setCannotPlay(false);
    setFailedSrc(undefined);
    setRefresh(true);
    if (!initialOriginal || refresh) void original.refetch();
  }

  // A video shows its still until its own link is here, and then as its first picture.
  const shownPreview =
    (kind === "video" && src) || usablePreview === src || (!failed && src && loadedSrc === src) ? undefined : usablePreview;
  const playbackFailed = failed || original.isError;
  const held = heldReason(original.error);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) focusBeforeOpen.current = active;
        }}
        onCloseAutoFocus={(event) => {
          if (!focusBeforeOpen.current?.isConnected) return;
          event.preventDefault();
          focusBeforeOpen.current.focus();
        }}
        className="max-w-[calc(100%-1rem)] border-app-line bg-app-paper text-app-ink sm:max-w-4xl"
        bodyClassName="gap-0 p-0"
      >
        <DialogTitle className="px-4 py-4 pr-14 text-base">
          {title ?? (kind === "image" ? t("thread.photo") : t("thread.mediaVideo"))}
        </DialogTitle>
        <div
          ref={viewport}
          className={cn(
            "overflow-auto overscroll-contain bg-background",
            // A photo can be zoomed in the space it has. A video only takes what it needs.
            kind === "image" ? "h-[min(65dvh,40rem)]" : "grid min-h-48 place-items-center",
          )}
          tabIndex={kind === "image" && zoom > 1 ? 0 : undefined}
          role={kind === "image" && zoom > 1 ? "region" : undefined}
          aria-label={kind === "image" && zoom > 1 ? label : undefined}
        >
          <div
            className="relative grid place-items-center"
            style={{ width: `${zoom * 100}%`, height: kind === "image" ? `${zoom * 100}%` : undefined }}
          >
            {shownPreview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={shownPreview}
                alt={label}
                onError={() => setFailedPreview(shownPreview)}
                className={kind === "image" ? "absolute inset-0 size-full object-contain" : VIDEO_FIT}
              />
            )}
            {src && !failed && kind === "image" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt={shownPreview ? "" : label}
                onLoad={() => setLoadedSrc(src)}
                onError={() => setFailedSrc(src)}
                className="absolute inset-0 size-full object-contain"
                style={{ opacity: shownPreview ? 0 : 1 }}
              />
            )}
            {src && !failed && kind === "video" && (
              // oxlint-disable-next-line jsx-a11y/media-has-caption -- Attachments carry only the sender's original video.
              <video
                src={src}
                aria-label={label}
                poster={usablePreview}
                controls
                // Download has its own button, below.
                controlsList="nodownload"
                autoPlay
                playsInline
                onError={(event) => {
                  const code = event.currentTarget.error?.code;
                  setCannotPlay(code !== undefined && code >= MEDIA_ERR_DECODE);
                  setFailedSrc(src);
                }}
                className={VIDEO_FIT}
              />
            )}
            {!src && !shownPreview && !original.isError && (
              <p role="status" className="text-sm text-app-muted">{t("thread.loadingAttachment")}</p>
            )}
            {playbackFailed && !shownPreview && (
              <div className="flex max-w-sm flex-col items-center gap-2 px-4 text-center text-balance text-sm text-app-muted">
                {kind === "image" && <ImageOff aria-hidden />}
                {held}
                {!held && cannotPlay && t("thread.videoCantPlay")}
                {!held && !cannotPlay && (
                  <Button type="button" variant="ghost" onClick={retry}>
                    {t("thread.didntLoadRetry")}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        {(choices || menu) && (
          <div className="flex items-center gap-1.5 border-t border-app-line px-3 py-2">
            {choices}
            <span className="ml-auto">{menu}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1 border-t border-app-line px-2 py-2">
          {kind === "image" && (
            <>
              <Button
                type="button" variant="ghost" size="icon"
                aria-label={t("thread.zoomOut")}
                disabled={zoomIndex === 0}
                onClick={() => setZoomIndex(zoomIndex - 1)}
              >
                <ZoomOut aria-hidden />
              </Button>
              <Button
                type="button" variant="ghost"
                aria-label={t("thread.resetZoom")}
                disabled={zoomIndex === 0}
                onClick={() => setZoomIndex(0)}
                className="px-2 tabular-nums"
              >
                {zoom * 100}%
              </Button>
              <Button
                type="button" variant="ghost" size="icon"
                aria-label={t("thread.zoomIn")}
                disabled={!imageReady || zoomIndex === ZOOM_LEVELS.length - 1}
                onClick={() => setZoomIndex(zoomIndex + 1)}
              >
                <ZoomIn aria-hidden />
              </Button>
            </>
          )}
          {playbackFailed && shownPreview && (
            <Button type="button" variant="ghost" onClick={retry}>
              {t("thread.didntLoadRetry")}
            </Button>
          )}
          <Button
            type="button"
            variant={cannotPlay && !held ? "default" : "outline"}
            disabled={!src}
            onClick={() => {
              if (src) downloadAttachment(src, fileName);
            }}
            className="ml-auto"
          >
            <Download aria-hidden />
            {t("thread.downloadAttachment")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
