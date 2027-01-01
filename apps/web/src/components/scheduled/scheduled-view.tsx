"use client";

/**
 * #233 — everything the workspace has queued, in one place.
 *
 * The issue asks for this "so nobody is surprised", and that phrasing is the
 * whole brief. A crew shares one inbox: the owner writing six follow-ups on a
 * Sunday night is invisible to the tech who answers the same customer on
 * Monday morning, and the tech finds out when the customer replies to a
 * message they never saw.
 *
 * Design notes, and the principles behind them:
 *
 * - **Grouped by DAY, not by thread.** The question this page answers is "what
 *   is about to go out", and the axis of that question is time. Grouping by
 *   conversation would answer "which threads have something queued", which the
 *   thread's own strip already answers better.
 * - **Chunking.** Held rows lift into their own group at the top. A held
 *   message is the only kind that needs a decision, and mixed into a
 *   chronological list it reads as one more thing that is going fine.
 * - **Zen of Clarity.** One line per row: who, when, and the words. The reason
 *   is the only second line, and only when there is one.
 * - **No ethical friction.** Cancelling something that has not gone is
 *   reversible in the only sense that counts — you can schedule it again — so
 *   it is one click and a toast.
 *
 * The rows deliberately do NOT offer editing. A body worth rewriting is worth
 * rewriting in the thread it belongs to, where the conversation above it is
 * visible; an edit box here would let somebody change what a customer reads
 * without seeing what they said last.
 */
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { AlertTriangle, CalendarClock, Clock, ExternalLink, MessageCircleDashed, MessageCircleOff, X } from "lucide-react";
import Link from "next/link";

import { SCHEDULED_HOLD_REASON_KEYS, scheduledHoldText } from "@loonext/shared";

import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import { sendAtLabel } from "@/components/thread/scheduled-strip";
import { RecordContextMenu } from "@/components/ui/record-menu";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { ConversationsNavigation } from "@/components/shell/conversations-navigation";
import { usePhoneLine } from "@/components/shell/phone-line";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { scheduledActionAllowed,
  scheduledMediaLabel, scheduledRecipient, useCancelScheduledMessage, useScheduledMessages } from '@/lib/api/scheduled-messages';
import type { ScheduledMessage } from '@/lib/api/scheduled-messages';
import type { RecordAction } from "@/lib/record-actions/types";
import { useNavigate } from "@/lib/use-navigate";
import { cn } from "@/lib/utils";

