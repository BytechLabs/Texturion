"use client";

import { ListSkeleton } from "@/components/ui/list-skeleton";
import { ArrowRight, Check, LayoutGrid, Lock, MessageSquare, Plus, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { CalendarAttentionPanel } from "@/components/for-you/calendar-attention-panel";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { usePhoneLine } from "@/components/shell/phone-line";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLeaveTransition } from "@/components/ui/motion";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { PageFrame } from "@/components/ui/page-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { SimpleSelect } from "@/components/ui/simple-select";
import { formatWhen, taskWhen, visitWhen } from "@/components/tasks/task-when";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useCalendarAttention } from "@/lib/api/calendar";
import { useCalls } from "@/lib/api/calls";
import { ApiError } from "@/lib/api/error";
import { useUpdateConversation } from "@/lib/api/conversations";
import {
  useCompleteForYouTask,
  useForYou,
  useSpamReview,
} from "@/lib/api/for-you";
import {
  useDashboardLayout,
  useHiddenPanels,
  useSetDashboardLayout,
  useSetHiddenPanels,
} from "@/lib/api/me-company";
import type {
  Call,
  ContactSummary,
  ConversationSnippet,
  ForYou,
  ForYouFollowUp,
  ForYouTask,
  ForYouTextAlert,
  ForYouTriageConversation,
  ForYouTriageTask,
  ForYouWaiting,
  SpamReviewItem,
} from "@/lib/api/types";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { callerName, callOutcomeLabel, knownCaller } from "@/lib/format/call";
import { contactDisplayName } from "@/lib/format/phone";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Timestamp } from "@/components/ui/timestamp";
import { formatTimestamp } from "@/lib/format/time";
import { BentoLayout } from '@/components/for-you/bento-layout';
import type { BentoEditing } from '@/components/for-you/bento-layout';
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import {
  PANEL_LABEL_KEYS,
  PANEL_NOTE_KEYS,
  PANEL_SIZE_KEYS,
} from "@/components/for-you/panel-catalogue";
import { MoneyOwedSection } from "@/components/for-you/money-owed-section";
import { OutstandingQuotesSection } from "@/components/for-you/outstanding-quotes-section";
import { Section } from "@/components/for-you/section";
import { LeadSourcesCard } from "@/components/for-you/lead-sources-card";
import { PipelineCard } from "@/components/for-you/pipeline-card";
import { ReferralAsk } from "@/components/for-you/referral-ask";
import { ResponseTimeCard } from "@/components/for-you/response-time-card";
import { SatisfactionCard } from "@/components/for-you/satisfaction-card";
import { WhileYouWait } from "@/components/for-you/while-you-wait";
import { addPanel, avatarInitials, DASHBOARD_PANEL_IDS, defaultDashboardLayout, LAYOUT_PANEL_IDS, movePanel, movePanelTo, nextPanelSize, normaliseHiddenPanels, QUEUE_PANEL_IDS, queueOrder, removePanel, resizePanel } from '@loonext/shared';
import type { DashboardLayout, DashboardPanelId, LayoutPanelId, QueueId } from '@loonext/shared';
import { previewFromSnippet, previewLine } from "@/lib/inbox/message-preview";
import { cn } from "@/lib/utils";
import { headlineWork } from "@/lib/for-you/headline";
import { LoadError } from "@/components/ui/load-error";
import { useCompanyId } from "@/lib/company/provider";

export { countDistinctWork, headlineWork } from "@/lib/for-you/headline";

const ALL_PHONE_LINES = "all";

/** Open the shared command-K palette (the search glyph in the header). */
function openCommand() {
  window.dispatchEvent(new Event("loonext:open-command"));
}

/**
 * The WHY-IT'S-HERE line (PORTAL-UX §3.1): the concrete signal that placed a
 * card in the queue, such as "Overdue since Tuesday", never a black-box score. This is what earns owner trust. Quiet by default; the
 * overdue signal takes the one warm mark.
 */
function Why({ text, warn }: { text: string; warn?: boolean }) {
  return (
    <span
      className={cn(
        "text-[11.5px]",
        warn ? "font-semibold text-app-clay" : "text-app-muted-2",
      )}
    >
      {text}
    </span>
  );
}

/** A flat single-tone avatar (petrol-tint bg, petrol-deep initials). */
function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-full bg-app-tint text-[12px] font-semibold text-app-olive-deep"
    >
      {avatarInitials(name)}
    </span>
  );
}

/** "Booked today 9 AM", "Sam is booked Fri 9 AM", "Due tomorrow". Null when nothing is planned. */
function taskTiming(
  task: Partial<ForYouTask>,
  t: Translate,
): { text: string; late: boolean } | null {
  const now = new Date();
  const { teammate_visit: visit } = task;
  if (visit) {
    const text = t("inbox.forYouTeammateVisit", {
      name: visit.name ?? t("inbox.teammateFallback"),
      when: formatWhen(visitWhen(visit.starts_at), now, t),
    });
    return { text, late: false };
  }
  const when = taskWhen(task, now);
  if (!when) return null;
  const said = { when: formatWhen(when, now, t) };
  if (when.booked) return { text: t("tasks.bookedWhen", said), late: false };
  return task.overdue
    ? { text: t("inbox.forYouWhyOverdueSince", said), late: true }
    : { text: t("tasks.dueWhen", said), late: false };
}

