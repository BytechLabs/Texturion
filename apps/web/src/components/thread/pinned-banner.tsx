"use client";

import { ChevronDown, ChevronRight, ChevronUp, Pin } from "lucide-react";
import { mmsMediaKind } from "@loonext/shared";

import { useT } from "@/i18n/provider";
import type { Message } from "@/lib/api/types";
import { useLocalStorageFlag } from "@/lib/hooks/use-local-storage-flag";
import { cn } from "@/lib/utils";

/** The one-line label a pinned row shows: the trimmed body, else a media note
 * derived from the first attachment's kind (#189: MMS is not photos-only). */
export function pinnedSnippet(
  message: Pick<Message, "body" | "attachments">,
): string {
  const body = message.body.trim();
  if (body !== "") return body;
  const first = message.attachments?.[0];
  if (!first) return "Attachment";
  switch (mmsMediaKind(first.content_type)) {
    case "image": {
      return "Photo";
    }
    case "audio": {
      return "Audio";
    }
    case "video": {
      return "Video";
    }
    case "contact": {
      return "Contact card";
    }
    case "calendar": {
      return "Calendar invite";
    }
    case "document": {
      return "PDF";
    }
    default: {
      return "Attachment";
    }
  }
}

/** The pinned messages, newest-pin-first (pinned_at desc). Pure — unit-tested. */
export function sortPinned(messages: readonly Message[]): Message[] {
  return messages
    .filter((m) => m.pinned_at !== null)
    .toSorted((a, b) => {
      const at = a.pinned_at ?? "";
      const bt = b.pinned_at ?? "";
      return at < bt ? 1 : (at > bt ? -1 : 0);
    });
}

/**
 * What somebody pinned, said in full words on one line (D241): an address, a
 * gate code. Pressing it goes to the message. With several, the newest shows
 * and the rest open under it, which each conversation remembers.
 */
export function PinnedStack({
  conversationId,
  messages,
  onJump,
}: {
  conversationId: string;
  messages: Message[];
  onJump: (messageId: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useLocalStorageFlag(`jt-pins-open:${conversationId}`, false);
  if (messages.length === 0) return null;
  const multiple = messages.length > 1;
  const Chevron = open ? ChevronUp : ChevronDown;

  return (
    <section aria-label={t("thread.pinnedMessagesAria")} className="shrink-0 border-b border-app-line bg-app-paper">
      <ul className={cn(open && "max-h-40 overflow-y-auto")}>
        {(open ? messages : messages.slice(0, 1)).map((message, index) => (
          <li key={message.id} className="flex items-center">
            <button
              type="button"
              onClick={() => onJump(message.id)}
              aria-label={t("thread.jumpToPinnedAria", { snippet: pinnedSnippet(message) })}
              className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 px-4 text-left text-[14px] text-app-ink transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <Pin className="size-3.5 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{pinnedSnippet(message)}</span>
              {!multiple && <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />}
            </button>
            {multiple && index === 0 && (
              <button
                type="button"
                aria-expanded={open}
                aria-label={open ? t("thread.hidePinned") : t("thread.pinnedCount", { count: messages.length })}
                onClick={() => setOpen(!open)}
                className="grid h-10 w-11 shrink-0 place-items-center text-app-muted transition-colors hover:bg-app-hover hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <Chevron className="size-4" strokeWidth={1.75} aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
