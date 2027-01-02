import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { billingCurrencyOf, conversationLead, formatMoney, LINES_IN_SIGHT, linesOf, onTheWay, QUIET_LEADS, roleHasCapability } from "@loonext/shared";
import type { Lead } from "@loonext/shared";

import { assigneeNames, isAssignedTo, taskAssigneeIds } from "@/components/tasks/task-assignees";
import { useTaskClock } from "@/components/tasks/task-clock";
import type { TaskClock } from "@/components/tasks/task-clock";
import { useTellThem, useTold } from "@/components/tasks/task-on-my-way";
import { byDone, formatTaskClock, formatWhen, groupTasks, taskGroup, taskLine, taskWhen, upperFirst, visitWhen } from "@/components/tasks/task-when";
import { useBookPickedTime } from "@/components/tasks/use-book-picked";
import { useMemberNames } from "@/components/inbox/member-avatar";
import type { LeadTone } from "@/components/thread/lead-tone";
import { onMyWayChoices, useOnMyWay } from "@/components/thread/on-my-way";
import { disputeNote, isLate, leadState, owedTitle } from "@/components/thread/payment-lines";
import { pinnedSnippet } from "@/components/thread/pinned-banner";
import { quotePrice } from "@/components/thread/quote-prices";
import { toBillTitle } from "@/components/thread/to-bill";
import type { Money, NextAction } from "@/components/thread/use-money";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { readCoveredThrough } from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { useConversationNotes, useMessages } from "@/lib/api/messages";
import { usePaymentRequests } from "@/lib/api/payments";
import { nextReminder, useQuotes } from "@/lib/api/quotes";
import { useConversationTasks, useTask, useToggleTaskDone } from "@/lib/api/tasks";
import type { ChecklistTask, ConversationDetail, Message } from "@/lib/api/types";
import { pickedTime, useVisitOffers } from "@/lib/api/visit-offers";
import type { VisitOffer } from "@/lib/api/visit-offers";
import { useActiveCompany } from "@/lib/company/provider";
import { failedTitle } from "@/lib/failed-text";
import { useNow } from "@/lib/use-now";

/** Two lines of a phone, so the arrow after a long note's words is never cut off. */
const NOTE_WORDS = 76;

/** What the line under a customer's name says, with the one button for it (D245). */
export interface LeadLine {
  id: string;
  /** It can wait, so it is said without a colour or a button. */
  quiet?: boolean;
  /** Somebody is expected at the customer's, rather than having something to finish. */
  visit?: boolean;
  /** The detail is a reason to look before pressing. */
  warns?: boolean;
  /** What the customer was told about today, which is then the title. */
  told?: "holds" | "outdated";
  tone: LeadTone;
  title: string;
  detail: string;
  action?: NextAction;
}

export interface Work {
  /** Null when no money and no task is open, and nobody left a note to see. */
  lead: LeadLine | null;
  /** Open ones first, soonest first, then the done ones. */
  tasks: ChecklistTask[];
  /** Said yes to with no day yet. The money already lists it, with the way to book it. */
  sold: ReadonlySet<string>;
  /** Times the customer was offered, by the task they are for. */
  offers: ReadonlyMap<string, VisitOffer>;
  tasksFailed: boolean;
  retryTasks: () => void;
  notes: Message[];
  openNote: (noteId: string) => void;
  setDone: (task: ChecklistTask, done: boolean) => void;
  /** Leaves "Running late", while it is open. */
  handleCloseLate: (() => void) | null;
}

const later = (a: string | null | undefined, b: string | null | undefined): string | null =>
  [a, b].filter((at) => typeof at === "string").toSorted((x, y) => Date.parse(x) - Date.parse(y)).at(-1) ?? null;

const money = (row: { amount_cents: number; currency: string }, t: Translate) => {
  const currency = billingCurrencyOf(row.currency);
  // An amount stays in one piece where the line has to wrap.
  return formatMoney(row.amount_cents, currency, currency, t.locale).replaceAll(" ", "\u00A0");
};

/** Marks a task done, or takes that back, with an Undo once it has saved. */
export function useTaskDone(conversationId: string) {
  const t = useT();
  const toggle = useToggleTaskDone(conversationId);
  return function setDone(task: Pick<ChecklistTask, "id" | "message_id">, done: boolean) {
    toggle.mutate(
      { taskId: task.id, messageId: task.message_id, done },
      {
        onError: (error) => toast.error(error instanceof ApiError ? error.message : t("contacts.taskUpdateFailed")),
        onSuccess: () => {
          if (!done) return;
          undoableToast({
            undoLabel: t("thread.undo"),
            message: t("contacts.taskMarkedDone"),
            onUndo: () => setDone(task, false),
          });
        },
      },
    );
  };
}