/** Under a task's title: when it happens, then who and where. */
function TaskDetails({ task }: { task: Partial<ForYouTask> }) {
  const t = useT();
  const timing = task.calendar_hold
    ? { text: t("tasks.calendarHold"), late: true }
    : taskTiming(task, t);
  const place = [task.customer, task.address].filter(Boolean).join(", ");
  if (!timing && !place) return null;
  return (
    <span className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-2.5">
      {timing && <Why text={timing.text} warn={timing.late} />}
      {place && <span className="truncate text-[11.5px] text-app-muted-2">{place}</span>}
    </span>
  );
}

/** Shared card chrome: a calm row with a hairline divider and a hover fill. */
function Card({
  href,
  children,
  copyNumber,
}: {
  href: string;
  children: React.ReactNode;
  copyNumber?: string | null;
}) {
  return (
    <div className="flex items-center border-b border-app-line-soft last:border-b-0">
      <Link
        href={href}
        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 transition-colors duration-150 ease-out hover:bg-app-hover"
      >
        {children}
      </Link>
      {copyNumber && <CopyablePhoneNumber number={copyNumber} iconOnly className="mr-2 p-2" />}
    </div>
  );
}

function TextAlertRow({ item }: { item: ForYouTextAlert }) {
  const t = useT();
  const name = contactDisplayName(item.contact);
  const reason = item.kind === "opt_out_hint"
    ? t("inbox.forYouOptOutHint")
    : t("inbox.forYouTextFailed");
  return (
    <Card
      href={`/inbox/${item.conversation_id}`}
      copyNumber={item.contact.name === null ? item.contact.phone_e164 : null}
    >
      <Avatar name={name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-semibold text-app-ink">
          {name}
        </span>
        <span className="mt-0.5 block">
          <Why text={reason} warn />
        </span>
      </span>
    </Card>
  );
}

/**
 * One conversation in any queue: who, when, and what they said, so a member can
 * decide what to answer first without opening each thread. `reason` adds only
 * what the section's own heading does not already say.
 */
function ConversationQueueRow({
  item,
  unread = false,
  tag,
  reason,
  warn,
}: {
  item: {
    conversation_id: string;
    contact: ContactSummary | null;
    last_message_at: string;
    last_message?: ConversationSnippet | null;
  };
  unread?: boolean;
  tag?: string;
  reason?: string;
  warn?: boolean;
}) {
  const t = useT();
  const name = contactDisplayName(item.contact);
  const preview = item.last_message ? previewLine(previewFromSnippet(item.last_message), t) : "";
  return (
    <Card href={`/inbox/${item.conversation_id}`}>
      <Avatar name={name} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate text-[13.5px] font-semibold text-app-ink">{name}</span>
          {tag && (
            <span className="shrink-0 rounded-full bg-app-tint px-2 py-[2px] text-[10.5px] font-semibold text-app-olive-deep">
              {tag}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {unread && (
              <>
                <span aria-hidden className="size-1.5 rounded-full bg-app-olive" />
                <span className="sr-only">{t("inbox.forYouSectionUnread")}</span>
              </>
            )}
            <Timestamp at={item.last_message_at} style="short" className="text-[11.5px] text-app-muted-2" />
          </span>
        </span>
        {preview && (
          <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-app-ink-soft">
            {item.last_message?.direction === "note" && (
              <Lock className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden />
            )}
            {preview}
          </span>
        )}
        {reason && (
          <span className="mt-0.5 block">
            <Why text={reason} warn={warn} />
          </span>
        )}
      </span>
    </Card>
  );
}

function WaitingRow({ item }: { item: ForYouWaiting }) {
  const t = useT();
  return (
    <ConversationQueueRow
      item={item}
      unread={item.unread}
      reason={item.has_overdue_task ? t("inbox.forYouWhyOverdueTask") : undefined}
      warn
    />
  );
}

/**
 * #293 — a follow-up reminder that has come due.
 *
 * The reason is what the member wrote down, and the only thing that makes the
 * card actionable three days later: "chase the quote" is a job, "Chase this" is
 * a chore. Falls back to naming the silence when no reason was given.
 *
 * `warn` is deliberately off. An overdue task is somebody late on their own
 * commitment; this is a customer who has not answered yet, which is ordinary.
 * Painting it as a problem would be the alert fatigue (#244) this whole feature
 * exists to reduce.
 */
function FollowUpRow({ item }: { item: ForYouFollowUp }) {
  const t = useT();
  const reason = item.note
    ? t("inbox.forYouWhyFollowUpNote", {
        note: item.note,
        when: formatTimestamp(item.due_at, { style: "long", t }),
      })
    : t("inbox.forYouWhyNoReply", {
        when: formatTimestamp(item.last_message_at, { style: "long", t }),
      });
  return <ConversationQueueRow item={item} unread={item.unread} reason={reason} />;
}

// --- My tasks — overdue/soon; inline complete (optimistic + undo). ---

function TaskRow({ task }: { task: ForYouTask }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const complete = useCompleteForYouTask();
  // #11: play the 150ms slide+fade closure BEFORE the optimistic mutation
  // splices the row out, so a completed task leaves calmly instead of blinking
  // away. Reduced motion runs the mutation immediately (no in-between frames).
  const { leaving, leave } = useLeaveTransition();

  const onComplete = () => {
    leave(() =>
      complete.mutate(
        { task, done: true },
        {
          onError: (e) =>
            toast.error(
              e instanceof ApiError
                ? e.message
                : t("inbox.forYouTaskCompleteFailed"),
            ),
          onSuccess: () =>
            undoableToast({
              undoLabel: t("thread.undo"),
              message: t("inbox.forYouTaskCompleted"),
              onUndo: () =>
                complete.mutate(
                  { task, done: false },
                  {
                    onError: (e) =>
                      toast.error(
                        e instanceof ApiError
                          ? e.message
                          : t("inbox.forYouUndoFailed"),
                      ),
                  },
                ),
            }),
        },
      ),
    );
  };

  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b border-app-line-soft px-4 transition-colors duration-150 ease-out last:border-b-0 hover:bg-app-hover",
        leaving && "app-motion-row-leave",
      )}
    >
      {/* A calm checkbox: hairline square → petrol-filled check on complete. */}
      <button
        type="button"
        onClick={onComplete}
        disabled={complete.isPending}
        aria-label={t("inbox.forYouCompleteTaskAria", { title: task.title })}
        className="tap-target grid size-[18px] shrink-0 place-items-center rounded-[6px] border-[1.6px] border-app-muted-2 transition-colors hover:border-app-olive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      />
      {/* #113: the task title opens the TASK itself (the drawer) — this is the
          task queue, so the task is the point. The bubble is the secondary jump
          to its conversation. */}
      <button
        type="button"
        onClick={() => openTask(task.task_id)}
        className="min-w-0 flex-1 py-3 text-left"
      >
        <span className="block truncate text-[13.5px] font-semibold text-app-ink">
          {task.title}
        </span>
        <TaskDetails task={task} />
      </button>
      {task.conversation_id !== null && (
        <Link
          href={`/inbox/${task.conversation_id}`}
          aria-label={t("inbox.forYouOpenConversationAria")}
          className="shrink-0 text-app-muted-2 transition-colors hover:text-app-ink"
        >
          <MessageSquare className="size-4" strokeWidth={1.75} aria-hidden />
        </Link>
      )}
    </div>
  );
}

