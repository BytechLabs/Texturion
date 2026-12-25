"use client";

import { Download, FileText, ImageOff, Images, Play } from "lucide-react";
import { useMemo, useState } from "react";
import { mmsMediaKind } from "@loonext/shared";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { attachmentDownloadUrl, attachmentFileName } from "@/lib/attachments/download";
import { useT } from "@/i18n/provider";
import { useAttachmentGallery } from "@/lib/api/gallery";
import type { GalleryScope } from "@/lib/api/gallery";
import { flattenPages } from "@/lib/api/pagination";
import type { GalleryItem } from "@/lib/api/types";
import { Timestamp } from "@/components/ui/timestamp";
import { formatTimestamp } from "@/lib/format/time";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";

import { fileLabel, formatBytes, groupByDate, itemsForTab, sourceLabel } from './gallery-grouping';
import type { GalleryTab } from './gallery-grouping';
import { AttachmentViewer } from "./attachment-viewer";

/**
 * The attachments gallery (§5.2 — Telegram "Shared Media" trimmed to a
 * tradesperson's reality). One surface, one entry point (the thread-header
 * overflow); the context panel only links here. Consumes the two-arm union
 * the attachments route (message + note + task media, each item arriving
 * pre-signed) of one conversation, or of a customer, with Images | Files category tabs, calm date
 * grouping, blur-up thumbnails, and the signed-URL lightbox / download.
 */
