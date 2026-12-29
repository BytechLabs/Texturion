"use client";

import { X, ZoomIn, ZoomOut } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { screenControls } from "@/i18n/marketing/screens";

import { showDialog } from "./show-dialog";
import styles from "./product-screen.module.css";

type Screen = {
  name: string;
  width: number;
  height: number;
  preview: string;
  alt: string;
  locale: MarketingLocale;
  className?: string;
  priority?: boolean;
};

export function ScreenViewer({
  name,
  alt,
  locale,
  className,
  priority,
  width,
  height,
  preview,
}: Screen) {
  // Browsers can reuse a failed decode even after the image is removed.
  // Only an explicit retry gets a new URL, shared by the link and both views.
  const [attempt, setAttempt] = useState(0);
  const file = `/site/screens/${name}.webp`;
  const src = attempt ? `${file}?retry=${attempt}` : file;
  const eager = priority || attempt > 0;
  const words = screenControls[locale];
  const link = useRef<HTMLAnchorElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<"preview" | "failed" | "open" | "waiting">("preview");
  const open = view === "open" || view === "waiting";
  const failed = view === "failed";
  const [zoom, setZoom] = useState<{ width: number; x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const viewer = dialog.current;
    if (!open || !viewer) return;
    const close = showDialog(viewer, link.current, () => setView("preview"));
    // A slow full-size image still shows the small preview underneath.
    // Explain the blur only if someone has been waiting to inspect it.
    const image = viewer.querySelector("img");
    const hint = image && !image.complete
      ? window.setTimeout(() => {
          if (!image.complete) setView("waiting");
        }, 750)
      : undefined;
    return () => {
      window.clearTimeout(hint);
      close();
    };
  }, [open]);

  function failedToLoad() {
    setView("failed");
  }

  // Keep the inspected detail in view when switching from fit to full size.
  useLayoutEffect(() => {
    const viewport = dialog.current;
    if (!viewport || !zoom) return;
    viewport.scrollLeft = zoom.x * (viewport.scrollWidth - viewport.clientWidth);
    viewport.scrollTop = zoom.y * (viewport.scrollHeight - viewport.clientHeight);
  }, [zoom]);

  return (
    <>
      <a
        ref={link}
        className={`${styles.preview} ${className ?? ""}`}
        href={src}
        data-screen={name}
        data-portrait={height > width * 1.8 ? "" : undefined}
        aria-haspopup={failed ? undefined : "dialog"}
        data-failed={failed ? "" : undefined}
        onClick={(event) => {
          if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          if (failed) {
            setAttempt((previous) => previous + 1);
            setView("preview");
            return;
          }
          setZoom(null);
          setView("open");
        }}
      >
        {!failed && <span className="sr-only">{words.view} </span>}
        <span
          className={styles.frame}
          data-defer={eager ? undefined : ""}
          style={{
            aspectRatio: `${width}/${height}`,
            backgroundImage: failed ? undefined : `url("data:image/webp;base64,${preview}")`,
          }}
        >
          {failed ? (
            <span className={styles.recover}>
              <span>{alt}</span>
              <strong>{words.retry}</strong>
            </span>
          ) : (
            // Use the encoded source directly. Next Image with onError would
            // reassign src on mount, retrying a failed request before the user asks.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              ref={(image) => {
                // An eager request can fail before hydration attaches onError.
                if (image?.complete && !image.naturalWidth && image.currentSrc) {
                  void image.decode().catch(() => {
                    if (image.isConnected && !image.naturalWidth) failedToLoad();
                  });
                }
              }}
              src={src}
              alt={alt}
              width={width}
              height={height}
              loading={eager ? "eager" : "lazy"}
              fetchPriority={eager ? "high" : "low"}
              decoding="async"
              onError={failedToLoad}
            />
          )}
        </span>
      </a>
      {open && (
        <dialog
          ref={dialog}
          className={styles.viewer}
          aria-label={alt}
          onCancel={() => setView("preview")}
        >
          <button
            type="button"
            aria-label={words.close}
            className={styles.close}
            onClick={() => setView("preview")}
          >
            <X size={24} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.image}
            style={{
              width: zoom?.width ?? `min(${width}px, calc((100dvh - 5rem) * ${width / height}))`,
              aspectRatio: `${width}/${height}`,
            }}
            data-zoom={Boolean(zoom)}
            aria-label={zoom ? words.fit : words.zoom}
            onClick={(event) => {
              if (zoom) {
                setZoom(null);
                return;
              }
              const box = event.currentTarget.getBoundingClientRect();
              const pointed = event.detail && event.target instanceof HTMLImageElement;
              setZoom({
                width: Math.max(width, Math.round(box.width * 1.65)),
                x: pointed ? (event.clientX - box.left) / box.width : 0.5,
                y: pointed ? (event.clientY - box.top) / box.height : 0.5,
              });
            }}
          >
            <span className={styles.scale} aria-hidden>
              {zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
              {zoom ? words.fit : words.zoom}
            </span>
            {/* Share the exact lossless URL with the in-page preview and link. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={alt}
              width={width}
              height={height}
              style={{ backgroundImage: `url("data:image/webp;base64,${preview}")` }}
              onLoad={() => setView((current) => current === "waiting" ? "open" : current)}
              onError={failedToLoad}
            />
          </button>
          <span className={styles.waiting} role="status">
            {view === "waiting" ? words.loading : null}
          </span>
        </dialog>
      )}
    </>
  );
}