// --- Triage — unassigned leads + tasks to dispatch. ---

function TriageConvRow({ item }: { item: ForYouTriageConversation }) {
  const t = useT();
  return (
    <ConversationQueueRow
      item={item}
      unread={item.unread}
      tag={item.status === "new" ? t("inbox.forYouNewLead") : undefined}
    />
  );
}

function TriageTaskRow({ task }: { task: ForYouTriageTask }) {
  return (
    <Card
      href={
        // #718: a task row opens the task, not the thread it came from.
        `/tasks?task=${task.task_id}`
      }
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-semibold text-app-ink">
          {task.title}
        </span>
        <TaskDetails task={task} />
      </span>
    </Card>
  );
}

// --- Recent calls (#133) — ambient call history, the mobile entry point to
// --- /calls. NEVER part of the queue: no header-count contribution, no
// --- effect on the caught-up card, no skeleton (it appears when data lands).

const RECENT_CALLS_LIMIT = 3;

function RecentCallRow({ call }: { call: Call }) {
  const t = useT();
  const name = callerName(call, t);
  // The /calls accent rule (#64): INBOUND misses are the one warning-tinted
  // element; everything else (answered, voicemail, outbound) stays quiet.
  const missedInbound =
    call.outcome === "missed" && call.direction !== "outbound";
  return (
    <Card
      href={call.conversation_id ? `/inbox/${call.conversation_id}` : "/calls"}
      copyNumber={call.contact_name ? null : call.caller_e164}
    >
      <Avatar name={knownCaller(call) ?? ""} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[13.5px] font-semibold text-app-ink">
            {name}
          </span>
          <Timestamp
            at={call.started_at}
            style="short"
            className="shrink-0 text-[11.5px] text-app-muted-2"
          />
        </span>
        {/* #566: the same unbounded label as the /calls row, on a card that is
            narrower still. `callOutcomeLabel` renders "Answered by
            <display_name>, 4m 32s" and display_name is capped at 80 characters
            (routes/me.ts), so it wrapped here too. This row has no screening chip
            to displace, so the only symptom was a card that grew — which is why
            nobody reported it, and why it would have drifted back out of step
            with the row it was copied from. */}
        <span className="mt-0.5 flex min-w-0 items-center">
          {missedInbound ? (
            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-warning/15 dark:text-warning">
              {callOutcomeLabel(call, t)}
            </span>
          ) : (
            <span
              className="min-w-0 truncate text-[11.5px] text-app-muted-2"
              title={callOutcomeLabel(call, t)}
            >
              {callOutcomeLabel(call, t)}
            </span>
          )}
        </span>
      </span>
    </Card>
  );
}

