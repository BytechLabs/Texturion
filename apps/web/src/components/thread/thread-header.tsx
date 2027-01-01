"use client";

import {
  AlarmClock,
  ArrowLeft,
  Ban,
  BellOff,
  BellPlus,
  
  ChevronRight,
  CircleCheck,
  Hourglass,
  MessageCircleOff,
  MoreHorizontal,
  OctagonAlert,
  Search,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { isFlaggedUrgent, URGENT_BADGE_LABEL } from '@loonext/shared';

import { useBlockedNumber } from "@/components/blocked/block-number";
import { CallButton } from "@/components/calls/call-button";
import { useMemberNames } from "@/components/inbox/member-avatar";
import { statusLabel } from "@/components/inbox/status-pill";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber, phoneCopyOnHover } from "@/components/ui/copyable-phone-number";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import { useInboxFocus } from "@/lib/inbox/navigation-focus";
import { useHasTeammates } from "@/lib/api/team";
import type { ContactDetail, ConversationDetail } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";
import { inboxHref } from "@/lib/inbox/thread-href";
import { useNavigate } from "@/lib/use-navigate";
import { cn } from "@/lib/utils";

import { useConversationActions } from "./conversation-actions";
import { deferralReturnLabel } from "./snooze-menu";

/**
 * Who this conversation is with (G5, D245): the name, Call beside the menu, and
 * under the name only what is out of the ordinary, such as that it is closed,
 * put off until Thursday or somebody else's. Assigning it, closing it and the
 * rest are in the ⋯ menu, drawn from the conversation's one action list (#712).
 */
