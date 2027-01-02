"use client";

import { memo, useEffect, useRef, useSyncExternalStore } from "react";
import {
  AlarmClock,
  BellOff,
  Clock,
  Lock,
  Paperclip,
  Pin,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";

import { avatarInitials, isFlaggedUrgent, mmsMediaKind, URGENT_BADGE_LABEL } from '@loonext/shared';
import { attachmentLabel, sharedMediaKind } from "@/lib/attachments/media-label";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { rowText } from "@/lib/api/cache";
import type { ThreadData } from "@/lib/api/cache";
import { keys } from "@/lib/api/keys";
import { useHasTeammates } from "@/lib/api/team";
import type {
  ConversationDetail,
  ConversationListItem,
  ConversationSnippet,
  Tag,
} from "@/lib/api/types";
import { useSendingKeys } from "@/lib/api/messages";
import { useCachedQuery } from "@/lib/api/use-cached-query";
import { useCompanyId } from "@/lib/company/provider";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { formatAbsoluteDateTime } from "@/lib/format/time";
import { previewFromSnippet, previewLine } from "@/lib/inbox/message-preview";
import type { MessagePreview } from "@/lib/inbox/message-preview";
import { inboxHref } from "@/lib/inbox/thread-href";
import { lastUnsent, watchUnsentTexts } from "@/lib/messaging/composer-drafts";
import { trackThreadLinkFocus, useInboxFocus } from "@/lib/inbox/navigation-focus";
import { BlockedBadge, OptedOutBadge } from "@/components/blocked/blocked-badge";
import { useBlockedNumber } from "@/components/blocked/block-number";
import { RecordContextMenu } from "@/components/ui/record-menu";
import { PICKED_ROW_CLASS } from "@/components/ui/selection-bar";
import { dayInZone } from "@/components/tasks/day-keys";
import { formatWhen } from "@/components/tasks/task-when";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Timestamp } from "@/components/ui/timestamp";
import { cn } from "@/lib/utils";

import { isSnoozed } from "@/lib/api/filters";
import { useConversationActions } from "../thread/conversation-actions";
import { deferralReturnLabel } from "../thread/snooze-menu";

import { avatarColorClass } from "../shell/avatar-color";
import { MemberAvatar, useMemberNames } from "./member-avatar";

/**
 * The G4 snippet source for a row. GET /v1/conversations rows embed
 * `last_message` (routes/conversations.ts — read, not guessed), so every row
 * has its snippet on a cold load. The thread/detail caches — seeded by opening
 * a thread, by sends, and by realtime `message.created` refetches — override
 * it whenever they hold something newer (a just-sent message lands in the
 * thread cache before any list refetch).
 */
function useSnippet(conversation: ConversationListItem): MessagePreview | null {
  const companyId = useCompanyId();
  const thread = useCachedQuery<ThreadData>(keys.thread(companyId, conversation.id));
  const detail = useCachedQuery<ConversationDetail>(keys.conversations.detail(companyId, conversation.id));
  const cached =
    rowText(thread?.pages[0]?.data ?? []) ?? rowText(detail?.messages.data ?? []) ?? null;
  const row: ConversationSnippet | null = conversation.last_message;

  // Caches win ties (they carry live delivery state); the row wins when the
  // list refetched ahead of a never-opened thread.
  if (
    cached &&
    (!row || Date.parse(cached.created_at) >= Date.parse(row.created_at))
  ) {
    // The cached message carries the attachments themselves, so the kind is
    // derived the same way the server derives it for the snippet.
    const kinds = (cached.attachments ?? []).map((a) =>
      mmsMediaKind(a.content_type),
    );
    return {
      direction: cached.direction,
      automated: cached.automated === true,
      body: cached.body,
      hasAttachments: kinds.length > 0,
      attachmentKind: kinds.length > 0 ? (sharedMediaKind(kinds) ?? "file") : null,
      attachmentCount: kinds.length,
    };
  }
  return row ? previewFromSnippet(row) : null;
}

/** "Scheduled: tomorrow 8 AM" on a conversation whose first text is still waiting. */
function firstTextLabel({ first_text_at }: ConversationListItem, t: Translate): string | null {
  const at = new Date(first_text_at ?? "");
  if (!first_text_at || Number.isNaN(at.getTime())) return null;
  const when = formatWhen({ day: dayInZone(at), at: first_text_at, booked: false }, { now: new Date() }, t, { signed: false });
  return t("inbox.rowScheduledFor", { when });
}

export function TagChip({ tag }: { tag: Tag }) {
  return (
    <span
      className="max-w-full truncate rounded-full bg-app-line-soft px-2 py-0.5 text-[11px] font-medium leading-tight text-app-muted"
    >
      {tag.name}
    </span>
  );
}

