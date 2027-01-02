import type { MmsMediaKind } from "@loonext/shared";

import type { Translate } from "@/i18n/provider";
import type { ConversationSnippet, MessageDirection } from "@/lib/api/types";
import { attachmentLabel } from "@/lib/attachments/media-label";
import { firstName } from "@/lib/format/first-name";

/** The newest message of a conversation, as a list row shows it. */
export interface MessagePreview {
  direction: MessageDirection;
  /** The app sent it by itself, so nobody on the crew has answered. */
  automated: boolean;
  /** The colleague who texted, empty without a name. Null when it was the reader. */
  sender: string | null;
  body: string;
  hasAttachments: boolean;
  /** Shared kind of the attachments, 'file' when mixed, null when there are none. */
  attachmentKind: MmsMediaKind | null;
  attachmentCount: number;
}

export function previewFromSnippet(snippet: ConversationSnippet, sender = snippet.sent_by_name ?? null): MessagePreview {
  return {
    direction: snippet.direction,
    automated: snippet.automated === true,
    sender,
    body: snippet.body,
    hasAttachments: snippet.has_attachments,
    attachmentKind: snippet.attachment_kind ?? null,
    // A server that has not shipped the count yet still reports the boolean.
    attachmentCount: snippet.attachment_count ?? (snippet.has_attachments ? 1 : 0),
  };
}

function saidBy({ automated, sender }: MessagePreview, t: Translate): string {
  if (automated) return t("inbox.rowPreviewAutomatic");
  return sender === null
    ? t("inbox.rowPreviewYou")
    : t("inbox.rowPreviewColleague", { name: firstName(sender) ?? t("inbox.teammateFallback") });
}

/** What was said, after who on our side said it. Empty when there is nothing to show. */
export function previewLine(preview: MessagePreview, t: Translate): string {
  // A message with no words is named by what it carries: a voice message is
  // not a "Photo" (founder report).
  const text =
    preview.body.trim() ||
    (preview.hasAttachments
      ? attachmentLabel(preview.attachmentKind, preview.attachmentCount, t)
      : "");
  return preview.direction === "outbound" ? `${saidBy(preview, t)}${text}` : text;
}
