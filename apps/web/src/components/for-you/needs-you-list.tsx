"use client";

import { firstNeeds, NEEDS_SHOWN } from "@loonext/shared";
import { BellRing, Check, MessageCircleDashed, MessageCircleOff, MessageCircleWarning, PhoneMissed, Voicemail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Avatar, Row, SeeAll, ShowAll, Sign, TickRow } from "@/components/for-you/row";
import { MyTaskRow } from "@/components/for-you/task-rows";
import { EmptyState } from "@/components/ui/empty-state";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useFinishReminder } from "@/lib/api/for-you";
import type { ForYouCovering, ForYouFollowUp, ForYouTextAlert, ForYouTriageConversation, ForYouWaiting } from "@/lib/api/types";
import type { NeedRow } from "@/lib/for-you/needs-you";
import { contactDisplayName } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";
import { previewFromSnippet, previewLine } from "@/lib/inbox/message-preview";
import { useIsXl } from "@/lib/use-is-xl";

const TEXT_ALERTS = {
  text_failed: [MessageCircleWarning, "inbox.forYouTextFailed"],
  opt_out_hint: [MessageCircleOff, "inbox.forYouOptOutHint"],
  not_told: [MessageCircleDashed, "inbox.forYouNotTold"],
  not_told_opted_out: [MessageCircleOff, "inbox.forYouNotToldOptedOut"],
} as const;

function TextAlertRow({ item }: { item: ForYouTextAlert }) {
  const t = useT();
  const [icon, detail] = TEXT_ALERTS[item.kind];
  const tone = item.kind === "text_failed" ? "failed" : "check";
  return (
    <Row
      href={`/inbox/${item.conversation_id}`}
      lead={<Sign icon={icon} tone={tone} />}
      title={contactDisplayName(item.contact, t)}
      detail={t(detail)}
      tone={tone}
    />
  );
}

function WaitingRow({ item, isUntaken }: { item: ForYouWaiting | ForYouTriageConversation | ForYouCovering; isUntaken: boolean }) {
  const t = useT();
  const name = contactDisplayName(item.contact, t);
  const { missed_call: missed, last_message: said } = item;
  // They heard nothing, so it isn't their turn.
  const failed = !missed && said?.failed === true;
  function why() {
    if (missed) return t(missed.voicemail ? "thread.sysLeftVoicemail" : "thread.sysMissedCall");
    if (failed) return t("inbox.forYouTextFailed");
    return said && previewLine(previewFromSnippet(said), t);
  }
  function chip() {
    if ("assignee_name" in item) {
      // The first name alone, so the customer's own name keeps its room.
      const [first = t("thread.aTeammate")] = item.assignee_name?.trim().split(/\s+/) ?? [];
      return { says: t("inbox.forYouOff", { name: first }), quiet: true };
    }
    if (item.status === "new") return { says: t("inbox.forYouNewLead") };
    return isUntaken ? { says: t("thread.unassigned"), quiet: true } : undefined;
  }
  function sign() {
    if (missed) return <Sign icon={missed.voicemail ? Voicemail : PhoneMissed} tone="failed" />;
    return failed ? <Sign icon={MessageCircleWarning} tone="failed" /> : <Avatar name={name} />;
  }
  return (
    <Row
      href={`/inbox/${item.conversation_id}`}
      lead={sign()}
      title={name}
      chip={chip()}
      detail={why()}
      tone={missed || failed ? "failed" : undefined}
      figure={<Timestamp at={missed?.at ?? item.last_message_at} style="short" />}
    />
  );
}

/** Somebody they asked to be reminded about. The tick is for when it is dealt with some other way. */
function ReminderRow({ item }: { item: ForYouFollowUp }) {
  const t = useT();
  const finish = useFinishReminder();
  const name = contactDisplayName(item.contact, t);
  const failed = (error: Error, fallback: string) =>
    toast.error(error instanceof ApiError ? error.message : fallback);

  const onTick = () =>
    finish.mutate(
      { reminder: item, done: true },
      {
        onError: (error) => failed(error, t("inbox.forYouReminderFailed")),
        onSuccess: () =>
          undoableToast({
            undoLabel: t("thread.undo"),
            message: t("inbox.forYouReminderDone"),
            onUndo: () =>
              finish.mutate(
                { reminder: item, done: false },
                { onError: (error) => failed(error, t("inbox.forYouUndoFailed")) },
              ),
          }),
      },
    );

  return (
    <TickRow label={t("inbox.forYouFinishReminder", { name })} busy={finish.isPending} onTick={onTick}>
      <Row
        href={`/inbox/${item.conversation_id}`}
        title={name}
        detail={
          <>
            <BellRing className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden />
            {/* What they wrote down, which three days later is the only thing that says what to do. */}
            {item.note ?? t("inbox.forYouWhyNoReply", { when: formatTimestamp(item.last_message_at, { style: "long", t }) })}
          </>
        }
        className="pl-3"
      />
    </TickRow>
  );
}

function NeedLine({ need }: { need: NeedRow }) {
  switch (need.kind) {
    case "text_alert": {
      return <TextAlertRow item={need.item} />;
    }
    case "visit":
    case "task": {
      return <MyTaskRow task={need.item} />;
    }
    case "reminder": {
      return <ReminderRow item={need.item} />;
    }
    case "lead":
    case "waiting": {
      return <WaitingRow item={need.item} isUntaken={need.isUntaken} />;
    }
  }
}

/**
 * D262: what needs this member today, as one list with one kind of row. A few
 * show, so what the rest of the page says is in view without scrolling.
 */
export function NeedsYouList({
  needs,
  notSent,
  emptyTitle,
}: {
  needs: readonly NeedRow[];
  /** Customers waiting beyond the ones the server sent. */
  notSent: number;
  emptyTitle: string;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  // Beside the lines on a computer there is room for more.
  const room = useIsXl() ? 2 * NEEDS_SHOWN : NEEDS_SHOWN;
  const shown = all ? needs : firstNeeds(needs, room);

  return (
    <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      {needs.length === 0 ? (
        <EmptyState size="panel" icon={<Check strokeWidth={1.75} />} title={emptyTitle} description={t("inbox.forYouNewLeadsHere")} />
      ) : (
        <div className="divide-y divide-app-line-soft">
          {shown.map((need) => (
            <NeedLine key={`${need.kind}:${need.id}`} need={need} />
          ))}
          {shown.length < needs.length ? (
            <ShowAll count={needs.length + notSent} onShow={() => setAll(true)} />
          ) : (
            notSent > 0 && <SeeAll label={t("inbox.forYouMoreInInbox", { count: notSent })} href="/inbox" />
          )}
        </div>
      )}
    </div>
  );
}
