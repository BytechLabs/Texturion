import type { ContactFieldFilter } from "./contacts";
import type { ApiRequest, RequestOptions } from "./core";

/**
 * A CSV the server makes at once. Read as bytes, never `.text()`, which drops the mark that
 * tells Excel the file is UTF-8.
 */
export async function fetchCsv(
  request: ApiRequest,
  path: string,
  options: Pick<RequestOptions, "companyId" | "searchParams">,
  nameless: string,
): Promise<{ blob: Blob; filename: string }> {
  const response = await request<Response>(path, { ...options, isFile: true });
  const blob = new Blob([await response.arrayBuffer()], { type: "text/csv;charset=utf-8" });
  const name = /filename="?([^"]+)"?/i.exec(response.headers.get("Content-Disposition") ?? "");
  return { blob, filename: name?.[1]?.trim() || nameless };
}

/** The contacts the list shows, only those with one tag, or the ones that were picked. */
export const fetchContactsExport = (
  request: ApiRequest,
  companyId: string,
  { q, tagId, field, ids }: { q: string; tagId?: string; field?: ContactFieldFilter; ids?: string[] },
) =>
  fetchCsv(request, "/v1/contacts/export", {
    companyId,
    searchParams: {
      q: q.trim() || undefined,
      tag_id: tagId || undefined,
      field: field?.key,
      value: field?.value,
      ids: ids?.join(",") || undefined,
    },
  }, "contacts.csv");

/** Trigger a browser download of a Blob (no-op outside the browser). */
/**
 * A CSV the browser will hand to a spreadsheet, with the byte-order mark. #587.
 *
 * Excel on Windows opens a BOM-less CSV in the system ANSI codepage rather than
 * UTF-8, so `Zoë Fournier` arrives as `ZoÃ« Fournier`. The API decides this once
 * in `routes/core/csv.ts`; this is the same decision for the CSVs the browser
 * builds itself, which the server never sees.
 *
 * ONLY FOR DOWNLOADS. A CSV assembled to be POSTed back to our own import
 * endpoint — the phone-picker door — deliberately does not come through here:
 * our parser strips the mark anyway, and adding one to a payload no human opens
 * would be cargo cult.
 */
export function csvDownloadBlob(csv: string): Blob {
  // The mark as a character, not bytes: `Blob` encodes its string parts as
  // UTF-8 and does not strip a leading U+FEFF (measured, same as the Worker's
  // Response). Stripping first keeps it idempotent if a caller ever hands over
  // text that already carries one.
  const body = csv.startsWith("﻿") ? csv.slice(1) : csv;
  return new Blob(["﻿", body], { type: "text/csv;charset=utf-8" });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined") return;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
