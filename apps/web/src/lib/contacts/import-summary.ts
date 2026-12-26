import type { Translate } from "@/i18n/provider";
import type { ImportResult } from "@/lib/api/types";

/** "41 added, 3 updated": what an import did, in one line. */
export function importHeadline(result: ImportResult, t: Translate): string {
  const parts = [];
  if (result.imported === 1) parts.push(t("contacts.importAddedOne"));
  if (result.imported > 1) {
    parts.push(t("contacts.importAddedMany", { count: result.imported.toLocaleString(t.locale) }));
  }
  if (result.updated > 0) {
    parts.push(t("contacts.importUpdated", { count: result.updated.toLocaleString(t.locale) }));
  }
  return parts.length > 0 ? parts.join(", ") : t("contacts.importNobody");
}

/** The importer's reason for leaving somebody out, in the reader's words where we know it. */
export function importReason(reason: string, t: Translate): string {
  if (reason === "no phone number" || reason === "invalid phone: (empty)") {
    return t("contacts.reasonNoNumber");
  }
  const number = /^invalid phone: (.+)$/s.exec(reason)?.[1];
  if (number) return t("contacts.reasonBadNumber", { number });
  if (reason.startsWith("duplicate phone in file")) return t("contacts.reasonRepeated");
  return reason;
}

/**
 * #248: the people who were imported and stay blocked. Counted apart from who was left
 * out, because these are in the list. An older server sends none of these fields.
 */
export function stayingOptedOut(result: ImportResult) {
  const rows = result.consent_refusals ?? [];
  // Should the server's count and its rows ever disagree, the larger one is the truth.
  return { count: Math.max(result.consent_refused ?? 0, rows.length), rows };
}
