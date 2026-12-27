"use client";

import { Paperclip, X } from "lucide-react";
import { useEffect, useState } from "react";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/** One file staged in a composer, waiting for the note to be created (D28). */
export interface StagedFile {
  id: string;
  file: File;
}

/** The photo itself, from this device. Nothing is uploaded for it. */
function Thumbnail({ file, name, onUnreadable }: { file: File; name: string; onUnreadable: () => void }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} onError={onUnreadable} className="size-14 rounded-md border border-app-note-ink/20 object-cover" />
  );
}

/**
 * The files picked for a note, above its box: photos as they look, as in a
 * text, and other files by name. They upload only after the note saves, so
 * removing one is free.
 */
export function StagedFileChips({
  files,
  onRemove,
  onMarkUp,
  className,
}: {
  files: StagedFile[];
  onRemove: (id: string) => void;
  /** #294: a press on a photo opens it to draw on. */
  onMarkUp?: (id: string) => void;
  className?: string;
}) {
  const t = useT();
  // Not every browser can show every photo, such as an iPhone's own kind.
  const [unreadable, setUnreadable] = useState<readonly File[]>([]);
  if (files.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {files.map(({ id, file }) => {
        const name = file.name || t("thread.stagedFileFallbackName");
        const isPhoto = file.type.startsWith("image/") && !unreadable.includes(file);
        const onUnreadable = () => setUnreadable((before) => [...before, file]);
        return (
          <span
            key={id}
            className={cn(
              "relative",
              !isPhoto && "flex min-w-0 items-center gap-1.5 rounded-full border border-app-amber-line bg-app-amber-bg py-0.5 pl-2.5 pr-1 text-xs text-app-amber-ink",
            )}
          >
            {isPhoto && !onMarkUp && <Thumbnail file={file} name={name} onUnreadable={onUnreadable} />}
            {isPhoto && onMarkUp && (
              <button
                type="button"
                onClick={() => onMarkUp(id)}
                aria-label={t("thread.stagedFileMarkUpAria", { name })}
                className="block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Thumbnail file={file} name="" onUnreadable={onUnreadable} />
              </button>
            )}
            {!isPhoto && (
              <>
                <Paperclip className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="max-w-40 truncate">{name}</span>
              </>
            )}
            <button
              type="button"
              onClick={() => onRemove(id)}
              aria-label={t("thread.stagedFileRemoveAria", { name })}
              className={cn(
                "tap-target flex size-5 shrink-0 items-center justify-center rounded-full",
                isPhoto
                  ? "absolute -right-1.5 -top-1.5 border border-border bg-background text-foreground hover:bg-secondary"
                  : "text-app-amber-ink/80 transition-colors duration-150 ease-out hover:bg-app-amber-line/60 hover:text-app-amber-ink",
              )}
            >
              <X className="size-3" strokeWidth={1.75} />
            </button>
          </span>
        );
      })}
    </div>
  );
}
