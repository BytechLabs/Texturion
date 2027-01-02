/**
 * What the line under a customer's name says (D245): the one thing in this
 * conversation that needs somebody now or, when nothing does, what comes next.
 * The website and both phone apps turn what they have loaded into facts, and
 * this picks from them.
 *
 * `vectors/conversation-lead.json` holds the cases; `ConversationLead.kt` and
 * `ConversationLead.swift` run the same ones.
 */

/** How long after today's work was to start the question turns from "on my way" to "is it done". */
export const WORK_UNDER_WAY_MINUTES = 30;

/** About how many lines of a conversation a phone shows. */
export const LINES_IN_SIGHT = 26;

/** About how many lines a text or note takes up on a phone, with its photo and the space around it. */
export function linesOf(body: string, hasMedia: boolean): number {
  return 2 + Math.ceil(body.length / 32) + (hasMedia ? 8 : 0);
}

export type LeadKind =
  | "disputed"
  | "today"
  | "undelivered"
  | "picked"
  | "to_book"
  | "to_bill"
  | "owed"
  | "overdue"
  | "note"
  | "paid"
  | "draft"
  | "unanswered"
  | "offered"
  | "next"
  | "asked"
  | "sent";

/** These can wait: said quietly, with no colour and no button. */
export const QUIET_LEADS: ReadonlySet<LeadKind> = new Set(["offered", "next", "asked", "sent"]);

export interface Lead {
  kind: LeadKind;
  /** The payment, quote, task or note it is about. */
  id: string;
  /** Only for today's work: whether it should have begun by now. */
  under_way?: boolean;
}

export interface LeadFacts {
  now: string;
  /** The last time this person had the conversation open before now. Null when they never did. */
  seen_until: string | null;
  payments: readonly {
    id: string;
    state: string;
    paid_at: string | null;
    /** Still owed, and long enough that a reminder is allowed or was sent. */
    late: boolean;
    /** The text that asked for it never arrived. */
    undelivered: boolean;
  }[];
  quotes: readonly {
    id: string;
    status: string;
    /** They said yes, and the work has no day and no times offered for it. */
    to_book: boolean;
    /** The work is done, and nobody asked for all of its money (D338). */
    to_bill: boolean;
    can_send: boolean;
    can_remind: boolean;
    /** The text with it never arrived. */
    undelivered: boolean;
  }[];
  /** The open ones, soonest first. */
  tasks: readonly {
    id: string;
    /** Booked or due today, and the time when it has one. */
    today: boolean;
    today_at: string | null;
    overdue: boolean;
  }[];
  /** Times they were texted for a visit (D277), while the task still waits for one. */
  offers?: readonly {
    task_id: string;
    /** They answered with one that couldn't be booked by itself. */
    picked: boolean;
  }[];
  /** The newest note somebody else wrote, and how many lines came after it. */
  note: { id: string; created_at: string; lines_since: number } | null;
}

const after = (at: string | null, than: string | null) =>
  at !== null && (than === null || Date.parse(at) > Date.parse(than));

/** The most pressing thing, then what comes next. Null when no money and no task is open. */
export function conversationLead(facts: LeadFacts): Lead | null {
  const now = Date.parse(facts.now);
  const work = facts.tasks.find((task) => task.today);
  const underWay = work?.today_at ? now - Date.parse(work.today_at) >= WORK_UNDER_WAY_MINUTES * 60_000 : false;
  // One that can still be read below isn't said again.
  const news = facts.note && facts.note.lines_since >= LINES_IN_SIGHT && after(facts.note.created_at, facts.seen_until)
    ? facts.note
    : undefined;

  const offered = (picked: boolean) => {
    const offer = facts.offers?.find((entry) => entry.picked === picked);
    return offer && { id: offer.task_id };
  };

  const candidates: [LeadKind, { id: string } | undefined][] = [
    ["disputed", facts.payments.find((payment) => payment.state === "disputed")],
    ["today", work],
    // They were never asked, whatever else the payment or the quote says. The list under it starts with the same one.
    ["undelivered", facts.payments.find((payment) => payment.undelivered) ?? facts.quotes.find((quote) => quote.undelivered)],
    ["picked", offered(true)],
    ["to_book", facts.quotes.find((quote) => quote.to_book)],
    ["to_bill", facts.quotes.find((quote) => quote.to_bill)],
    ["owed", facts.payments.find((payment) => payment.late)],
    ["overdue", facts.tasks.find((task) => task.overdue)],
    ["note", news],
    ["paid", facts.payments.find((payment) => payment.state === "paid" && after(payment.paid_at, facts.seen_until))],
    ["draft", facts.quotes.find((quote) => quote.status === "draft" && quote.can_send)],
    ["unanswered", facts.quotes.find((quote) => quote.can_remind)],
    ["offered", offered(false)],
    ["next", facts.tasks[0]],
    ["asked", facts.payments.find((payment) => payment.state === "requested")],
    ["sent", facts.quotes.find((quote) => quote.status === "sent" || quote.status === "viewed")],
  ];
  const first = candidates.find(([, about]) => about !== undefined);
  if (!first?.[1]) return null;
  const [kind, about] = first;
  return kind === "today" ? { kind, id: about.id, under_way: underWay } : { kind, id: about.id };
}
