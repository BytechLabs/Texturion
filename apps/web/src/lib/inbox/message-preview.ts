import type { MmsMediaKind } from "@loonext/shared";

import type { Translate } from "@/i18n/provider";
import type { ConversationSnippet, MessageDirection } from "@/lib/api/types";
import { attachmentLabel } from "@/lib/attachments/media-label";

/** The newest message of a conversation, as a list row shows it. */
export interface MessagePreview {
  direction: MessageDirection;
  /** The app sent it by itself, so nobody on the crew has answered. */
  automated: boolean;
  body: string;
  hasAttachments: boolean;
  /** Shared kind of the attachments, 'file' when mixed, null when there are none. */
  attachmentKind: MmsMediaKind | null;
  attachmentCount: number;
}

export function previewFromSnippet(snippet: ConversationSnippet): MessagePreview {
  return {
    direction: snippet.direction,
    automated: snippet.automated === true,
    body: snippet.body,
    hasAttachments: snippet.has_attachments,
    attachmentKind: snippet.attachment_kind ?? null,
    // A server that has not shipped the count yet still reports the boolean.
    attachmentCount: snippet.attachment_count ?? (snippet.has_attachments ? 1 : 0),
  };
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
  if (preview.direction !== "outbound") return text;
  return `${t(preview.automated ? "inbox.rowPreviewAutomatic" : "inbox.rowPreviewYou")}${text}`;
}