export function ScheduledView() {
  const t = useT();
  const { selected } = usePhoneLine();
  const scheduled = useScheduledMessages(undefined, selected?.id);
  const cancel = useCancelScheduledMessage();

  const rows = scheduled.data ?? [];
  const held = rows.filter((row) => row.status === "held");
  const pending = rows.filter((row) => row.status !== "held");

  let scheduledRows;
  if (scheduled.isPending) {
    scheduledRows = (
      <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
        <ListSkeleton rows={3} lines={2} className="p-3" />
      </div>
    );
  } else if (scheduled.isLoadingError) {
    scheduledRows = (
      <LoadError
        message={t("tasks.scheduledLoadFailed")}
        onRetry={() => void scheduled.refetch()}
      />
    );
  } else if (rows.length === 0) {
    scheduledRows = (
      <EmptyState
        icon={<CalendarClock className="size-7" strokeWidth={1.5} />}
        title={t("domain.scheduledEmptyTitle")}
        description={t("tasks.scheduledEmptyHint")}
      />
    );
  } else {
    scheduledRows = (
      <div className="space-y-6">
        {/* Held first. These are the only rows that need a person, and
            chronological order would bury them among the ones going fine.
            *Applying: Chunking.* */}
        {held.length > 0 && (
          <ScheduledGroup
            title={t("tasks.scheduledNeedsYou")}
            rows={held}
            onCancel={(id) => cancel.mutate(id)}
            cancelling={cancel.isPending ? cancel.variables : null}
          />
        )}
        {pending.length > 0 && (
          <ScheduledGroup
            title={t("tasks.scheduledGoingOut")}
            rows={pending}
            onCancel={(id) => cancel.mutate(id)}
            cancelling={cancel.isPending ? cancel.variables : null}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <ConversationsNavigation />
      <PageFrame className="space-y-6">
        <PageHeader title={t("tasks.scheduledTitle")} />

        {scheduledRows}
      </PageFrame>
    </>
  );
}

function ScheduledGroup({
  title,
  rows,
  onCancel,
  cancelling,
}: {
  title: string;
  rows: ScheduledMessage[];
  onCancel: (id: string) => void;
  cancelling: string | null;
}) {
  return (
    <section>
      <h2 className={cn(SECTION_LABEL_CLASS, "flex items-baseline gap-2 px-1 pb-2")}>
        {title}
      </h2>
      <ul className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
        {rows.map((row) => (
          <ScheduledListRow
            key={row.id}
            row={row}
            onCancel={() => onCancel(row.id)}
            cancelling={cancelling === row.id}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * #712: the scheduled text's ONE action list. Its right-click and
 * long-press menu run it. Cancelling something that has not gone is plain and
 * reversible by scheduling again, so it asks nothing.
 */
export function buildScheduledActions(input: {
  t: Translate;
  cancelling: boolean;
  /** #722: whether the server lets this member cancel it. */
  canCancel?: boolean;
  run: { open: () => void; cancel: () => void };
}): RecordAction[] {
  const { t, run } = input;
  return [
    {
      id: "open",
      label: t("recordMenu.openConversation"),
      icon: ExternalLink,
      group: "primary",
      allowed: true,
      onSelect: run.open,
    },
    {
      id: "cancel",
      label: t("thread.scheduledDontSend"),
      icon: X,
      group: "danger",
      allowed: input.canCancel ?? true,
      destructive: true,
      disabled: input.cancelling,
      onSelect: run.cancel,
    },
  ];
}

function ScheduledListRow({
  row,
  onCancel,
  cancelling,
}: {
  row: ScheduledMessage;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const canCancel = scheduledActionAllowed(row, "cancel");
  const actions = buildScheduledActions({
    t,
    cancelling,
    canCancel,
    run: {
      open: () => navigate(`/inbox/${row.conversation_id}`),
      cancel: onCancel,
    },
  });
  const held = row.status === "held";
  const contact = row.conversations?.contacts;
  const recipientNumber = contact && !contact.name?.trim() ? contact.phone_e164 : null;
  // #228: the key where this client has words for it, the stored English
  // otherwise.
  const isOptedOut = row.held_reason_key === SCHEDULED_HOLD_REASON_KEYS.needs_yes_opted_out;
  const holdText = isOptedOut ? t("thread.outboxNotSent") : scheduledHoldText(row.held_reason_key, row.held_reason, t);
  // D317: it only waits for somebody to send it, which is done in the conversation where all of it can be read.
  const unasked = held && row.needs_yes === true;
  const Waiting = isOptedOut ? MessageCircleOff : MessageCircleDashed;
  const Sign = unasked ? Waiting : (held ? AlertTriangle : Clock);
  return (
    <RecordContextMenu actions={actions}>
    <li className="group/phone relative flex items-start gap-[11px] border-b border-app-line-soft p-[11px] last:border-b-0 hover:bg-app-hover">
      <Sign
        className={cn("mt-0.5 size-4 shrink-0", held && !unasked ? "text-app-amber" : "text-app-muted-2")}
        strokeWidth={1.75}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          {/* The whole row opens the conversation, where the text waits under what the
              customer last said, with everything that can be done to it (D286). */}
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href={`/inbox/${row.conversation_id}`}
              className="truncate text-[13.5px] font-medium text-app-ink outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
            >
              {scheduledRecipient(row)}
            </Link>
            {recipientNumber && <CopyablePhoneNumber number={recipientNumber} iconOnly inRow className="relative" />}
          </div>
          <span className="shrink-0 text-[12px] text-app-muted tabular-nums first-letter:uppercase">
            {sendAtLabel(row, t)}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[12.5px] text-app-muted">
          {[row.body, scheduledMediaLabel(row, t)].filter(Boolean).join(", ")}
        </p>
        {/* The reason, in the one sentence the shared module chose, so no two
            surfaces disagree about why a text did not go. */}
        {held && <p className={cn("mt-1 text-[12px]", unasked ? "text-app-muted" : "text-app-amber")}>{holdText ?? t("tasks.scheduledWaiting")}</p>}
      </div>
    </li>
    </RecordContextMenu>
  );
}