export function ThreadHeader({
  conversation,
  contact,
  backHref = inboxHref(),
  onBack,
  nameOpened,
  onOpenPanel,
  onAddName,
  onCatchUp,
  onFind,
}: {
  conversation: ConversationDetail;
  contact: ContactDetail | undefined;
  backHref?: string;
  /** Takes the place of the way back to the inbox, while a panel covers the conversation. */
  onBack?: () => void;
  /** The name was pressed: everything about them. */
  /** What the name opens is open, so there is nowhere on for it to point. */
  nameOpened?: boolean;
  onOpenPanel: () => void;
  /** To their details, where the name is typed. Left out while those are open. */
  onAddName?: () => void;
  /** #716: ask Lou for a catch-up. Absent when the thread does not offer one. */
  onCatchUp?: () => void;
  onFind?: () => void;
}) {
  const t = useT();
  const focus = useInboxFocus();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const request = focus?.current;
    if (request?.conversationId !== conversation.id || !request.headingPending || !heading.current) return;
    request.headingPending = false;
    heading.current.focus({ preventScroll: true });
  }, [conversation.id, focus]);
  const navigate = useNavigate();
  const canOptIn = conversation.viewer_level === "text";
  const { actions, dialogs } = useConversationActions({
    conversation,
    optOut: conversation.opted_out === undefined
      ? contact && { optedOut: contact.opted_out, source: contact.opt_out_source, canOptIn }
      : { optedOut: conversation.opted_out, source: conversation.opt_out_source ?? null, canOptIn },
    onCatchUp,
    onDeleted: () => navigate(backHref, { replace: true }),
  });
  const memberNames = useMemberNames();
  const { userId } = useActiveCompany();

  const name = contactDisplayName(conversation.contact);
  const phone = conversation.contact_phone_e164 ?? conversation.contact.phone_e164;
  // #696: the number this thread is with, so a blocked thread says it is one.
  const blockedNumber = useBlockedNumber(phone);
  const blocked = blockedNumber.blocked !== undefined;
  // #565: the thread an urgent notification opens has to say it is one. Same
  // rule as the inbox row, from the shared module rather than a fourth copy of
  // it, so the crew reads one mark in both places and it clears in both at once.
  const urgent = isFlaggedUrgent(conversation);

  const snoozedUntil = conversation.snoozed_until ?? null;

  const muted = conversation.muted && (conversation.muted_until
    ? t("thread.mutedUntil", { when: formatTimestamp(conversation.muted_until, { style: "clock", t }) })
    : t("thread.mutedBadge"));
  const { status, assigned_user_id: assignee } = conversation;
  const hasTeammates = useHasTeammates();
  // Muting wins over following, and whoever it is assigned to hears about it anyway.
  const hears = conversation.followed && !muted && assignee !== userId;
  // What is out of the ordinary, each with its own sign. An open one has none.
  const signs = [
    // #565: an alert, on the screen its notification opens.
    urgent && { Icon: TriangleAlert, label: URGENT_BADGE_LABEL, alert: true },
    blocked && { Icon: Ban, label: t("blockedNumbers.blockedBadge") },
    (conversation.opted_out ?? contact?.opted_out) && { Icon: MessageCircleOff, label: t("contacts.optedOut") },
    conversation.is_spam && { Icon: OctagonAlert, label: t("inbox.spamLabel") },
    status === "closed" && { Icon: CircleCheck, label: statusLabel(status, t) },
    status === "waiting" && { Icon: Hourglass, label: statusLabel(status, t) },
    muted && { Icon: BellOff, label: muted },
    hears && { Icon: BellPlus, label: t("thread.following") },
    snoozedUntil && {
      Icon: AlarmClock,
      label: deferralReturnLabel(snoozedUntil, "back", t),
    },
  ].filter((sign) => typeof sign === "object" && sign !== null);
  const whose = hasTeammates && assignee && (assignee === userId
    ? t("thread.assignedToYou")
    : t("thread.assignedTo", { name: memberNames.get(assignee) ?? t("thread.teammate") }));
  const backButton = (
    <Button
      asChild={!onBack}
      variant="ghost"
      size="icon-sm"
      className={cn(!onBack && "md:hidden lg:group-data-[full-list=true]/inbox:inline-flex")}
      aria-label={t(onBack ? "common.back" : "thread.backToInbox")}
      onClick={onBack && (() => onBack())}
    >
      {onBack ? (
        <ArrowLeft className="size-4" strokeWidth={1.75} />
      ) : (
        <Link href={backHref}>
          <ArrowLeft className="size-4" strokeWidth={1.75} />
        </Link>
      )}
    </Button>
  );

  return (
    <header className="flex min-h-14 shrink-0 items-center gap-1.5 border-b border-app-line bg-app-paper py-1.5 pl-2 pr-2 md:pl-4">
      {backButton}
      <div className="group/phone min-w-0 flex-1">
        <h1
          ref={heading}
          tabIndex={-1}
          aria-label={name}
          className="w-fit max-w-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <button
            type="button"
            onClick={() => onOpenPanel()}
            aria-label={t("thread.viewContactAria", { name, phone: formatPhone(phone) })}
            // Truncating inside the button keeps the full tap target.
            className="tap-target flex max-w-full items-center rounded-md px-1 text-left text-[16px] font-bold leading-snug text-app-ink transition-colors hover:bg-app-hover"
          >
            <span className="min-w-0 truncate">{name}</span>
            {/* Where the work isn't always beside it, the name is a way to it. */}
            {!nameOpened && <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />}
          </button>
        </h1>
        <div className="flex min-w-0 items-center gap-1 px-1 text-[13px] text-app-muted empty:hidden">
          {conversation.contact.name === null ? onAddName && (
            <>
              <button
                type="button"
                onClick={() => onAddName()}
                className="tap-target shrink-0 rounded-sm transition-colors hover:text-app-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("thread.addAName")}
              </button>
              <CopyablePhoneNumber number={phone} iconOnly className={cn("hidden size-6 shrink-0 justify-center hover:text-app-ink md:inline-flex", phoneCopyOnHover)} />
            </>
          ) : (
            <CopyablePhoneNumber number={phone} className="hidden min-h-6 shrink-0 whitespace-nowrap tabular-nums md:inline-flex" />
          )}
          {(signs.length > 0 || whose) && (
            <p className="min-w-0">
              {signs.map(({ Icon, label, alert = false }) => (
                <span key={label} className={cn("mr-2 whitespace-nowrap font-semibold", alert ? "text-app-clay" : "text-app-ink")}>
                  <Icon className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={2} aria-hidden />
                  {label}
                </span>
              ))}
              {whose && <span className="inline-block max-w-full truncate align-bottom">{whose}</span>}
            </p>
          )}
        </div>
      </div>

      {/* Call — D38: the outbound bridge (business number presented; your cell
          rings first). Visible at every width (#133). #106: a note-level viewer
          gets no dead control (the API would 403), and neither does anybody
          for a customer who opted out, who can't be called. */}
      {conversation.viewer_level === "text" && !(conversation.opted_out ?? contact?.opted_out) && (
        <CallButton conversationId={conversation.id} contactName={name} />
      )}
      {/* #712: the same list the inbox row's right-click menu opens. Find is a
          view control, so it rides in front of it. */}
      <RecordOverflowMenu
        actions={actions}
        label={t("thread.moreActions")}
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={t("thread.moreActions")}>
            <MoreHorizontal className="size-4" strokeWidth={1.75} />
          </Button>
        }
        before={onFind && (
          <>
            <DropdownMenuItem onSelect={onFind}>
              <Search className="size-4" strokeWidth={1.75} aria-hidden />
              {t("thread.findInThread")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
      />

      {dialogs}
    </header>
  );
}