export function AttachmentsGallery({
  scope,
  open,
  onOpenChange,
  contactName,
}: {
  scope: GalleryScope;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactName: string;
}) {
  const t = useT();
  // Only fetch once the gallery is opened (one page of freshly-signed URLs).
  const gallery = useAttachmentGallery(scope, open);
  const items = useMemo(() => flattenPages(gallery.data), [gallery.data]);

  const [tab, setTab] = useState<GalleryTab>("images");
  const [lightbox, setLightbox] = useState<GalleryItem | null>(null);

  const imageCount = useMemo(
    () => items.filter((i) => i.kind === "image").length,
    [items],
  );
  const fileCount = items.length - imageCount;

  const tabItems = useMemo(() => itemsForTab(items, tab), [items, tab]);
  const groups = useMemo(() => groupByDate(tabItems, undefined, t), [tabItems, t]);

  const hasNext = gallery.hasNextPage ?? false;

  let panel;
  if (gallery.isPending) {
    panel = <GallerySkeleton />;
  } else if (gallery.isError) {
    panel = <LoadError
      variant="fill"
      message={t("thread.galleryLoadFailed")}
      onRetry={() => void gallery.refetch()}
    />;
  } else if (tabItems.length === 0 && !hasNext) {
    // Only truly empty once there are no more pages to load. With
    // items still unfetched (hasNext), fall through so the "Load more"
    // button shows instead of a false "nothing shared" on this tab.
    panel = <GalleryEmpty tab={tab} />;
  } else {
    panel = (
      <div className="space-y-6">
        {groups.map((group) => (
          <section key={group.label} className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              {group.label}
            </h3>
            {tab === "images" ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {group.items.map((item) => (
                  <GalleryThumb
                    key={item.id}
                    item={item}
                    onOpen={() => setLightbox(item)}
                  />
                ))}
              </div>
            ) : (
              <ul className="space-y-1">
                {group.items.map((item) => (
                  <GalleryFileRow key={item.id} item={item} onOpen={() => setLightbox(item)} />
                ))}
              </ul>
            )}
          </section>
        ))}

        {hasNext && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => void gallery.fetchNextPage()}
              disabled={gallery.isFetchingNextPage}
              className="rounded-md px-3 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground disabled:opacity-60"
            >
              {gallery.isFetchingNextPage
                ? t("thread.loadingMore")
                : t("thread.loadMore")}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as GalleryTab)}
            className="min-h-0 flex-1 gap-0"
          >
            <div className="border-b border-border px-5 pt-5 pb-3">
              <DialogTitle className="text-base font-semibold">
                {t("thread.attachments")}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t("thread.galleryDescription", { name: contactName })}
              </DialogDescription>

              <TabsList className="mt-3">
                <TabsTrigger value="images">
                  {t("thread.tabImages")}
                  {imageCount > 0 && (
                    <span className="ml-1 tabular-nums text-muted-foreground">
                      {imageCount}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="files">
                  {t("thread.tabFiles")}
                  {fileCount > 0 && (
                    <span className="ml-1 tabular-nums text-muted-foreground">
                      {fileCount}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>

            {(["images", "files"] as const).map((category) => (
              <TabsContent
                key={category}
                value={category}
                className="min-h-0 overflow-y-auto bg-stone-50 px-5 py-4 dark:bg-stone-950/40"
              >
                {tab === category && panel}
              </TabsContent>
            ))}
          </Tabs>
        </DialogContent>
      </Dialog>

      {lightbox && (
        <GalleryItemViewer item={lightbox} onClose={() => setLightbox(null)} />
      )}
    </>
  );
}

/** A photo or video from a gallery, opened large. */
export function GalleryItemViewer({
  item,
  onClose,
}: {
  item: GalleryItem;
  onClose: () => void;
}) {
  const t = useT();
  const image = item.kind === "image";
  return (
    <AttachmentViewer
      id={item.id}
      kind={image ? "image" : "video"}
      label={fileLabel(item, t)}
      fileName={attachmentFileName(item)}
      preview={image ? item.url : undefined}
      onClose={onClose}
    />
  );
}

/** A blur-up image thumbnail with its origin tag; click → lightbox. */
export function GalleryThumb({
  item,
  onOpen,
}: {
  item: GalleryItem;
  onOpen: () => void;
}) {
  const t = useT();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = fileLabel(item, t);
  const captured = formatTimestamp(item.created_at, { style: "long", t });

  if (failed) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <ImageOff className="size-5" strokeWidth={1.75} aria-hidden />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!loaded}
      aria-label={t("thread.openGalleryPhotoAria", { when: captured })}
      className="group relative block aspect-square overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {!loaded && (
        <span aria-hidden className="absolute inset-0 animate-pulse bg-muted" />
      )}
      {/* Signed Supabase Storage URL; next/image is unoptimized on this deploy
          target and the URL is short-lived — plain img (matches AttachmentImage). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={item.url}
        alt={label}
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={cn(
          "size-full object-cover transition-[opacity,filter] duration-200 ease-out",
          loaded ? "opacity-100 blur-0" : "opacity-0 blur-sm",
        )}
      />
      <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
        {sourceLabel(item.source, t)}
      </span>
    </button>
  );
}

/** A file row (name, origin, size, date) with a signed-URL download. */
export function GalleryFileRow({ item, onOpen }: { item: GalleryItem; onOpen: () => void }) {
  const t = useT();
  const size = formatBytes(item.size_bytes);
  const video = mmsMediaKind(item.content_type) === "video";
  const label = fileLabel(item, t);
  const className = "flex w-full items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover";
  const inner = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <FileText className="size-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{label}</span>
        <span className="block text-[11px] tabular-nums text-muted-foreground">
          {sourceLabel(item.source, t)}
          {size ? `, ${size}` : ""},{" "}
          <Timestamp at={item.created_at} style="short" />
        </span>
      </span>
      {video ? (
        <Play className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      ) : (
        <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      )}
    </>
  );
  return (
    <li>
      {video ? (
        <button type="button" className={className} onClick={onOpen}>{inner}</button>
      ) : (
        <a className={className} href={attachmentDownloadUrl(item.url, attachmentFileName(item))}>
          {inner}
        </a>
      )}
    </li>
  );
}

function GalleryEmpty({ tab }: { tab: GalleryTab }) {
  const t = useT();
  return (
    <EmptyState
      size="panel"
      icon={<Images strokeWidth={1.75} />}
      title={tab === "images" ? t("thread.noPhotosYet") : t("thread.noFilesYet")}
    />
  );
}

function GallerySkeleton() {
  return (
    <div aria-hidden className="space-y-4">
      <Skeleton className="h-3 w-16" />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {Array.from({ length: 8 }, (_, slot) => slot).map((slot) => (
          <Skeleton key={slot} className="aspect-square rounded-lg" />
        ))}
      </div>
    </div>
  );
}

