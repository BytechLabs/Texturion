"use client";

import { ImageOff, Play } from "lucide-react";
import { useState } from "react";

import { HeldFile, isOnHold } from "@/components/attachments/held-file";
import { attachmentFileName } from "@/lib/attachments/download";
import { useT } from "@/i18n/provider";
import { useAttachmentUrl } from "@/lib/api/attachments";
import type { AttachmentSummary } from "@/lib/api/types";
import { cn } from "@/lib/utils";

import { AttachmentViewer } from "./attachment-viewer";

/** Thumbnail URLs that have finished loading in this tab, oldest first. */
const loadedUrls = new Set<string>();
const LOADED_URLS_KEPT = 500;

function rememberLoaded(src: string): void {
  loadedUrls.delete(src);
  loadedUrls.add(src);
  if (loadedUrls.size > LOADED_URLS_KEPT) {
    const oldest = loadedUrls.values().next().value;
    if (oldest !== undefined) loadedUrls.delete(oldest);
  }
}

/** A src already loaded in this tab starts revealed, and so does a new src on the same <img>, which keeps its old frame until it decodes. */
export function useThumbnailReveal(src: string | undefined) {
  const [state, setState] = useState(() => ({
    src,
    loaded: src !== undefined && loadedUrls.has(src),
    failed: false,
  }));
  let current = state;
  if (state.src !== src) {
    current = {
      src,
      loaded:
        src !== undefined &&
        ((state.loaded && state.src !== undefined) || loadedUrls.has(src)),
      failed: false,
    };
    setState(current);
  }
  return {
    loaded: current.loaded,
    failed: current.failed,
    onLoad: () => {
      if (src) rememberLoaded(src);
      setState({ src, loaded: true, failed: false });
    },
    onError: () => setState({ src, loaded: false, failed: true }),
    reset: () => setState({ src, loaded: false, failed: false }),
  };
}

/**
 * MMS thumbnail (G5): fixed 176px square (stable virtual-row measurement),
 * rounded, signed-URL fetch with a blur-up reveal, click → lightbox. The
 * signed URL comes from useAttachmentUrl, cached for the lifetime the server
 * gave it.
 *
 * #240: the square gets the PREVIEW: a 25 MB original behind a 176px
 * thumbnail was the single worst egress shape in the product, and it is the
 * tech's own mobile data too (#289). The lightbox gets the ORIGINAL, only once
 * it is opened, and only when the square was a preview, so nobody pays for a
 * full-size image they never looked at or for the same file twice.
 *
 * The lightbox shows the preview underneath while the original loads. It is
 * already decoded and in the browser's cache, so the picture appears instantly
 * and sharpens — rather than a spinner over a photo the reader has, in every
 * practical sense, already seen.
 * *Applying: the Excitement principle — a progressive reveal instead of a wait,
 * on the surface where somebody is looking closely.*
 */
export function AttachmentImage({
  attachment,
  alt,
}: {
  attachment: AttachmentSummary;
  alt: string;
}) {
  const t = useT();
  const url = useAttachmentUrl(attachment.id, !attachment.quarantined_at);
  // The URL fetch can succeed yet the <img> still fail to render (expired/broken
  // signed URL, mid-flight network blip); without `failed` the thumbnail is a
  // permanent pulsing skeleton on a disabled button. Treat it like a url error.
  const { loaded, failed, onLoad, onError, reset } = useThumbnailReveal(
    url.data?.url,
  );
  const [open, setOpen] = useState(false);
  if (isOnHold(attachment, url.error)) return <HeldFile id={attachment.id} name={alt} isPhoto className="size-44" />;
  if (url.isError || failed) {
    return (
      <div className="flex size-44 items-center justify-center rounded-lg border border-border bg-muted">
        <div className="flex flex-col items-center gap-1 text-muted-foreground">
          <ImageOff className="size-5" strokeWidth={1.75} aria-hidden />
          <button
            type="button"
            onClick={() => {
              reset();
              void url.refetch();
            }}
            className="tap-target text-xs underline-offset-2 hover:underline"
          >
            {t("thread.photoDidntLoadRetry")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!loaded}
        aria-label={t("thread.openPhotoAria", { alt })}
        className="relative block size-44 overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {!loaded && (
          <span aria-hidden className="absolute inset-0 animate-pulse bg-muted" />
        )}
        {url.data && (
          // Signed Supabase Storage URL — next/image is unoptimized on this
          // deploy target (SPEC §3) and the URL is short-lived; plain img.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url.data.url}
            alt={alt}
            decoding="async"
            onLoad={onLoad}
            onError={onError}
            className={cn(
              "size-full object-cover transition-[opacity,filter] duration-200 ease-out",
              loaded ? "opacity-100 blur-0" : "opacity-0 blur-sm",
            )}
          />
        )}
      </button>
      {open && (
        <AttachmentViewer
          id={attachment.id}
          kind="image"
          label={alt}
          fileName={attachmentFileName(attachment)}
          preview={url.data?.url}
          original={url.data?.variant === "original" ? url.data.url : undefined}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * A video with a still of it, the size of a photo. Without the still it is a plain
 * square with the same play sign: what the press does is the same.
 */
export function AttachmentVideoStill({ attachment, label }: { attachment: AttachmentSummary; label: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const url = useAttachmentUrl(attachment.id, !attachment.quarantined_at);
  const still = url.data?.variant === "preview" ? url.data.url : undefined;
  const { loaded, failed, onLoad, onError } = useThumbnailReveal(still);
  if (isOnHold(attachment, url.error)) return <HeldFile id={attachment.id} name={label} isPhoto className="size-44" />;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("misc.attachmentPlayAria", { name: label })}
        className="relative block size-44 overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {still && !failed && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={still}
            alt=""
            decoding="async"
            onLoad={onLoad}
            onError={onError}
            className={cn("size-full object-cover transition-opacity duration-200 ease-out", loaded ? "opacity-100" : "opacity-0")}
          />
        )}
        <PlaySign className="size-11 p-3" />
      </button>
      {open && (
        <AttachmentViewer
          id={attachment.id}
          kind="video"
          label={label}
          fileName={attachmentFileName(attachment)}
          preview={failed ? undefined : still}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** The square at the start of a video's row: its still, or only the play sign. */
export function VideoRowStill({ src }: { src?: string }) {
  const { failed, onLoad, onError } = useThumbnailReveal(src);
  return (
    <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
      {src && !failed ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" decoding="async" onLoad={onLoad} onError={onError} className="size-full object-cover" />
          <PlaySign className="size-5 p-1" />
        </>
      ) : (
        <Play className="size-4" strokeWidth={1.75} aria-hidden />
      )}
    </span>
  );
}

/** What tells a video's still from a photo. */
export function PlaySign({ className }: { className?: string }) {
  return (
    <span className="absolute inset-0 grid place-items-center">
      <Play className={cn("rounded-full bg-background/90 text-foreground", className)} strokeWidth={1.75} aria-hidden />
    </span>
  );
}
