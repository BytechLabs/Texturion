import type { MmsMediaKind } from "@loonext/shared";

import type { MessageKey, Translate } from "@/i18n/translate";

const LABELS: Record<MmsMediaKind, readonly [one: MessageKey, many: MessageKey]> = {
  image: ["domain.attachmentImageOne", "domain.attachmentImageMany"],
  audio: ["domain.attachmentAudioOne", "domain.attachmentAudioMany"],
  video: ["domain.attachmentVideoOne", "domain.attachmentVideoMany"],
  contact: ["domain.attachmentContactOne", "domain.attachmentContactMany"],
  calendar: ["domain.attachmentCalendarOne", "domain.attachmentCalendarMany"],
  document: ["domain.attachmentDocumentOne", "domain.attachmentDocumentMany"],
  text: ["domain.attachmentTextOne", "domain.attachmentTextMany"],
  file: ["domain.attachmentFileOne", "domain.attachmentFileMany"],
};

/**
 * What to call an attachment in a one-line preview.
 *
 * Founder report (live device): a customer's voice message showed in the inbox
 * as "Photo". Every client was guessing a noun from a bare `has_attachments`
 * boolean. The list now reads the kind from the server
 * (api_list_conversations → last_message.attachment_kind), and this is the one
 * place that turns a kind + count into words, so the inbox can never again call
 * a voice message a photo.
 */
export function attachmentLabel(
  kind: MmsMediaKind | null,
  count: number,
  t: Translate,
): string {
  // Unknown kind, or a message carrying a MIXED set: the honest noun.
  const [one, many] = LABELS[kind ?? "file"];
  return count > 1 ? t(many, { count: String(count) }) : t(one);
}

/**
 * The single kind shared by every attachment on a message, or null when they
 * disagree (a mixed set gets the neutral "attachments" wording). Mirrors the
 * SQL in migration 20260724080000 so a row rendered from the local thread cache
 * reads exactly like the same row rendered from the server snippet.
 */
export function sharedMediaKind(
  kinds: readonly MmsMediaKind[],
): MmsMediaKind | null {
  if (kinds.length === 0) return null;
  const [first] = kinds;
  return kinds.every((kind) => kind === first) ? first : null;
}