/**
 * The context panel's "View all attachments (N)" preview row (§1.5): up to a few
 * recent thumbnails plus a quiet count, opening the single gallery surface. Not a
 * second gallery — one entry point, one surface. Fetches lazily (only when the
 * panel is open) and renders nothing while empty so the panel stays calm.
 */
/**
 * One clump tile (#6): a rounded thumbnail for an image, or a filetype glyph
 * for a file / an image whose signed URL failed to load. An optional "+N"
 * scrim rides the last visible tile when more attachments exist beyond the
 * four shown. Decorative — the whole clump is one button, so tiles are hidden
 * from assistive tech.
 */
function ClumpTile({
  item,
  overflowLabel,
}: {
  item: GalleryItem;
  overflowLabel?: string;
}) {
  const [failed, setFailed] = useState(false);
  const isFile = item.kind !== "image" || failed;
  return (
    <span className="relative aspect-square overflow-hidden rounded-[10px] border border-app-line bg-app-line-soft">
      {isFile ? (
        <span className="flex size-full items-center justify-center text-app-muted">
          <FileText className="size-5" strokeWidth={1.5} aria-hidden />
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.url}
          alt=""
          aria-hidden
          loading="lazy"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      )}
      {overflowLabel && (
        <span
          aria-hidden
          // black/55, not app-ink/55: this scrim sits over a photo thumbnail
          // with hardcoded white text, and --app-ink is NEAR-WHITE in dark —
          // white-on-white. A dark scrim over imagery is correct in both themes.
          className="absolute inset-0 flex items-center justify-center bg-black/55 text-[13px] font-semibold text-white"
        >
          {overflowLabel}
        </span>
      )}
    </span>
  );
}

/**
 * §1.5 / #6: the attachments "clump" — a titled context-panel card showing up
 * to four recent attachment thumbnails (any kind — images AND files, unlike
 * the old images-only preview row) in a calm iMessage-style grid. The whole
 * card is ONE button that opens the single gallery surface (§5.2 — one entry
 * point; this never duplicates the gallery). Renders nothing while
 * empty/loading/errored so the panel stays quiet.
 */
export function AttachmentsClump({
  conversationId,
  onOpenGallery,
  enabled = true,
}: {
  conversationId: string;
  onOpenGallery: () => void;
  enabled?: boolean;
}) {
  const t = useT();
  const gallery = useAttachmentGallery({ conversationId }, enabled);
  const items = useMemo(() => flattenPages(gallery.data), [gallery.data]);
  const hasMore = gallery.hasNextPage ?? false;

  if (gallery.isPending || gallery.isError || items.length === 0) return null;

  // Honest counts: the header shows the total loaded so far ("+" when more
  // pages remain); the last tile's "+N" is the DIFFERENT, narrower fact —
  // how many are hidden beyond the four shown — so the two are allowed to
  // read differently (they answer different questions).
  const countLabel = `${items.length}${hasMore ? "+" : ""}`;
  const shown = items.slice(0, 4);
  const hiddenBeyondShown = items.length - shown.length;
  const overflowLabel =
    hiddenBeyondShown > 0
      ? `+${hiddenBeyondShown}${hasMore ? "+" : ""}`
      : undefined;

  return (
    <button
      type="button"
      onClick={onOpenGallery}
      aria-label={t("thread.viewAllAttachmentsAria", { count: countLabel })}
      className="block w-full rounded-app-card border border-app-line bg-app-paper p-3.5 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-app-ink">
          <Images
            className="size-3.5 text-app-muted"
            strokeWidth={1.75}
            aria-hidden
          />
          {t("thread.attachments")}
        </h3>
        <span className="tabular-nums text-[12px] text-app-muted">
          {countLabel}
        </span>
      </div>
      <div aria-hidden className="grid grid-cols-4 gap-1.5">
        {shown.map((item, i) => (
          <ClumpTile
            key={item.id}
            item={item}
            overflowLabel={i === shown.length - 1 ? overflowLabel : undefined}
          />
        ))}
      </div>
    </button>
  );
}