// Memoized: the virtualized inbox list re-renders on every scroll + #11 FLIP
// animation, but each cached `conversation` object + the boolean props are
// referentially stable, so a shallow compare skips re-rendering every row.
export const ConversationRow = memo(ConversationRowView);

function ConversationRowView({
  compact = false,
  conversation,
  active,
  picked = false,
  cursor = false,
  spamView,
  listQuery = "",
  onPick,
}: {
  compact?: boolean;
  conversation: ConversationListItem;
  active: boolean;
  picked?: boolean;
  /** #694: the keyboard cursor (j/k) is on this row. */
  cursor?: boolean;
  spamView: boolean;
  listQuery?: string;
  /** Set while picking, when a press anywhere on the row picks it. */
  onPick?: (id: string) => void;
}) {
  const t = useT();
  const focus = useInboxFocus();
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!focus || !link.current || active || window.location.pathname !== "/inbox") return;
    if (link.current.closest('[aria-hidden="true"]')) return;
    const request = focus.current;
    if (request?.conversationId !== conversation.id || request.headingPending || request.searchResultId) return;
    focus.current = null;
    link.current.focus({ preventScroll: true });
  }, [active, conversation.id, focus]);
  const memberNames = useMemberNames();
  const snippet = useSnippet(conversation);
  const href = inboxHref({ conversationId: conversation.id, listQuery });
  // #712: the conversation's one action list, shared with the thread header's ⋯.
  const { actions, dialogs } = useConversationActions({
    conversation,
    openHref: href,
  });
  const {unread} = conversation;
  const pinned = conversation.pinned_at !== null;
  // #694: THIS member muted the thread. It still counts as unread; it only
  // stops making noise, so the mark sits beside the time rather than replacing
  // the unread dot.
  const muted = conversation.muted === true;
  // #414: flagged until the crew closes the thread. The rule and the reasoning
  // moved to packages/shared/src/emergency-flag.ts (#565) when the thread header
  // became the sixth place asking it.
  const emergency = isFlaggedUrgent(conversation);
  const blocked = useBlockedNumber(conversation.contact.phone_e164).blocked !== undefined;
  const hasTeammates = useHasTeammates();
  const assigneeName = hasTeammates && conversation.assigned_user_id
    ? memberNames.get(conversation.assigned_user_id)
    : undefined;

  const name = contactDisplayName(conversation.contact);
  const tags = compact ? [] : conversation.tags.slice(0, 2);
  const visibleAssignee = compact ? undefined : assigneeName;
  // #293: only in the Snoozed view does this row exist at all — but it also
  // survives a mid-session return, and a row that came back with no explanation
  // is the thing that makes people stop trusting the list.
  const snoozedUntil = isSnoozed(conversation)
    ? (conversation.snoozed_until ?? null)
    : null;

  // What this person sent from here and the server never got.
  const sendingKeys = useSendingKeys(conversation.id);
  const unsent = useSyncExternalStore(watchUnsentTexts, () => lastUnsent(conversation.id, sendingKeys)?.body ?? null, () => null);
  const unsentIsNote = useSyncExternalStore(watchUnsentTexts, () => Boolean(lastUnsent(conversation.id, sendingKeys)?.note), () => false);
  const previewText = unsent ?? (snippet
    ? previewLine(snippet, t)
    : firstTextLabel(conversation, t) ?? (conversation.contact.name
      ? formatPhone(conversation.contact.phone_e164)
      : ""));
  // With a caption, the preview shows the text and the clip icon carries the
  // media — so the attachment has to be spelled out for screen readers, which
  // never see the icon.
  const attachmentNote =
    unsent === null && snippet?.hasAttachments && snippet.body.trim() !== ""
      ? t("inbox.rowAriaWithAttachment", {
          label: attachmentLabel(
            snippet.attachmentKind,
            snippet.attachmentCount,
            t,
          ).toLowerCase(),
        })
      : "";

  const tagNames = conversation.tags.map((tag) => tag.name).join(", ");
  const hasFailedText = Boolean(conversation.last_outbound_failed_at);
  // In front of the words only when they are the ones that failed. Beside the
  // customer's own words it would read as theirs.
  const notDelivered = hasFailedText && snippet?.direction === "outbound" ? t("inbox.rowNotDelivered") : null;
  const earlierNotDelivered = hasFailedText && !notDelivered && unsent === null ? t("inbox.rowTextNotDelivered") : null;
  const isSending = sendingKeys.length > 0;
  const unsentState = unsentIsNote
    ? t(isSending ? "common.saving" : "thread.noteNotSaved")
    : t(isSending ? "thread.deliverySending" : "thread.outboxNotSent");
  const deliveryFailure = unsent === null ? notDelivered : unsentState;
  const isNote = unsent === null ? snippet?.direction === "note" : unsentIsNote;
  const hasFiles = unsent === null && snippet?.hasAttachments;
  const rowLabel = `${t("inbox.rowAriaConversationWith", { name })}${
    emergency ? t("inbox.rowAriaUrgent") : ""
  }${
    unread ? t("inbox.rowAriaUnread") : ""
  }${pinned ? t("inbox.rowAriaPinned") : ""}${blocked ? t("inbox.rowAriaBlocked") : ""}${conversation.opted_out ? t("inbox.rowAriaOptedOut") : ""}${muted ? t("inbox.rowAriaMuted") : ""}${
    isNote ? t("inbox.rowAriaInternalNote") : ""
  }${
    assigneeName ? t("inbox.rowAriaAssignedTo", { name: assigneeName }) : ""
  }${spamView ? t("inbox.rowAriaSpam") : ""}${
    snoozedUntil
      ? `, ${deferralReturnLabel(snoozedUntil, "back", t)}${conversation.snooze_note ? `, ${conversation.snooze_note}` : ""}`
      : ""
  }${tagNames ? t("inbox.rowAriaTags", { tags: tagNames }) : ""}${attachmentNote}${deliveryFailure ? `. ${deliveryFailure}` : ""}${previewText ? `. ${previewText}` : ""}${earlierNotDelivered ? `. ${earlierNotDelivered}` : ""}`;

  return (
    // The link is the contact's name, stretched over the card by its ::after,
    // so the whole card still opens (and middle-clicks) the thread while the
    // link's own text is just the name its label starts with (WCAG 2.5.3).
    // Its focus ring is drawn on that ::after, around the whole card.
    // Everything else on the card is hidden from screen readers because the
    // label carries it: EVERY state a sighted user sees (unread, pinned,
    // internal note, assignee, spam, snooze) plus the latest message.
    <>
    <RecordContextMenu actions={actions}>
    <div
      // On the way down, so neither the link nor the copy button inside acts.
      onClickCapture={(event) => {
        if (!onPick || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        onPick(conversation.id);
      }}
      className={cn(
        "relative flex min-h-11 items-start gap-3 rounded-app-card border px-3 transition-colors duration-150 ease-out",
        compact ? "py-2" : "py-3",
        active
          ? "border-app-tint-line bg-app-tint"
          : "border-transparent hover:border-app-line-soft hover:bg-app-hover data-[state=open]:border-app-line-soft data-[state=open]:bg-app-hover",
        picked && !active && PICKED_ROW_CLASS,
        cursor && "ring-2 ring-ring",
      )}
    >
      {/* Colored-initial avatar (stable per contact). */}
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center rounded-xl text-[13px] font-semibold text-app-olive-deep",
          // The list draws its checkbox in this place.
          "group-hover/list:invisible group-data-[picking=true]/list:invisible group-has-[[role=checkbox]:focus-visible]/list:invisible",
          compact ? "size-8" : "size-10",
          avatarColorClass(conversation.contact_id || name),
        )}
      >
        {avatarInitials(name)}
      </span>

      <span className="min-w-0 flex-1">
        <span className="group/phone flex items-baseline justify-between gap-2">
          <Link
            href={href}
            ref={link}
            onClick={(event) => trackThreadLinkFocus(event, focus, conversation.id, active)}
            aria-current={active ? "page" : undefined}
            aria-label={rowLabel}
            // The time's own tooltip sits under the stretched link, so the
            // exact time of the last message is the link's tooltip instead.
            title={formatAbsoluteDateTime(conversation.last_message_at, undefined, t.locale)}
            className={cn(
              // §2.2 weight ceiling (#65): unread 600 vs read 500 — hierarchy
              // from one weight step, never 700.
              "truncate text-[14px] text-app-ink outline-none after:absolute after:inset-0 after:rounded-app-card focus-visible:after:ring-2 focus-visible:after:ring-ring",
              unread ? "font-semibold" : "font-medium",
            )}
          >
            {name}
          </Link>
          {(!conversation.contact.name || !snippet) && conversation.contact.phone_e164 && (
            <CopyablePhoneNumber
              number={conversation.contact.phone_e164}
              iconOnly
              inRow
              className="relative z-[1] -my-0.5 mr-auto size-6 shrink-0 justify-center text-app-muted"
            />
          )}
          <span aria-hidden className="flex shrink-0 items-center gap-1.5">
            {unread && <span className="size-1.5 rounded-full bg-primary" />}
            {/* #414 ask 2 — "visibly flagged in the inbox". A fourth quiet
                icon beside the pin and the clip would blend into the row's
                own rhythm, which is the opposite of what this state needs.
                Breaking that rhythm on purpose is what makes the thread
                findable at 11pm, and this is the one row state worth it. */}
            {emergency && (
              <span className="flex items-center gap-1 rounded-full bg-app-clay/12 px-1.5 py-0.5 text-[11px] font-semibold text-app-clay">
                <TriangleAlert className="size-3" strokeWidth={2.25} />
                {URGENT_BADGE_LABEL}
              </span>
            )}
            {pinned && (
              <Pin
                className="size-3 text-app-muted-2"
                strokeWidth={2}
                aria-label={t("inbox.rowPinnedAria")}
              />
            )}
            {muted && (
              <BellOff
                className="size-3 text-app-muted-2"
                strokeWidth={2}
                aria-label={t("inbox.rowMutedAria")}
              />
            )}
            {/* It is the time of the last message, and an unsent text stands in that one's place. */}
            {unsent === null && (
              <Timestamp
                at={conversation.last_message_at}
                style="short"
                className={cn("text-[11.5px]", active ? "text-app-muted" : "text-app-muted-2")}
              />
            )}
            {compact && assigneeName && (
              <span className="relative z-[1]" title={t("inbox.rowAssignedToTitle", { name: assigneeName })}>
                <MemberAvatar name={assigneeName} memberId={conversation.assigned_user_id} />
              </span>
            )}
          </span>
        </span>

        {(previewText || deliveryFailure || hasFiles || isNote) && <span
          aria-hidden
          className="mt-0.5 flex items-start gap-1 text-[13px] leading-snug text-app-muted"
        >
          {isNote && (
            <Lock
              className="mt-0.5 size-3 shrink-0 text-app-amber"
              strokeWidth={1.75}
              aria-label={t("inbox.rowNoteAria")}
            />
          )}
          {/* A message carrying media reads differently at a glance from one
              that is only text. The clip shows whenever there is an
              attachment — including alongside a caption, where the label alone
              would be invisible. The row's aria-label already names it. */}
          {hasFiles && (
            <Paperclip
              className="mt-0.5 size-3 shrink-0 text-app-muted-2"
              strokeWidth={1.75}
              aria-hidden
            />
          )}
          {!snippet && conversation.first_text_at && (
            <Clock className="mt-0.5 size-3 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
          )}
          <span className={cn("min-w-0 break-words", compact ? "line-clamp-1" : "line-clamp-2")}>
            {deliveryFailure && (
              <span className={cn("mr-1 whitespace-nowrap font-medium", unsent !== null && isSending ? "text-app-muted" : "text-app-clay")}>
                {(unsent === null || !isSending) && <TriangleAlert className="mr-1 inline size-3 align-[-1px]" aria-hidden />}
                {deliveryFailure}
              </span>
            )}
            {previewText}
          </span>
        </span>}
        {earlierNotDelivered && (
          <span aria-hidden className="mt-0.5 flex items-center gap-1 text-[13px] font-medium leading-snug text-app-clay">
            <TriangleAlert className="size-3 shrink-0" />
            {earlierNotDelivered}
          </span>
        )}

        {(blocked || conversation.opted_out || spamView || snoozedUntil || tags.length > 0 || visibleAssignee) && (
          <span aria-hidden className="mt-1.5 flex flex-wrap items-center gap-1">
            {/* The return time IS the row's reason for being in this view, so
                it leads — "Snoozed" without a when is the vanishing act #293
                calls worse than the problem. */}
            {snoozedUntil && (
              <span className="inline-flex items-center gap-1 rounded-full border border-app-line bg-app-ground px-2 py-[2.5px] text-[11px] font-semibold leading-none text-app-muted">
                <AlarmClock className="size-3" strokeWidth={1.75} aria-hidden />
                {deferralReturnLabel(snoozedUntil, "back", t)}{conversation.snooze_note && ","}
                {/* The reason, when one was left. "Waiting on the supplier"
                    three days later is the difference between a list you can
                    read and a list of names. */}
                {conversation.snooze_note && (
                  <span className="max-w-40 truncate font-normal text-app-muted-2">
                    {conversation.snooze_note}
                  </span>
                )}
              </span>
            )}
            {blocked && <BlockedBadge />}
            {conversation.opted_out && <OptedOutBadge />}
            {spamView && (
              <span className="inline-flex items-center rounded-full border border-app-line px-2 py-[2.5px] text-[11px] font-semibold leading-none text-app-clay">
                {t("inbox.spamLabel")}
              </span>
            )}
            {tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} />
            ))}
            {visibleAssignee && (
              // The chip shows only initials, so pointer users read the name
              // from its tooltip; it sits above the stretched link so the
              // tooltip can open. Screen readers hear it in the row's label.
              <span
                title={t("inbox.rowAssignedToTitle", { name: visibleAssignee })}
                className="relative z-[1]"
              >
                <MemberAvatar name={visibleAssignee} memberId={conversation.assigned_user_id} />
              </span>
            )}
          </span>
        )}
      </span>

    </div>
    </RecordContextMenu>
    {dialogs}
    </>
  );
}