/**
 * The first three calls of the log's first page, in the Section/Card
 * vocabulary, capped by a quiet "View all calls" jump. Renders nothing until
 * there is at least one call — absence (while loading, on error, or with an
 * empty log) is the correct calm state for ambient history.
 */
function RecentCallsSection() {
  const t = useT();
  const calls = useCalls();
  const recent = (calls.data?.pages[0]?.data ?? []).slice(
    0,
    RECENT_CALLS_LIMIT,
  );
  if (recent.length === 0) return null;
  return (
    <Section label={t("inbox.forYouRecentCalls")}>
      {recent.map((call) => (
        <RecentCallRow key={call.id} call={call} />
      ))}
      <Link
        href="/calls"
        className="flex items-center justify-center gap-1.5 px-4 py-2.5 text-[12.5px] font-medium text-app-muted transition-colors duration-150 ease-out hover:bg-app-hover hover:text-app-ink"
      >
        {t("inbox.forYouViewAllCalls")}
        <ArrowRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      </Link>
    </Section>
  );
}


/** A gentle 3-line skeleton for one section while the queue first loads. */
function SectionSkeleton() {
  return (
    <div>
      <Skeleton className="ml-1 mb-2 h-3 w-24" />
      <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
        <ListSkeleton rows={3} avatar lines={2} className="p-3" />
      </div>
    </div>
  );
}

/**
 * #306 — the footer a section grows when it is showing a page of something
 * bigger. Without it the queue simply ends at twenty and reads as finished.
 *
 * It states the shape of the truncation ("20 of 63") rather than just offering
 * a link, because the number is the information: the reader needs to know how
 * far behind they are, which is the whole point of the issue.
 *
 * Applying: Meaningful Highlights (the count is context, not decoration) and
 * the repo's standing rule that a limited view says it is limited.
 */
