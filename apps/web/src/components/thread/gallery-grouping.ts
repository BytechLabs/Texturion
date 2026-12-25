import type { Translate } from "@/i18n/translate";
import type { GalleryItem, GallerySource } from "@/lib/api/types";

import { dayDividerLabel } from "./clusters";

/**
 * Client-side view logic for the attachments gallery (§5.2): the Images | Files
 * split and the date grouping, kept pure so they're unit-testable and the React
 * component stays about rendering.
 */

/** The two category tabs, trimmed to a tradesperson's reality (§5.2). */
export type GalleryTab = "images" | "files";

/** Keep only the items for the active tab. `kind` is the API's own split. */
export function itemsForTab(items: GalleryItem[], tab: GalleryTab): GalleryItem[] {
  const kind = tab === "images" ? "image" : "file";
  return items.filter((item) => item.kind === kind);
}

/** Origin `source` → the display tag shown on a thumbnail (UI layer only). */
export function sourceLabel(source: GallerySource, t: Translate): string {
  switch (source) {
    case "mms": {
      return t("thread.gallerySourceText");
    }
    case "note": {
      return t("thread.gallerySourceNote");
    }
    case "task": {
      return t("thread.task");
    }
  }
}

/**
 * A date-group heading: "Today", "Yesterday", "July 2" (same year), or
 * "July 2, 2025" (older) — the calm date grouping from §5.2. The gallery is
 * already sorted (created_at, id) DESC by the API, so consecutive items with the
 * same heading form one contiguous group.
 */
export function dateGroupLabel(iso: string, now: Date = new Date(), t?: Translate): string {
  return dayDividerLabel(new Date(iso), now, t, "long");
}

export interface GalleryDateGroup {
  label: string;
  items: GalleryItem[];
}

/**
 * Fold a (already DESC-sorted) item list into contiguous date groups. Preserves
 * order; never re-sorts (the API owns the sort, §5.2 / conversations-gallery).
 */
export function groupByDate(
  items: GalleryItem[],
  now: Date = new Date(),
  t?: Translate,
): GalleryDateGroup[] {
  const groups: GalleryDateGroup[] = [];
  for (const item of items) {
    const label = dateGroupLabel(item.created_at, now, t);
    const last = groups[groups.length - 1];
    if (last?.label === label) {
      last.items.push(item);
    } else {
      groups.push({ label, items: [item] });
    }
  }
  return groups;
}

/** Human file size ("1.2 MB", "8 KB"). Tabular-friendly. */
export function formatBytes(bytes: number | null): string | null {
  if (bytes === null || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

/**
 * A readable file label for the Files list / download link: the stored file
 * name when present, else a plain fallback derived from the content type.
 */
export function fileLabel(item: GalleryItem, t: Translate): string {
  if (item.file_name && item.file_name.trim() !== "") return item.file_name;
  if (item.kind === "image") return t("thread.mediaPhoto");
  if (item.content_type?.startsWith("video/")) return t("thread.mediaVideo");
  const type = item.content_type?.split("/")[1]?.toUpperCase();
  return type ? t("thread.fileOfType", { type }) : t("thread.mediaFile");
}
