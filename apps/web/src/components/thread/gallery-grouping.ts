import type { Locale } from "@loonext/shared";

import type { Translate } from "@/i18n/translate";
import type { GalleryItem } from "@/lib/api/types";

/**
 * Client-side view logic for the attachments gallery (§5.2): the Photos | Files
 * split and what a file is called, kept pure so they're unit-testable and the
 * React component stays about rendering.
 */

/** The two category tabs, trimmed to a tradesperson's reality (§5.2). */
export type GalleryTab = "images" | "files";

/** Keep only the items for the active tab. `kind` is the API's own split. */
export function itemsForTab(items: GalleryItem[], tab: GalleryTab): GalleryItem[] {
  const kind = tab === "images" ? "image" : "file";
  return items.filter((item) => item.kind === kind);
}

/** Human file size: "1.2 MB" and "8 KB", or "1,2 Mo" and "8 ko". Tabular-friendly. */
export function formatBytes(bytes: number | null, locale: Locale): string | null {
  if (bytes === null || bytes < 0) return null;
  const french = locale === "fr-CA";
  const oneDecimal = (size: number) => (french ? size.toFixed(1).replace(".", ",") : size.toFixed(1));
  const [b, kilo, mega, giga] = french ? ["o", "ko", "Mo", "Go"] : ["B", "KB", "MB", "GB"];
  if (bytes < 1024) return `${bytes} ${b}`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? oneDecimal(kb) : Math.round(kb)} ${kilo}`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? oneDecimal(mb) : Math.round(mb)} ${mega}`;
  return `${oneDecimal(mb / 1024)} ${giga}`;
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