function Overflow({
  shown,
  total,
  href,
  label,
}: {
  shown: number;
  total: number;
  href: string;
  label: string;
}) {
  const t = useT();
  if (total <= shown) return null;
  return (
    <Link
      href={href}
      className="flex items-center justify-between gap-2 border-t border-app-line-soft px-4 py-2.5 text-[12.5px] text-app-muted transition-colors duration-150 ease-out hover:bg-app-hover"
    >
      <span>
        {t("inbox.forYouOverflowShowing", { shown })}
        <span className="tabular-nums">{total}</span>
        {t("inbox.forYouOverflowLabel", { label })}
      </span>
      <ArrowRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/**
 * /for-you — the triage home (PORTAL-UX §3.1), the DEFAULT landing. A single
 * scrollable stage of typed cards in labeled sections rendered from api_for_you:
 * Unassigned, Waiting on you, My tasks. Each card shows WHY it
 * is here (the concrete signal). The header carries a quiet sub-line, the bell,
 * and the search glyph (opens ⌘K). Calm empty state when the queue clears.
 * #133 adds an ambient "Recent calls" section below everything — history, not
 * workload, so it never touches the header count or the caught-up card.
 */
export function ForYouView() {
  const t = useT();
  const companyId = useCompanyId();
  const { lines } = usePhoneLine();
  const [lineSelection, setLineSelection] = useState({ companyId, value: ALL_PHONE_LINES });
  const selectedLineId = lines.length > 1 && lineSelection.companyId === companyId
    ? lines.find((line) => line.id === lineSelection.value)?.id
    : undefined;
  const allLinesLabel = t("inbox.forYouAllNumbers");
  const lineOptions = [
    { value: ALL_PHONE_LINES, label: allLinesLabel },
    ...lines.map(({ id, name, number }) => ({
      value: id,
      label: name === number ? number : `${name}, ${number}`,
    })),
  ];
  const lineValue = selectedLineId ?? ALL_PHONE_LINES;
  const lineLabel = lineOptions.find(({ value }) => value === lineValue)?.label ?? allLinesLabel;
  const forYou = useForYou(selectedLineId);
  const attention = useCalendarAttention();
  const hasScheduleDecisions = Boolean(attention.data?.attention.length);

  // #306: how many THINGS need you, not how many rows are on screen: those are
  // capped at 20, so the busiest crews were told they were the least busy.
  const total = forYou.data ? headlineWork(forYou.data) : 0;
  // #736: arranging the page is a mode, entered and left from the header.
  const [editing, setEditing] = useState(false);

  const { data } = forYou;
  // #540: the queue to act on first leads the page. The ages come from the rows
  // on this page, so a queue can look fresher than it is and never staler.
  const order = useMemo(() => {
    if (!data) return [];
    const now = Date.now();
    const age = (iso: string) => Math.max(0, now - new Date(iso).getTime());
    return queueOrder({
      unassignedAgesMillis: [
        ...(data.triage?.conversations ?? []).map((row) => age(row.last_message_at)),
        // A triage task carries no timestamp, so it claims no age.
        ...(data.triage?.tasks ?? []).map(() => 0),
      ],
      waiting: data.waiting_on_you.map((row) => ({
        ageMillis: age(row.last_message_at),
        overdue: row.has_overdue_task,
      })),
      tasks: data.my_tasks.map((row) => ({
        ageMillis: row.due_at ? age(row.due_at) : null,
        overdue: row.overdue,
      })),
    });
  }, [data]);

  function renderDescription() {
    if (forYou.isError) return undefined;
    if (forYou.isPending) {
      return (
        // The Skeleton recipe as a span: the header sets this line in a <p>.
        <span
          aria-hidden
          data-slot="skeleton"
          className="inline-block h-3.5 w-44 animate-pulse rounded-md bg-border dark:bg-accent align-middle"
        />
      );
    }
    if (total > 0) {
      if (selectedLineId) {
        return t(total === 1 ? "inbox.forYouLineWorkOne" : "inbox.forYouLineWorkMany", { count: total });
      }
      return t(total === 1 ? "inbox.forYouWorkOne" : "inbox.forYouWorkMany", { count: total });
    }
    if (selectedLineId) return t("inbox.forYouLineEmpty");
    return hasScheduleDecisions ? undefined : t("inbox.forYouAllCaughtUp");
  }

  return (
    <PageFrame>
      <PageHeader
        className="mb-6"
        title={t("inbox.forYouTitle")}
        description={renderDescription()}
        secondary={
          <>
            {/* Desktop hosts search + bell in the top bar; keep those two here
                only on mobile (which has no top bar) so they aren't duplicated
                on lg+. */}
            <button
              type="button"
              onClick={openCommand}
              aria-label={t("inbox.forYouSearchAria")}
              aria-keyshortcuts="Meta+K Control+K"
              className="grid size-8 place-items-center rounded-[9px] border border-app-line bg-app-paper text-app-muted transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <Search className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
            <span className="lg:hidden">
              <NotificationBell />
            </span>
            {/* #736: arranging the page belongs to this screen, so it stays at
                every width. Outline: For you has no main action of its own. */}
            {forYou.data && (
              <Button
                variant={editing ? "default" : "outline"}
                size="sm"
                aria-pressed={editing}
                onClick={() => setEditing((on) => !on)}
              >
                <LayoutGrid className="size-4" strokeWidth={1.75} aria-hidden />
                <span className={cn(!editing && "max-sm:sr-only")}>
                  {editing ? t("inbox.forYouDoneEditing") : t("inbox.forYouEditLayout")}
                </span>
              </Button>
            )}
          </>
        }
      />

      {lines.length > 1 && (
        <div className="mb-6">
          <SimpleSelect
            ariaLabel={`${t("inbox.forYouQueuePhoneLine")}, ${lineLabel}`}
            className="min-h-11 max-w-full"
            value={lineValue}
            onValueChange={(value) => setLineSelection({ companyId, value })}
            options={lineOptions}
          />
        </div>
      )}

      {/* #310: only while the carriers have it. Above the queue because during
          the wait the queue is empty by definition — texting is the thing that
          fills it, and that is exactly what has not started yet. */}
      <div className="mb-6">
        <WhileYouWait />
      </div>

      <CalendarAttentionPanel sectionId="schedule-decisions" className="mb-6" showLoading={false} />

      {forYou.isError ? (
        <LoadError message={t("inbox.forYouLoadFailed")} onRetry={() => void forYou.refetch()} />
      ) : (forYou.isPending ? (
        <div className="space-y-7">
          <SectionSkeleton />
          <SectionSkeleton />
        </div>
      ) : (
        <ForYouSections
          data={forYou.data}
          order={order}
          editing={editing}
          hasScheduleDecisions={hasScheduleDecisions}
          lineFiltered={selectedLineId !== undefined}
        />
      ))}
    </PageFrame>
  );
}

/**
 * #342 — spam marks that do not look like spam.
 *
 * A spam-marked thread appends silently, never notifies, and is frozen at the
 * moment it was marked, so it sinks in every list including the spam filter
 * itself. For a robotexter that is the point. For a mis-tap it means the
 * customer keeps texting and the business believes they stopped.
 *
 * This strip is the evidence, and it renders NOTHING on almost every day — it
 * lists only the threads whose activity does not look like spam, because a
 * review list full of robotexters is the noise the silence exists to remove.
 * No badge, no push, no count anywhere else: a signal you find, not one that
 * finds you.
 *
 * Applying: Meaningful Highlights (the row says why it is here, not just that
 * it is), Loss Aversion (the framing is the customer you are about to lose).
 */
function SpamReviewSection() {
  const t = useT();
  const review = useSpamReview();
  const items = review.data?.data ?? [];
  if (items.length === 0) return null;

  return (
    <Section label={t("inbox.forYouSectionSpamReview")} count={items.length}>
      {items.map((item) => (
        <SpamReviewRow key={item.conversation_id} item={item} />
      ))}
    </Section>
  );
}

function SpamReviewRow({ item }: { item: SpamReviewItem }) {
  const t = useT();
  const update = useUpdateConversation(item.conversation_id);
  const name = contactDisplayName(item.contact);

  // Say which signal raised it. "4 messages since" alone reads as a counter;
  // "you texted them before marking this" reads as the mistake it probably is.
  const why = item.we_texted_them
    ? t("inbox.forYouSpamWhyTexted")
    : (item.sustained
      ? t("inbox.forYouSpamWhySustained", {
          when: formatTimestamp(item.last_inbound_at, { style: "long", t }),
        })
      : t("inbox.forYouSpamWhyCount", { count: item.inbound_since }));

  return (
    <div className="flex items-center gap-3 border-b border-app-line-soft px-4 py-3 last:border-b-0">
      <Avatar name={name} />
      <Link
        href={`/inbox/${item.conversation_id}`}
        className="min-w-0 flex-1 transition-opacity duration-150 ease-out hover:opacity-80"
      >
        <span className="block truncate text-[13.5px] font-semibold text-app-ink">
          {name}
        </span>
        <span className="mt-0.5 block">
          <Why text={why} warn={item.we_texted_them} />
        </span>
      </Link>
      <Button
        variant="outline"
        size="sm"
        className="h-7 shrink-0 px-2 text-xs"
        disabled={update.isPending}
        onClick={() =>
          update.mutate(
            { is_spam: false },
            {
              onSuccess: () => toast.success(t("inbox.forYouBackInInbox")),
              onError: (e) =>
                toast.error(
                  e instanceof ApiError
                    ? e.message
                    : t("inbox.forYouUndoMarkFailed"),
                ),
            },
          )
        }
      >
        {t("inbox.forYouNotSpam")}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 shrink-0 px-2 text-xs text-app-muted"
        disabled={update.isPending}
        onClick={() =>
          update.mutate(
            { spam_reviewed: true },
            {
              // Not a toast worth celebrating — it says "nothing changed",
              // which is exactly what happened.
              onSuccess: () => toast.success(t("inbox.forYouLeftAsSpam")),
              onError: (e) =>
                toast.error(
                  e instanceof ApiError
                    ? e.message
                    : t("inbox.forYouSaveFailed"),
                ),
            },
          )
        }
      >
        {t("inbox.forYouStillSpam")}
      </Button>
    </div>
  );
}

/** #540's hidden set is still honoured for the five panels the phones can put away. */
function isHideablePanel(id: LayoutPanelId): id is DashboardPanelId {
  return (DASHBOARD_PANEL_IDS as readonly string[]).includes(id);
}

/**
 * The calm, kind empty state (PORTAL-UX §3.1 / §6): every queue is clear. The
 * measures and the call history still show below it, because a caught-up
 * morning is the best moment to look at how the business is doing (#540).
 */
function CaughtUpCard() {
  const t = useT();
  return (
    <div className="rounded-app-card border border-app-line bg-app-paper">
      <EmptyState
        icon={<Check strokeWidth={1.75} />}
        title={t("inbox.forYouAllCaughtUp")}
        description={t("inbox.forYouNewLeadsHere")}
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/inbox">{t("inbox.forYouOpenInbox")}</Link>
          </Button>
        }
      />
    </div>
  );
}

/**
 * #736: a queue taken off the page that still has work in it. Taking a panel
 * away is the member's choice; a customer nobody answered going quiet is not,
 * so the count stays on the page and one tap puts the panel back.
 */
function OffPageWork({
  items,
  onShow,
}: {
  items: readonly { id: LayoutPanelId; count: number }[];
  onShow: (id: LayoutPanelId) => void;
}) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <ul className="divide-y divide-app-line-soft rounded-app-card border border-app-line bg-app-paper">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
          <span className="min-w-0 flex-1 truncate text-[13px] text-app-ink">
            {t("inbox.forYouHiddenQueue", {
              panel: t(PANEL_LABEL_KEYS[item.id]),
              count: item.count,
            })}
          </span>
          <Button variant="outline" size="sm" onClick={() => onShow(item.id)}>
            {t("inbox.forYouShowPanel")}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** #736: what arranging the page offers beyond each panel's own controls. */
function LayoutToolbar({
  addable,
  onAdd,
  onReset,
}: {
  addable: readonly LayoutPanelId[];
  onAdd: (id: LayoutPanelId) => void;
  onReset: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-app-card border border-dashed border-app-line bg-app-inset px-4 py-3">
      <p className="mr-auto min-w-0 text-[13px] text-app-muted">{t("inbox.forYouEditingHint")}</p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm">
            <Plus className="size-4" strokeWidth={1.75} aria-hidden />
            {t("inbox.forYouAddPanel")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          {addable.length === 0 ? (
            <DropdownMenuItem disabled>{t("inbox.forYouAddPanelNone")}</DropdownMenuItem>
          ) : (
            addable.map((id) => (
              <DropdownMenuItem key={id} onSelect={() => onAdd(id)} className="flex-col items-start gap-0.5">
                <span className="text-[13px] font-medium text-app-ink">{t(PANEL_LABEL_KEYS[id])}</span>
                <span className="text-[12px] text-app-muted">{t(PANEL_NOTE_KEYS[id])}</span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="sm" onClick={onReset}>
        <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden />
        {t("inbox.forYouResetLayout")}
      </Button>
    </div>
  );
}

function ForYouSections({
  data,
  order,
  editing,
  hasScheduleDecisions,
  lineFiltered,
}: {
  data: ForYou;
  /** #540: the urgency order, which the default layout follows. */
  order: readonly QueueId[];
  /** #736: the member is arranging the page. */
  editing: boolean;
  hasScheduleDecisions: boolean;
  lineFiltered: boolean;
}) {
  const t = useT();
  // Read off the /v1/me payload the shell already holds, so the page is laid
  // out before it paints rather than rearranged after.
  const hidden = useHiddenPanels();
  const stored = useDashboardLayout();
  const saveLayout = useSetDashboardLayout();
  const saveHidden = useSetHiddenPanels();
  const [announcement, setAnnouncement] = useState("");

  const { waiting_on_you, my_tasks, triage } = data;
  const textAlerts = data.text_alerts ?? [];
  // #293: absent from an older Worker, which is "no reminders".
  const followUps = data.follow_ups ?? [];
  // #306: the heading count is what the section HOLDS; the rows are a page of it.
  const {totals} = data;
  const waitingTotal = totals?.waiting_on_you ?? waiting_on_you.length;
  const tasksTotal = totals?.my_tasks ?? my_tasks.length;
  const triageConvTotal = totals?.triage_conversations ?? triage?.conversations.length ?? 0;
  const triageTaskTotal = totals?.triage_tasks ?? triage?.tasks.length ?? 0;
  const triageCount = triageConvTotal + triageTaskTotal;
  const followUpTotal = totals?.follow_ups ?? followUps.length;

  const queuesEmpty =
    !hasScheduleDecisions &&
    textAlerts.length === 0 &&
    followUps.length === 0 &&
    waiting_on_you.length === 0 &&
    my_tasks.length === 0 &&
    triageCount === 0;

  const layout = stored ?? defaultDashboardLayout(order);
  const entries = layout.panels.filter((entry) => !(isHideablePanel(entry.id) && hidden.includes(entry.id)));
  const onPage = new Set(entries.map((entry) => entry.id));

  const queueCounts: Partial<Record<LayoutPanelId, number>> = {
    follow_ups: followUps.length > 0 ? followUpTotal : 0,
    unassigned: triageCount,
    waiting: waiting_on_you.length > 0 ? waitingTotal : 0,
    tasks: my_tasks.length > 0 ? tasksTotal : 0,
  };
  const offPage = QUEUE_PANEL_IDS.filter((id) => !onPage.has(id) && (queueCounts[id] ?? 0) > 0).map(
    (id) => ({ id, count: queueCounts[id] ?? 0 }),
  );

  const name = (id: LayoutPanelId) => t(PANEL_LABEL_KEYS[id]);
  const commit = (next: DashboardLayout, message: string) => {
    saveLayout.mutate(next);
    setAnnouncement(message);
  };
  const moved = (next: DashboardLayout, id: LayoutPanelId) =>
    commit(
      next,
      t("inbox.forYouPanelMoved", {
        panel: name(id),
        position: next.panels.findIndex((entry) => entry.id === id) + 1,
        count: next.panels.length,
      }),
    );
  const show = (id: LayoutPanelId) => {
    if (layout.panels.some((entry) => entry.id === id)) {
      setAnnouncement(t("inbox.forYouPanelAdded", { panel: name(id) }));
    } else {
      commit(addPanel(layout, id), t("inbox.forYouPanelAdded", { panel: name(id) }));
    }
    if (isHideablePanel(id) && hidden.includes(id)) {
      saveHidden.mutate(hidden.filter((panel) => panel !== id));
    }
  };
  const editingHandlers: BentoEditing = {
    onMove: (id, delta) => moved(movePanel(layout, id, delta), id),
    onMoveTo: (id, target) => moved(movePanelTo(layout, id, target), id),
    onResize: (id) => {
      const current = layout.panels.find((entry) => entry.id === id);
      if (!current) return;
      const size = nextPanelSize(current.size);
      commit(
        resizePanel(layout, id, size),
        t("inbox.forYouPanelResized", { panel: name(id), size: t(PANEL_SIZE_KEYS[size]) }),
      );
    },
    onRemove: (id) => {
      commit(removePanel(layout, id), t("inbox.forYouPanelRemoved", { panel: name(id) }));
      // The phones still read the hidden set, so they put it away too.
      if (isHideablePanel(id) && !hidden.includes(id)) {
        saveHidden.mutate(normaliseHiddenPanels([...hidden, id]));
      }
    },
  };

  const panels: Record<LayoutPanelId, React.ReactNode> = {
    // #293: only ever here because the member asked to be reminded.
    follow_ups: followUps.length > 0 && (
      <Section label={t("inbox.forYouSectionChaseThese")} count={followUpTotal}>
        {followUps.map((item) => (
          <FollowUpRow key={item.conversation_id} item={item} />
        ))}
      </Section>
    ),
    unassigned: triageCount > 0 && (
      <Section label={t("inbox.forYouSectionUnassigned")} count={triageCount}>
        {triage?.conversations.map((item) => (
          <TriageConvRow key={item.conversation_id} item={item} />
        ))}
        {/* Two kinds of thing under one heading, so two footers: one "view
            all" cannot land a reader on the rows they are missing when only
            the other half is truncated. */}
        <Overflow
          shown={triage?.conversations.length ?? 0}
          total={triageConvTotal}
          href="/inbox"
          label={t("inbox.forYouOverflowUnassignedConversations")}
        />
        {triage?.tasks.map((task) => (
          <TriageTaskRow key={task.task_id} task={task} />
        ))}
        <Overflow
          shown={triage?.tasks.length ?? 0}
          total={triageTaskTotal}
          href="/tasks"
          label={t("inbox.forYouOverflowAllTasks")}
        />
      </Section>
    ),
    waiting: waiting_on_you.length > 0 && (
      <Section label={t("inbox.forYouSectionWaiting")} count={waitingTotal}>
        {waiting_on_you.map((item) => (
          <WaitingRow key={item.conversation_id} item={item} />
        ))}
        {/* /inbox?assignee=me is a SUPERSET of this section, so the link is a
            place to continue, not "the other 43". */}
        <Overflow
          shown={waiting_on_you.length}
          total={waitingTotal}
          href="/inbox?assignee=me"
          label={t("inbox.forYouOverflowRestInInbox")}
        />
      </Section>
    ),
    tasks: my_tasks.length > 0 && (
      <Section label={t("inbox.forYouSectionTasks")} count={tasksTotal}>
        {my_tasks.map((task) => (
          <TaskRow key={task.task_id} task={task} />
        ))}
        {/* Bare /tasks is List · Open · Mine, the exact match for this section. */}
        <Overflow
          shown={my_tasks.length}
          total={tasksTotal}
          href="/tasks"
          label={t("inbox.forYouOverflowOpenTasks")}
        />
      </Section>
    ),
    // #287: money a customer was asked for and has not answered.
    money_owed: <MoneyOwedSection />,
    outstanding_quotes: <OutstandingQuotesSection />,
    recent_calls: <RecentCallsSection />,
    // #239: the claim we sell, measured.
    response_time: <ResponseTimeCard />,
    // #354: absent entirely until there is something true to say.
    pipeline: <PipelineCard />,
    // #313: whether the answers landed, beside how fast they came.
    satisfaction: <SatisfactionCard />,
    // #301: where customers came from, the slower question.
    lead_sources: <LeadSourcesCard />,
  };

  return (
    <div className="space-y-6">
      {/* #342: the one strip whose absence is the whole problem it solves;
          read before anything else. */}
      <SpamReviewSection />
      {textAlerts.length > 0 && (
        <Section label={t("inbox.forYouTextAlerts")} count={textAlerts.length}>
          {textAlerts.map((item) => (
            <TextAlertRow key={`${item.conversation_id}:${item.kind}`} item={item} />
          ))}
        </Section>
      )}
      {queuesEmpty && !lineFiltered && <CaughtUpCard />}
      <OffPageWork items={offPage} onShow={show} />
      {editing && (
        <LayoutToolbar
          addable={LAYOUT_PANEL_IDS.filter((id) => !onPage.has(id))}
          onAdd={show}
          onReset={() => {
            saveLayout.mutate(null);
            if (hidden.length > 0) saveHidden.mutate([]);
          }}
        />
      )}
      <BentoLayout
        cells={entries.map((entry) => ({ id: entry.id, size: entry.size, node: panels[entry.id] }))}
        editing={editing ? editingHandlers : undefined}
      />
      {/* #288: after the work and the owner's own results, so the ask lands
          as earned rather than as an interruption. */}
      <ReferralAsk />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