/**
 * Everything about a customer that is not a text: the money, the tasks and the
 * notes, and which one of them needs somebody now. The line under the name and
 * the panel behind it both read this, so they can't disagree.
 */
export function useWork({
  conversation,
  money: held,
  contactLocale,
  canText,
  wide = false,
  onShowNote,
}: {
  conversation: ConversationDetail;
  money: Money;
  contactLocale: string | null;
  /** They can be texted from here, so "On my way" can go out. */
  canText: boolean;
  /** Beside the list there is room for wider texts, and so for about twice as much of the conversation. */
  wide?: boolean;
  onShowNote: (noteId: string) => void;
}): Work {
  const t = useT();
  const { id } = conversation;
  const { userId, role } = useActiveCompany();
  const canWrite = roleHasCapability(role, "conversations.note");
  const names = useMemberNames();
  const payments = usePaymentRequests(id).data?.payment_requests ?? [];
  const quotes = useQuotes(id).data?.data ?? [];
  // An answer is listed before newer times for the same task, so it is the one that stays.
  const offers = new Map(useVisitOffers({ conversationId: id }).toReversed().map((offer) => [offer.task_id, offer]));
  const { book, isBooking } = useBookPickedTime();
  const checklist = useConversationTasks(id);
  const everyNote = useConversationNotes(id).notes;
  const newest = useMessages(id).data?.pages[0]?.data ?? [];
  const company = useCompany();
  const goingThere = useOnMyWay(id, onMyWayChoices(contactLocale, company.data?.locale ?? null));
  const setDone = useTaskDone(id);
  // What was new when it was opened stays new until it is left.
  const seenUntil = useRef(later(conversation.last_read_at, readCoveredThrough(id, userId))).current;
  const [seenNote, setSeenNote] = useState<string | null>(null);
  const [isLateOpen, setIsLateOpen] = useState(false);

  // It changes by itself: a visit gets under way while the screen is open.
  const clock = useTaskClock(new Date(useNow()));
  const { now } = clock;
  const tasks = checklist.data?.data ?? [];
  const open = groupTasks(tasks.filter((task) => !task.done), clock)
    .flatMap(({ rows }) => rows.map(({ task }) => task as ChecklistTask));
  // A note that became a task is that task here, so it isn't said twice.
  const taskNotes = new Set(tasks.map((task) => task.message_id));
  const notes = everyNote.filter((note) => !taskNotes.has(note.id));
  const newestNote = notes.find((note) => note.sent_by_user_id !== userId);

  /** About how many lines of a phone's screen were written after something. */
  const linesSince = (at: string) => newest
    .filter((row) => Date.parse(row.created_at) > Date.parse(at))
    .reduce((lines, row) => lines + linesOf(row.body, (row.attachments?.length ?? 0) > 0), 0) / (wide ? 2 : 1);
  /** The text itself says so and offers to send it again, so while it can be seen nothing else does. */
  const canSee = (messageId: string) => newest.some((row) => row.id === messageId && linesSince(row.created_at) < LINES_IN_SIGHT);

  const lead = conversationLead({
    now: now.toISOString(),
    seen_until: seenUntil,
    payments: payments.map((row) => ({ id: row.id, state: leadState(row), paid_at: row.paid_at, late: isLate(row, now.getTime()), undelivered: Boolean(row.failed_text) })),
    quotes: quotes.map((quote) => ({
      id: quote.id,
      status: quote.effective_status,
      to_book: Boolean(quote.task && !quote.task.booked && !offers.has(quote.task.id)),
      to_bill: Boolean(quote.to_bill_cents),
      can_send: quote.allowed_actions?.includes("send") ?? false,
      can_remind: (quote.allowed_actions?.includes("remind") ?? false) && !nextReminder(quote, now.getTime()),
      undelivered: Boolean(quote.failed_text),
    })),
    tasks: open.map((task) => {
      const when = taskWhen(task, clock);
      const group = taskGroup(task, when, clock);
      return { id: task.id, today: group === "today", today_at: group === "today" ? when?.at ?? null : null, overdue: group === "overdue" };
    }),
    offers: open.flatMap((task) => {
      const offer = offers.get(task.id);
      return offer ? [{ task_id: task.id, picked: offer.picked !== null }] : [];
    }),
    note: newestNote && newestNote.id !== seenNote
      ? { id: newestNote.id, created_at: newestNote.created_at, lines_since: linesSince(newestNote.created_at) }
      : null,
  });

  const visitToday = lead?.kind === "today" ? open.find((task) => task.id === lead.id && taskWhen(task, clock)?.booked) : undefined;
  // The visit knows what the customer still expects, and whether this person can say that they run late (D313).
  const read = useTask(visitToday?.id ?? "", { enabled: visitToday !== undefined }).data?.on_my_way;
  const trip = useTold(visitToday?.id ?? "", read);
  const isVoid = Boolean(read?.expected);
  const { forget } = goingThere;
  useEffect(() => { if (isVoid) forget(); }, [isVoid, forget]);
  // Whoever told them so in a text, which everybody here can see.
  const coming = isVoid ? null : onTheWay(newest, now.toISOString());
  const tellThem = useTellThem(visitToday?.id ?? "");
  const sayLate = trip?.late ? { id: "late", label: t("tasks.planLate"), onSelect: () => setIsLateOpen(true) } : undefined;
  const onlyLate = sayLate && { label: sayLate.label, actions: [sayLate] };

  const who = (task: ChecklistTask) => crewLine(task, names, userId, t);
  /** "8:30 PM", on one line. */
  const timeOfDay = (at: string) => formatTaskClock(new Date(at), clock, t).replaceAll(" ", "\u00A0");
  const lineOf = (lineId: string) => held.lines.find((line) => line.id === lineId);
  const moneyStep = (lineId: string) => lineOf(lineId)?.main;
  const doneStep = (task: ChecklistTask): NextAction | undefined => canWrite
    ? { label: t("tasks.markDone"), actions: [{ id: "done", label: t("tasks.markDone"), onSelect: () => setDone(task, true) }] }
    : undefined;

  /** Everything they owe, so nobody takes the first amount for all of it. */
  const owed = payments.filter((row) => row.state === "requested" || row.allowed_actions?.includes("mark_paid"));

  function say({ kind, id: about, under_way: underWay }: Lead): LeadLine | null {
    const quiet = QUIET_LEADS.has(kind);
    const payment = payments.find((row) => row.id === about);
    const undelivered = kind === "undelivered" && (payment ?? quotes.find((row) => row.id === about));
    if (undelivered) {
      return {
        id: about,
        tone: "failed",
        title: t(failedTitle(payment ? "request" : "quote", undelivered.failed_text), { amount: payment ? money(undelivered, t) : quotePrice(undelivered, t) }),
        detail: undelivered.description,
        action: undelivered.failed_text?.send_again && !canSee(undelivered.failed_text.message_id) ? moneyStep(about) : undefined,
      };
    }
    if (payment) {
      const amount = money(payment, t);
      if (kind === "paid") {
        return { id: about, tone: "good", title: t("thread.leadPaid", { amount }), detail: payment.description };
      }
      if (kind === "disputed") {
        return {
          id: about,
          tone: "late",
          title: t("thread.leadDisputed", { amount }),
          detail: payment.dispute ? disputeNote(payment.dispute, t) : payment.description,
          action: moneyStep(about),
        };
      }
      if (owed.length > 1 || quiet) {
        const total = owed.reduce((sum, row) => sum + row.amount_cents, 0);
        return {
          id: owed.length > 1 ? "owed" : about,
          quiet,
          tone: quiet ? "plain" : "late",
          title: t("payments.owes", { amount: money({ amount_cents: total, currency: payment.currency }, t) }),
          detail: owed.length > 1
            ? t("thread.leadAndMore", { what: payment.description, count: owed.length - 1 })
            : payment.description,
        };
      }
      return {
        id: about,
        tone: "late",
        title: owedTitle(payment, now.getTime(), t),
        detail: payment.description,
        action: moneyStep(about),
      };
    }
    const quote = quotes.find((row) => row.id === about);
    if (quote) {
      const amount = quotePrice(quote, t);
      // Where it stands says whether to chase them. The work is one press away.
      if (quiet) return { id: about, quiet, tone: "plain", title: t("quotes.lineFor", { amount }), detail: lineOf(about)?.state || quote.description };
      if (kind === "to_bill") {
        return { id: about, tone: "good", title: toBillTitle(quote, quote.to_bill_cents ?? 0, t), detail: quote.description, action: moneyStep(about) };
      }
      const title = kind === "to_book" ? "thread.leadSaidYes" : (kind === "draft" ? "thread.leadNotSent" : "thread.leadNoAnswer");
      return {
        id: about,
        tone: kind === "to_book" ? "good" : "plain",
        title: t(title, { amount }),
        detail: quote.description,
        action: moneyStep(about),
      };
    }
    const task = open.find((row) => row.id === about);
    const offer = offers.get(about);
    if (task && offer && (kind === "picked" || kind === "offered")) {
      const line = offerLine(offer, clock, t);
      if (quiet) return { id: about, quiet, tone: "plain", title: task.title, detail: line };
      // Not free then: another time or other people first, and the form has both.
      const label = t(offer.clash ? "tasks.bookTime" : "tasks.offerBook");
      const onSelect = () => (offer.clash ? held.bookTask(task.id) : book(offer.id));
      return {
        id: about,
        tone: offer.clash ? "plain" : "good",
        title: line,
        warns: offer.clash,
        detail: offer.clash ? t("tasks.offerBusy") : task.title,
        action: canWrite && canText ? { label, busy: isBooking, actions: [{ id: "book", label, onSelect }] } : undefined,
      };
    }
    const when = task && taskWhen(task, clock);
    if (task && quiet) {
      return { id: about, quiet, visit: when?.booked, tone: "plain", title: task.title, detail: taskLine(task, who(task), clock, t) };
    }
    if (task && when) {
      const said = formatWhen(when, clock, t);
      if (kind === "overdue") {
        return {
          id: about,
          visit: when.booked,
          tone: "late",
          title: t(when.booked ? "thread.leadWasBooked" : "thread.leadWasDue", { when: said }),
          detail: task.title,
          action: doneStep(task),
        };
      }
      const crew = who(task);
      const day = when.booked ? upperFirst(said) : t("tasks.dueWhen", { when: said });
      const mine = taskAssigneeIds(task).length === 0 || isAssignedTo(task, userId);
      const expected = trip?.expected;
      if (expected) {
        return {
          id: about,
          visit: true,
          told: "outdated",
          tone: "late",
          title: t(expected.by === userId ? "tasks.stillExpectsYou" : "tasks.stillExpects", {
            name: names.get(expected.by) ?? t("tasks.aTeammate").toLowerCase(), time: timeOfDay(expected.there_at),
          }),
          // The time it has now, which is what they don't know. Whoever goes there is in the line above.
          detail: taskLine(task, "", clock, t),
          action: trip.tell ? tellThem : (canText && trip.choices.length > 0 ? { ...goingThere.action, instead: sayLate } : onlyLate),
        };
      }
      if (coming?.driving) {
        return {
          id: about,
          visit: when.booked,
          told: "holds",
          tone: "today",
          title: t(coming.by === userId ? "thread.leadYouOnTheWay" : "thread.leadOnTheWay", {
            name: names.get(coming.by) ?? t("tasks.aTeammate"), time: timeOfDay(coming.there_at),
          }),
          detail: task.title,
          // Nobody is there yet, so there is nothing to mark done.
          action: onlyLate,
        };
      }
      const left = coming !== null || goingThere.sent;
      const goes = canText && mine && !underWay && !left;
      const ahead = when.booked && !underWay && !left;
      return {
        id: about,
        visit: when.booked,
        tone: "today",
        title: crew ? `${day}, ${crew}` : day,
        detail: task.title,
        action: goes ? { ...goingThere.action, instead: sayLate } : (ahead ? undefined : doneStep(task)),
      };
    }
    const note = notes.find((row) => row.id === about);
    if (!note) return null;
    const author = note.sent_by_user_id ? names.get(note.sent_by_user_id) : undefined;
    const words = `${author ?? t("tasks.aTeammate")}: ${pinnedSnippet(note).replaceAll(/\s+/g, " ")}`;
    return {
      id: about,
      tone: "note",
      title: words.length > NOTE_WORDS ? `${words.slice(0, NOTE_WORDS - 1).trimEnd()}…` : words,
      detail: "",
    };
  }

  return {
    lead: lead && say(lead),
    tasks: [...open, ...tasks.filter((task) => task.done).toSorted(byDone)],
    sold: new Set(open.filter((task) => !taskWhen(task, clock) && held.lines.some((line) => line.toBook === task.id)).map((task) => task.id)),
    offers,
    tasksFailed: checklist.isLoadingError,
    retryTasks: () => void checklist.refetch(),
    // Pinned ones first, as they are above the texts on a phone; finished ones last.
    notes: notes.toSorted((a, b) => noteRank(a) - noteRank(b)),
    /** To where it was written. From then on it is no news. */
    openNote: (noteId: string) => {
      setSeenNote(noteId);
      onShowNote(noteId);
    },
    setDone,
    handleCloseLate: isLateOpen ? () => setIsLateOpen(false) : null,
  };
}

/** "Waiting for them to pick", or the one they picked. */
export function offerLine(offer: VisitOffer, clock: TaskClock, t: Translate): string {
  const picked = pickedTime(offer);
  return picked ? t("tasks.offerPicked", { when: formatWhen(visitWhen(picked.starts_at, clock), clock, t) }) : t("tasks.offerWaiting");
}

/** Who has it, by name: "Sam and you". Somebody who works alone knows that it's theirs. */
export function crewLine(task: ChecklistTask, names: ReadonlyMap<string, string>, userId: string, t: Translate): string {
  const ids = taskAssigneeIds(task);
  if (names.size <= 1 && ids.every((id) => id === userId)) return "";
  const crew = assigneeNames(task, names, t("tasks.aTeammate")).map((name, at) => (ids[at] === userId ? t("thread.you") : name));
  return new Intl.ListFormat(t.locale, { style: "long", type: "conjunction" }).format(crew);
}
const noteRank = (note: Message) => (note.done_at ? 2 : (note.pinned_at ? 0 : 1));
