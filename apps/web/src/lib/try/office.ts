import { visitOfferTexts } from "@loonext/shared";
import type { DashboardLayout, Locale } from "@loonext/shared";

import { tryWords } from "@/i18n/sample-business";
import { dayFromKey, mondayOf, shiftDay } from "@/components/tasks/day-keys";
import { addMinutes } from "@/components/tasks/planner-data";
import type { DayMove, FilledWeek, PlannerBooking, PlannerWeek } from "@/components/tasks/planner-data";
import type {
  Call, ChecklistTask, CompanyAiSettings, ContactListItem, ConversationDetail, ConversationListItem, ConversationSnippet, ForYou, Me, MemberThreadState, Message, OptOut, ReplySuggestions, SearchResult, Tag, Task, TaskDetail, TaskFeedPerson, TaskRelation, Template,
} from "@/lib/api/types";
import type { RepeatRequest } from "@/components/tasks/task-planning";
import type { TaskAddressInput } from "@/lib/api/tasks";
import type { ActivityItem } from "@/lib/api/record-activity";
import type { ScheduledMessage } from "@/lib/api/scheduled-messages";
import type { TrashKind, TrashRow } from "@/lib/api/trash";
import type { BookedOffer, OfferedTime, OfferPreview, VisitOffer } from "@/lib/api/visit-offers";

import { isWeekend, minutesAgo, momentOf, nextThursday, today, workDay, zone } from "./clock";
import { DAY, tryCompany } from "./company";
import { leadSources, payoutAccount, pipeline, responseTime, satisfaction, usage } from "./figures";
import { COMPANY, FIRST, NUMBER, YOU } from "./ids";
import { comesBackOn, repeatOf, TaskExtras } from "./task-extras";

const SAM = "30000000-0000-4000-8000-000000000002";
const JO = "30000000-0000-4000-8000-000000000003";

/** How long a customer takes to read and answer here. */
const DELIVERED_MS = 900;
const ANSWERS_MS = 3200;

type Customer = ContactListItem;
type Booking = Omit<PlannerBooking, "warning">;
type Work = Task & { assignee_ids: string[]; labels: Tag[]; checklist: NonNullable<Task["checklist"]> };
type Thread = ConversationListItem & { messages: Message[]; replies: string[]; drafts: string[]; read_at: string };
/** Times a customer was texted for a visit, with who would go. */
type Offer = { id: string; task_id: string; conversation_id: string; people: string[]; times: OfferedTime[]; picked: number | null };
/** Something thrown away: what the trash shows of it, and its way back. */
type Thrown = { row: TrashRow; back: () => void };
type Params = URLSearchParams;
type Body = Record<string, unknown>;
type Answer = (ids: string[], params: Params, body: Body) => unknown;

const UUID = /^[\da-f]{8}-/;

/** What the sample business doesn't do. The reader sees the sentence of `key`. */
export class NotHereError extends Error {
  readonly status: number;
  readonly key: string;
  constructor(status: number, key: string) {
    super(key);
    this.name = "NotHereError";
    this.status = status;
    this.key = key;
  }
}
const notFound = () => new NotHereError(404, "misc.notFoundHeading");

function rowOf<T extends { id: string }>(rows: T[], id: string | null | undefined): T {
  const row = rows.find((one) => one.id === id);
  if (!row) throw notFound();
  return row;
}

const asText = (value: unknown): string => (typeof value === "string" ? value : "");
const page = <T,>(data: T[]) => ({ data, next_cursor: null });
const newest = <T,>(rows: T[], when: (row: T) => string) => rows.toSorted((a, b) => when(b).localeCompare(when(a)));

/** Lists that stay empty here. */
const NOTHING = [
  "/v1/blocked-senders", "/v1/invites/mine", "/v1/lead-sources", "/v1/notifications", "/v1/spam-review", "/v1/contacts/duplicates",
  "/v1/contacts/:id/activity", "/v1/contacts/:id/attachments", "/v1/conversations/:id/arrived", "/v1/conversations/:id/attachments",
  "/v1/conversations/:id/events",
];

const nextDays = (from: string, count: number) =>
  Array.from({ length: count }, (_, index) => shiftDay(from, index)).filter((day) => !isWeekend(day));

const isFree = (taken: Booking[], { assignee_id, date, start, end }: Omit<Booking, "id" | "task_id">) =>
  !taken.some((one) => assignee_id !== null && one.assignee_id === assignee_id && one.date === date && one.start < end && start < one.end);

function lastWords(thread: Thread): ConversationSnippet | null {
  const last = thread.messages.at(-1);
  if (!last) return null;
  const { id, direction, body, created_at, automated } = last;
  return { id, direction, body, created_at, automated, has_attachments: false, attachment_count: 0, attachment_kind: null, failed: false };
}

function finish(task: Work, done: boolean) {
  task.done_at = done ? minutesAgo(0) : null;
  task.done_by_user_id = done ? YOU : null;
}

/** Put aside until later. */
const isAsleep = ({ snoozed_until }: Thread): boolean => Boolean(snoozed_until && snoozed_until > minutesAgo(0));

function wake(thread: Thread) {
  Object.assign(thread, { snoozed_until: null, snooze_note: null, snooze_kind: null });
}

function hear(thread: Thread, change: MemberThreadState): MemberThreadState {
  const { muted, muted_until, followed } = Object.assign(thread, change);
  return { muted, muted_until, followed };
}

/** The hours of these days that are still to come, two at a time. */
function slotsOn(days: string[]) {
  return days.flatMap((date) => [["08:00", "10:00"], ["10:00", "12:00"], ["13:00", "15:00"], ["15:00", "17:00"]]
    .filter(([start]) => momentOf(date, start) > minutesAgo(0)).map(([start, end]) => ({ date, start, end })));
}

function read(thread: Thread, unread: boolean) {
  thread.unread = unread;
  if (!unread) thread.read_at = minutesAgo(0);
  return { conversation_id: thread.id, user_id: YOU, last_read_at: thread.read_at };
}

function checklist(task: Work, change: (lines: Work["checklist"]) => Work["checklist"]) {
  task.checklist = change(task.checklist);
  return { checklist: task.checklist };
}

/**
 * A plumbing business that lives in this tab, and answers what the app asks the way the server does.
 * Nothing leaves the browser, and closing the page forgets it.
 */
export class Office {
  private made = 0;
  private layout: DashboardLayout | null = null;
  private readonly words;
  private readonly people;
  private readonly customers: Customer[] = [];
  private readonly threads: Thread[] = [];
  private readonly tags: Tag[];
  private readonly tasks: Work[] = [];
  private readonly extras = new TaskExtras();
  /** The next one of each repeating task that is done. */
  private readonly nextTasks = new Map<string, Work>();
  private bookings: Booking[] = [];
  private readonly calls: Call[] = [];
  private readonly waiting: ScheduledMessage[] = [];
  private offers: Offer[] = [];
  private bin: Thrown[] = [];
  private lou: CompanyAiSettings;
  private readonly templates: Template[];

  private readonly locale: Locale;
  private readonly tell: (event: string, payload: Body) => void;

  /** `tell` lets the open pages know that something changed, the way the server does. */
  constructor(locale: Locale, tell: (event: string, payload: Body) => void) {
    this.locale = locale;
    this.tell = tell;
    this.words = tryWords(locale);
    this.people = [
      { user_id: YOU, display_name: this.words.you, role: "owner" as const },
      { user_id: SAM, display_name: "Sam Rivera", role: "member" as const },
      { user_id: JO, display_name: "Jo Tremblay", role: "member" as const },
    ];
    this.tags = [
      { id: this.id(), name: this.words.tags.booked, color: "#15803D" },
      { id: this.id(), name: this.words.tags.quote, color: "#0E7490" },
      { id: this.id(), name: this.words.tags.regular, color: "#7C3AED" },
    ];
    this.templates = this.words.templates.map(({ name, body }) => ({
      id: this.id(), name, body, created_by: YOU, created_at: minutesAgo(DAY), updated_at: minutesAgo(DAY), updated_by: null, updated_by_name: null,
    }));
    this.lou = {
      enrich_task_address: true, enrich_task_due: true, suggest_replies: true, business_description: this.words.about, transcribe_voicemail: true,
      voicemail_intake: true, call_wrapup: false, summarize_threads: false,
    };
    this.open();
  }

  /** The same for the same record every time, so a page opened again finds it. */
  private id(): string {
    this.made += 1;
    return `${String(this.made).padStart(8, "0")}-0000-4000-8000-000000000000`;
  }

  private open() {
    const { leak, shower, boiler, drain, done, pickUp, tap, past } = this.words;
    const [booked, quote, regular] = this.tags;

    const maria = this.customer("Maria Alvarez", "0111", 6, { address: leak.address });
    const tom = this.customer("Tom Becker", "0122", 50, { address: shower.address });
    const priya = this.customer("Priya Natarajan", "0133", 200, { address: boiler.address, business_name: boiler.business });
    const ben = this.customer("Ben Okafor", "0144", 115);
    const grace = this.customer("Grace Lindholm", "0155", 2 * DAY, { address: done.address });
    const owen = this.customer("Owen Clarke", "0166", 3 * DAY);
    priya.tags = [regular];

    const leaking = this.thread(maria, { id: FIRST, status: "new", unread: true, replies: leak.replies, drafts: leak.drafts });
    this.message(leaking, { direction: "inbound", body: leak.texts[0], created_at: minutesAgo(6) });

    const valve = this.thread(tom, { status: "open", assigned_user_id: YOU, tags: [quote], replies: shower.replies, drafts: shower.drafts });
    this.message(valve, { direction: "outbound", body: shower.offer, sent_by_user_id: SAM, created_at: minutesAgo(DAY + 30) });
    const yes = this.message(valve, { direction: "inbound", body: shower.yes, created_at: minutesAgo(50) });

    const yearly = this.thread(priya, { status: "waiting", assigned_user_id: JO, tags: [booked], replies: boiler.replies, drafts: boiler.drafts });
    this.message(yearly, { direction: "outbound", body: boiler.booked.replace("{day}", this.weekday(workDay(1))), sent_by_user_id: YOU, created_at: minutesAgo(230) });
    this.message(yearly, { direction: "inbound", body: boiler.yes, created_at: minutesAgo(200) });
    this.message(yearly, { direction: "note", body: boiler.note, sent_by_user_id: JO, created_at: minutesAgo(190) });

    const drains = this.thread(ben, { status: "new", replies: drain.replies, drafts: drain.drafts });
    this.message(drains, { direction: "inbound", body: drain.texts[0], created_at: minutesAgo(115) });

    const finished = this.thread(grace, { status: "closed", assigned_user_id: SAM, replies: done.replies, drafts: done.drafts, closed_at: minutesAgo(2 * DAY) });
    this.message(finished, { direction: "inbound", body: done.texts[0], created_at: minutesAgo(2 * DAY + 5) });

    this.task({ title: shower.task, thread: valve, message_id: yes.id, due_on: nextThursday(), addr_street: shower.address });
    const check = this.task({
      title: boiler.task, thread: yearly, assignee_ids: [JO], due_on: workDay(1), addr_street: boiler.address,
      checklist: boiler.steps.map((text) => ({ id: this.id(), text, done: false })),
      repeat: repeatOf(this.id(), { kind: "schedule", unit: "year", every: 1, ends: { kind: "never" } }),
    });
    const garden = this.task({ title: tap, contact: owen, assignee_ids: [SAM] });
    this.task({ title: pickUp, assignee_ids: [YOU], due_on: today() });
    const pressure = this.task({ title: done.task, thread: finished, assignee_ids: [SAM], addr_street: done.address });
    this.task({ title: done.doneTask, thread: finished, assignee_ids: [SAM], done_at: minutesAgo(2 * DAY) });

    const visit = (task: Work, person: string, date: string, start: string, end: string) =>
      this.bookings.push({ id: this.id(), task_id: task.id, assignee_id: person, date, start, end });
    visit(garden, SAM, workDay(0), "13:00", "15:00");
    visit(check, JO, workDay(1), "09:00", "11:00");
    visit(pressure, SAM, workDay(2), "10:00", "12:00");
    this.schedule(finished, done.tell.replace("{day}", this.weekday(workDay(2))), momentOf(workDay(1), "16:00"), SAM);
    for (const [index, title] of past.entries()) {
      const person = index % 2 ? JO : SAM;
      const job = this.task({ title, contact: index % 2 ? owen : grace, assignee_ids: [person], done_at: minutesAgo((index + 1) * DAY) });
      visit(job, person, workDay(-1 - index), index % 2 ? "09:00" : "13:00", index % 2 ? "12:00" : "16:00");
    }

    for (const task of this.tasks) {
      task.created_at = minutesAgo(6 * DAY);
      if (task.done_at) this.extras.event(task.id, this.id(), "done", this.person(task.assignee_ids[0]), task.done_at);
    }

    this.call(ben, drains, { outcome: "missed", ended_reason: "caller_hung_up", started_at: minutesAgo(118) });
    this.call(priya, yearly, {
      outcome: "answered", answered_by_user_id: JO, answered_by_name: "Jo Tremblay", forward_seconds: 184, started_at: minutesAgo(DAY + 90),
    });
    this.call(tom, valve, {
      outcome: "answered", direction: "outbound", answered_by_user_id: SAM, answered_by_name: "Sam Rivera", forward_seconds: 302,
      started_at: minutesAgo(DAY + 45),
    });
  }

  private weekday(day: string): string {
    return dayFromKey(day).toLocaleDateString(this.locale, { weekday: "long" });
  }

  private customer(name: string | null, digits: string, minutes: number, more: Partial<Customer> = {}): Customer {
    const made: Customer = {
      id: this.id(), name, phone_e164: digits.startsWith("+") ? digits : (this.locale === "en" ? "+1415555" : "+1514555") + digits,
      address: null, notes: null, email: null, business_name: null, custom_fields: {}, consent_source: "inbound_sms",
      consent_at: minutesAgo(minutes), consent_attested_by: null, first_identification_sent_at: null, deleted_at: null,
      created_at: minutesAgo(minutes), updated_at: minutesAgo(minutes), created_by_user_id: null, created_by_name: null,
      updated_by_user_id: null, updated_by_name: null, timezone: null, locale: null, tags: [], addresses: [], phones: [],
      merged_from: null, timezone_resolved: zone(), timezone_source: "area_code", local_hour: new Date().getHours(), opted_out: false, opt_out_source: null, last_activity_at: minutesAgo(minutes), ...more,
    };
    this.customers.push(made);
    return made;
  }

  private thread(customer: Customer, more: Partial<Thread> = {}): Thread {
    const now = minutesAgo(0);
    const made: Thread = {
      id: this.id(), company_id: COMPANY, contact_id: customer.id, contact_phone_e164: customer.phone_e164,
      phone_number_id: NUMBER, status: "open", is_spam: false, assigned_user_id: null, pinned_at: null, pinned_by_user_id: null,
      last_message_at: now, closed_at: null, emergency_at: null, created_at: now, updated_at: now,
      contact: { id: customer.id, name: customer.name, phone_e164: customer.phone_e164 }, tags: [], unread: false,
      last_message: null, opted_out: false, muted: false, followed: false, snoozed_until: null, messages: [], replies: [], drafts: [],
      read_at: now, ...more,
    };
    this.threads.push(made);
    return made;
  }

  private message(thread: Thread, more: Pick<Message, "direction" | "body"> & Partial<Message>): Message {
    const made: Message = {
      id: this.id(), conversation_id: thread.id, segments: null, encoding: null, sent_by_user_id: null, error_code: null,
      error_detail: null, telnyx_message_id: null, done_at: null, done_by_user_id: null, pinned_at: null, pinned_by_user_id: null,
      created_at: minutesAgo(0), attachments: [], allowed_actions: [], automated: false, task_id: null,
      status: { inbound: "received" as const, outbound: "delivered" as const, note: null }[more.direction], ...more,
    };
    thread.messages.push(made);
    thread.last_message_at = made.created_at;
    thread.updated_at = made.created_at;
    const customer = rowOf(this.customers, thread.contact_id);
    customer.last_activity_at = made.created_at;
    return made;
  }

  private task(
    { thread, contact, ...more }: { title: string; thread?: Thread; contact?: Customer } & Partial<Omit<Work, "contact">>,
  ): Work {
    const now = minutesAgo(0);
    const made: Work = {
      id: this.id(), company_id: COMPANY, number: this.tasks.length + 1, message_id: null, source_call_id: null,
      conversation_id: thread?.id ?? null, contact_id: thread ? null : (contact?.id ?? null), description: "", checklist: [],
      assigned_user_id: more.assignee_ids?.[0] ?? null, assignee_ids: [], due_at: null, due_on: null, due_time_set: false,
      created_by_user_id: YOU, created_at: now, updated_at: now, reminders_off: true, done: Boolean(more.done_at), done_at: null,
      done_by_user_id: null, status: "open", addr_street: null, addr_unit: null, addr_city: null, addr_state: null,
      addr_postal_code: null, addr_country: null, addr_provenance: null, lat: null, lng: null, priority: "normal", labels: [],
      series_id: null, occurrence_no: null, repeat: null, ...more,
    };
    this.tasks.push(made);
    return made;
  }

  private call(customer: Customer, thread: Thread, more: Partial<Call>) {
    this.calls.push({
      id: this.id(), call_session_id: this.id(), caller_e164: customer.phone_e164, contact_id: customer.id,
      contact_name: customer.name, caller_name: null, phone_number_id: NUMBER, conversation_id: thread.id, outcome: null,
      direction: "inbound", forward_seconds: 0, screening_result: null, stir_attestation: null, voicemail_seconds: null,
      voicemail_transcript: null, voicemail_intake: null, answered_by_user_id: null, answered_by_name: null,
      started_at: minutesAgo(0), ...more,
    });
  }

  private readonly nameOf = (id: string | null) => this.people.find(({ user_id }) => user_id === id)?.display_name ?? null;
  private readonly person = (id: string | null) => (id ? { user_id: id, display_name: this.nameOf(id) } : null);

  // ---- What each page is shown ---------------------------------------------------------------

  private messageRow(message: Message): Message {
    const made = this.tasks.filter((task) => task.message_id === message.id).map(({ id, title }) => ({ id, title }));
    return { ...message, has_task: made.length > 0, promoted_task: made[0] ?? null, promoted_tasks: made, task: null };
  }

  private threadRow({ messages: _messages, replies: _replies, drafts: _drafts, read_at: _read, ...row }: Thread): ConversationListItem {
    const thread = rowOf(this.threads, row.id);
    const customer = rowOf(this.customers, row.contact_id);
    const actions = row.status === "closed"
      ? ["reopen"]
      : ["mark_new", "mark_open", "mark_waiting", "close"].filter((action) => action !== `mark_${row.status}`);
    return {
      ...row, contact: { id: customer.id, name: customer.name, phone_e164: customer.phone_e164 },
      last_message: lastWords(thread), allowed_actions: actions, opted_out: customer.opted_out,
    };
  }

  private threadPage(thread: Thread): ConversationDetail {
    const { last_message: _last, unread: _unread, ...row } = this.threadRow(thread);
    const contact = rowOf(this.customers, thread.contact_id);
    return {
      ...row, contact, opt_out_source: contact.opt_out_source ?? null, viewer_level: "text", open_alert: null, last_read_at: thread.read_at,
      destination_clock: { timezone: zone(), source: "area_code", local_hour: new Date().getHours(), quiet: false },
      messages: this.messagesOf(thread),
    };
  }

  private messagesOf(thread: Thread, only?: string | null) {
    const rows = thread.messages.filter(({ direction }) => !only || (only === "notes") === (direction === "note"));
    return { ...page(newest(rows, (row) => row.created_at).map((row) => this.messageRow(row))), newer_cursor: null, anchor_id: null };
  }

  private taskRow(task: Work): Task {
    const thread = this.threads.find(({ id }) => id === task.conversation_id);
    const customer = this.customers.find(({ id }) => id === (thread?.contact_id ?? task.contact_id));
    const next = this.visitsOf(task).find(({ starts_at }) => starts_at > minutesAgo(DAY));
    return {
      ...task, done: task.done_at !== null, status: task.done_at ? "done" : "open", scheduled_at: next?.starts_at ?? null,
      assignees: task.assignee_ids.map((id) => ({ user_id: id, display_name: this.nameOf(id) })),
      assigned_user_id: task.assignee_ids[0] ?? null,
      contact: customer ? { id: customer.id, name: customer.name, lat: null, lng: null } : null,
      source: task.message_id ? { kind: "message", id: task.message_id } : null,
      allowed_actions: [task.done_at ? "reopen" : "complete", "trash"],
    };
  }

  private visitsOf(task: Work) {
    const byStart = new Map<string, string[]>();
    for (const { task_id, date, start, assignee_id } of this.bookings) {
      if (task_id !== task.id) continue;
      const at = momentOf(date, start);
      byStart.set(at, [...(byStart.get(at) ?? []), ...(assignee_id ? [assignee_id] : [])]);
    }
    return [...byStart].map(([starts_at, assignee_ids]) => ({ starts_at, assignee_ids }))
      .toSorted((a, b) => a.starts_at.localeCompare(b.starts_at));
  }

  private taskPage(task: Work): TaskDetail {
    const source = this.threads.flatMap(({ messages }) => messages).find(({ id }) => id === task.message_id);
    return {
      ...this.taskRow(task), visits: this.visitsOf(task), subscribed: this.extras.isHeard(task.id), next_task: this.nextOf(task), last_task: null, on_my_way: null,
      reminders: this.remindersOf(task), assignee: this.person(task.assignee_ids[0] ?? null), created_by: this.person(task.created_by_user_id),
      source_message: source ?? null, source_call: null, attachments: [], photo_share: null, activity: [], viewer_level: "text",
      customer_conversation_id: this.threads.find(({ contact_id }) => contact_id === task.contact_id)?.id ?? null,
    };
  }

  /** A text the day before the visit, when that is still to come. */
  private remindersOf(task: Work): TaskDetail["reminders"] {
    if (task.reminders_off) return { state: "off" };
    const next = this.visitsOf(task).map(({ starts_at }) => new Date(Date.parse(starts_at) - DAY * 60_000).toISOString())
      .find((at) => at > minutesAgo(0));
    return next ? { state: "queued", next_send_at: next } : { state: "none_queued" };
  }

  private customerPage(customer: Customer): Customer {
    const threads = this.threads.filter(({ contact_id }) => contact_id === customer.id);
    return { ...customer, conversation_count: threads.length, first_conversation_at: threads[0]?.created_at ?? null };
  }

  private week(from: string, count: number): PlannerWeek {
    const days = Array.from({ length: count }, (_, index) => shiftDay(from, index));
    const bookings = this.bookings.filter(({ date }) => days.includes(date))
      .toSorted((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    const clash = (one: Booking) => bookings.find((other) =>
      other.task_id !== one.task_id && other.assignee_id === one.assignee_id && other.assignee_id !== null &&
      other.date === one.date && other.start < one.end && one.start < other.end);
    return {
      today: today(), opens_on: workDay(0), days, more_tasks: false,
      people: this.people.map(({ user_id, display_name }) => ({
        id: user_id, name: display_name, hours: {}, own_hours: false, time_off: [],
        days: Object.fromEntries(days.map((day) => [day, {
          off: false, rest: isWeekend(day), start: "08:00", end: "17:00",
          free: bookings.filter((one) => one.date === day && one.assignee_id === user_id)
            .reduce((free, { start, end }) => (start <= free && end > free ? end : free), "08:00"),
        }])),
      })),
      tasks: this.tasks.map((task) => ({
        id: task.id, title: task.title, place: [this.taskRow(task).contact?.name, task.addr_street].filter((part) => typeof part === "string"),
        due: task.due_on ?? null, done: task.done_at !== null, booked: this.visitsOf(task).length > 0, repeats: false, repeat: null,
        minutes: null, assignee_ids: task.assignee_ids, customer_text: this.textable(task),
      })).filter(({ done, id }) => !done || bookings.some(({ task_id }) => task_id === id)),
      bookings: bookings.map((one) => {
        const other = clash(one);
        return { ...one, warning: other ? { reason: "overlap", title: rowOf(this.tasks, other.task_id).title } : null };
      }),
    };
  }

  private unanswered() {
    return this.threads
      .filter(({ messages }) => messages.some(({ direction }) => direction === "inbound") && messages.every(({ direction }) => direction !== "outbound"))
      .map((thread) => ({ conversation_id: thread.id, contact: this.threadRow(thread).contact, opened_at: thread.messages[0].created_at }))
      .toSorted((a, b) => b.opened_at.localeCompare(a.opened_at));
  }

  private forYou(): ForYou {
    const open = this.threads.filter((thread) => thread.status !== "closed" && !isAsleep(thread));
    const isWaiting = (thread: Thread) => thread.messages.findLast(({ direction }) => direction !== "note")?.direction === "inbound" && thread.status !== "waiting";
    const row = (thread: Thread) => ({
      conversation_id: thread.id, status: thread.status, contact: this.threadRow(thread).contact, last_message_at: thread.last_message_at,
      unread: thread.unread, last_message: lastWords(thread), missed_call: null,
    });
    const triage = open.filter((thread) => isWaiting(thread) && thread.assigned_user_id === null).map((thread) => row(thread));
    const waiting = open.filter((thread) => isWaiting(thread) && thread.assigned_user_id === YOU)
      .map((thread) => ({ ...row(thread), assigned_user_id: YOU, has_overdue_task: false, urgency: 1 }));
    const tasks = this.tasks.filter(({ done_at }) => done_at === null).map((task) => this.taskRow(task) as Work);
    const line = (task: Work) => ({
      task_id: task.id, title: task.title, conversation_id: task.conversation_id, message_id: task.message_id, due_at: task.due_at,
      due_on: task.due_on, scheduled_at: task.scheduled_at, overdue: Boolean(task.due_on && task.due_on < today()),
      customer: task.contact?.name ?? null, address: task.addr_street,
    });
    const mine = tasks.filter(({ assignee_ids }) => assignee_ids.includes(YOU)).map((task) => ({ ...line(task), assigned_user_id: YOU }));
    const nobodys = tasks.filter(({ assignee_ids }) => assignee_ids.length === 0).map((task) => line(task));
    return {
      waiting_on_you: waiting, my_tasks: mine, triage: { conversations: triage, tasks: nobodys }, follow_ups: [], text_alerts: [],
      not_told: [], has_teammates: true,
      totals: {
        waiting_on_you: waiting.length, my_tasks: mine.length, triage_conversations: triage.length, triage_tasks: nobodys.length,
        follow_ups: 0, distinct_work: waiting.length + mine.length + triage.length + nobodys.length,
      },
    };
  }

  // ---- What a visitor does -------------------------------------------------------------------

  private send(thread: Thread, body: string): Message {
    const sent = this.write(thread, body);
    const reply = thread.replies.shift();
    if (reply) setTimeout(() => this.hear(thread, reply), ANSWERS_MS);
    return this.messageRow(sent);
  }

  private hear(thread: Thread, body: string) {
    const answer = this.message(thread, { direction: "inbound", body });
    thread.unread = true;
    wake(thread);
    this.tell("message.created", { conversation_id: thread.id, message_id: answer.id, direction: "inbound" });
  }

  private write(thread: Thread, body: string): Message {
    const sent = this.message(thread, { direction: "outbound", body, sent_by_user_id: YOU, status: "queued" });
    thread.drafts = [];
    if (thread.status === "new" || thread.status === "closed") thread.status = "open";
    thread.assigned_user_id ??= YOU;
    thread.unread = false;
    setTimeout(() => {
      sent.status = "delivered";
      this.tell("message.status", { message_id: sent.id, status: "delivered" });
    }, DELIVERED_MS);
    return sent;
  }

  private schedule(thread: Thread, body: string, send_at: string, created_by = YOU): ScheduledMessage {
    const made: ScheduledMessage = {
      id: this.id(), conversation_id: thread.id, body, send_at, clock_timezone: zone(), clock_source: "area_code", status: "pending",
      held_reason: null, held_reason_key: null, held_at: null, expires_at: send_at, sent_message_id: null, created_by, created_at: minutesAgo(0),
      media: [], allowed_actions: ["edit", "cancel"],
      conversations: { contacts: { name: thread.contact?.name ?? null, phone_e164: thread.contact_phone_e164 ?? "" } },
    };
    this.waiting.push(made);
    return made;
  }

  /** Changes a waiting text, or sends it now. */
  private reschedule(row: ScheduledMessage, { body, send_at, send_now }: Body): ScheduledMessage {
    if (typeof body === "string") row.body = body;
    if (typeof send_at === "string") row.send_at = send_at;
    if (send_now === true) {
      row.status = "sent";
      row.sent_message_id = this.send(rowOf(this.threads, row.conversation_id), row.body).id;
    }
    return row;
  }

  // A customer picks the time by answering a text (D277).

  private textable(task: Work): { customer: string | null } | null {
    const customer = this.customerOf(this.threads.find(({ id }) => id === task.conversation_id), task.contact_id);
    return customer ? { customer: customer.name } : null;
  }

  private areFree(people: string[], time: OfferedTime, taskId: string): boolean {
    const others = this.bookings.filter(({ task_id }) => task_id !== taskId);
    return people.every((person) => isFree(others, { ...time, assignee_id: person }));
  }

  /** The times asked about, or the first three days with room, once in the morning and once after lunch. */
  private offer({ task_id, assignee_ids, times, minutes }: Body): OfferPreview {
    const task = rowOf(this.tasks, asText(task_id));
    const people = (assignee_ids as string[] | undefined) ?? task.assignee_ids;
    const suggested = () => nextDays(shiftDay(today(), 1), 14).flatMap((date, index) => {
      const starts = index % 2 ? ["13:00", "08:00"] : ["08:00", "13:00"];
      return starts.map((start) => ({ date, start, end: addMinutes(start, Number(minutes ?? 120)) }))
        .find((time) => this.areFree(people, time, task.id)) ?? [];
    }).slice(0, 3);
    const offered = ((times as OfferedTime[] | undefined) ?? suggested()).toSorted((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`));
    return {
      assignee_ids: people, times: offered.map(({ date, start, end }) => ({ date, start, end, busy: !this.areFree(people, { date, start, end }, task.id) })),
      text: this.offerWords(offered).text,
    };
  }

  private offerWords(times: OfferedTime[]) {
    return visitOfferTexts({
      locale: this.locale, businessName: this.words.business, startsAt: times.map(({ date, start }) => momentOf(date, start)),
      timeZone: zone(), businessTimeZone: zone(),
    });
  }

  private openOffers(taskId?: string | null, threadId?: string | null): VisitOffer[] {
    return this.offers.filter(({ task_id, conversation_id }) => {
      const task = this.tasks.find(({ id }) => id === task_id);
      return task?.done_at === null && this.visitsOf(task).length === 0 && this.threads.some(({ id }) => id === conversation_id) &&
        [undefined, null, task_id].includes(taskId) && [undefined, null, conversation_id].includes(threadId);
    }).map(({ id, task_id, conversation_id, people, times, picked }) => ({
      id, task_id, conversation_id, picked, clash: picked !== null && !this.areFree(people, times[picked - 1], task_id),
      times: times.map(({ date, start, end }) => ({ starts_at: momentOf(date, start), ends_at: momentOf(date, end) })),
    }));
  }

  private sendOffer(body: Body) {
    const task = rowOf(this.tasks, asText(body.task_id));
    const customer = this.customerOf(this.threads.find(({ id }) => id === task.conversation_id), task.contact_id);
    if (!customer) throw notFound();
    const thread = this.threads.find(({ id }) => id === task.conversation_id) ?? this.threadWith(customer);
    const offer: Offer = {
      id: asText(body.id), task_id: task.id, conversation_id: thread.id, people: body.assignee_ids as string[], times: body.times as OfferedTime[], picked: null,
    };
    this.offers = [...this.offers.filter((one) => one.task_id !== task.id && one.conversation_id !== thread.id), offer];
    this.write(thread, asText(body.text));
    const isOpen = () => this.openOffers(task.id).some(({ id }) => id === offer.id);
    // They take the day it is due, if that is one of them, or else the second time.
    const due = offer.times.findIndex(({ date }) => date === task.due_on);
    const number = due === -1 ? 2 : due + 1;
    setTimeout(() => {
      if (!isOpen()) return;
      this.hear(thread, String(number));
      setTimeout(() => {
        if (isOpen()) this.pick(offer, thread, number);
      }, DELIVERED_MS);
    }, ANSWERS_MS);
    return { id: offer.id };
  }

  /** Books it when whoever goes is still free, and leaves it to the crew when not. */
  private pick(offer: Offer, thread: Thread, number: number) {
    offer.picked = number;
    if (this.areFree(offer.people, offer.times[number - 1], offer.task_id)) {
      this.bookPicked(offer.id);
      Object.assign(rowOf(this.tasks, offer.task_id), { confirmed_at: minutesAgo(0), confirmed_by: "customer" });
      const told = this.message(thread, {
        direction: "outbound", body: this.offerWords(offer.times).booked[number - 1], sent_by_user_id: YOU, automated: true, automation: "reminder",
      });
      this.tell("message.created", { conversation_id: thread.id, message_id: told.id, direction: "outbound" });
    }
    this.tell("task.changed", { task_id: offer.task_id, conversation_id: thread.id });
  }

  private bookPicked(id: string): BookedOffer {
    const { task_id, people, times, picked } = rowOf(this.offers, id);
    const task = rowOf(this.tasks, task_id);
    task.assignee_ids = people;
    for (const person of people.length > 0 ? people : [null]) this.bookings.push({ id: this.id(), task_id, assignee_id: person, ...times[picked! - 1] });
    return { task_id, offers: [] };
  }

  /** Moves a record from its list to the trash. */
  private throwAway<T extends { id: string }>(
    rows: T[], id: string, kind: TrashKind, about: (record: T) => Record<string, unknown>, customer: Customer | undefined,
  ) {
    const record = rowOf(rows, id);
    const place = rows.indexOf(record);
    rows.splice(place, 1);
    const shown = { contact_name: customer?.name ?? null, contact_phone: customer?.phone_e164 ?? null, ...about(record) };
    this.bin.unshift({
      row: { id, kind, deleted_at: minutesAgo(0), deleted_by_user_id: YOU, purge_after: minutesAgo(-30 * DAY), [kind]: shown } as unknown as TrashRow,
      back: () => { rows.splice(place, 0, record); },
    });
    return { kind, id };
  }

  private customerOf(thread: Thread | undefined, otherwise?: string | null): Customer | undefined {
    return this.customers.find(({ id }) => id === (thread?.contact_id ?? otherwise));
  }

  private deleteThread(id: string) {
    return this.throwAway(this.threads, id, "conversation", ({ messages }) => ({ message_count: messages.length }), this.customerOf(rowOf(this.threads, id)));
  }

  private deleteTask(id: string) {
    const { conversation_id, contact_id } = rowOf(this.tasks, id);
    const gone = this.throwAway(this.tasks, id, "task", (task) => {
      const { number, title, scheduled_at, due_on, due_at } = this.taskRow(task);
      return { number, title, later: 0, scheduled_at, due_on, due_at };
    }, this.customerOf(this.threads.find((thread) => thread.id === conversation_id), contact_id));
    const visits = this.bookings.filter(({ task_id }) => task_id === id);
    this.bookings = this.bookings.filter(({ task_id }) => task_id !== id);
    const [thrown] = this.bin;
    const { back } = thrown;
    thrown.back = () => {
      back();
      this.bookings.push(...visits);
    };
    return gone;
  }

  private deleteSource(kind: "message" | "call", id: string, params: Params) {
    if (params.get("include_tasks") === "true") for (const task of this.tasks.filter(({ message_id }) => message_id === id)) this.deleteTask(task.id);
    if (kind === "call") {
      return this.throwAway(this.calls, id, kind, ({ outcome, started_at }) => ({ outcome, started_at, has_voicemail: false }),
        this.customers.find((one) => one.id === rowOf(this.calls, id).contact_id));
    }
    const thread = rowOf(this.threads, this.messageById(id).conversation_id);
    return this.throwAway(thread.messages, id, kind, ({ conversation_id, direction, body }) => ({ conversation_id, direction, snippet: body }), this.customerOf(thread));
  }

  private takeBack(id: unknown) {
    const thrown = this.bin.find(({ row }) => row.id === id);
    if (!thrown) throw notFound();
    thrown.back();
    this.bin = this.bin.filter((one) => one !== thrown);
    return { scheduled_missed: 0, offers: [] };
  }

  /** What Lou would write. The first answer is ready, and later there is always something polite to say. */
  private suggest(thread: Thread): ReplySuggestions {
    const last = thread.messages.findLast(({ direction }) => direction !== "note");
    if (last?.direction !== "inbound") return { suggestions: [], reason: "nothing_to_reply" };
    return { suggestions: thread.drafts.length > 0 ? thread.drafts : [this.words.thanks] };
  }

  private threadWith(customer: Customer): Thread {
    return this.threads.find(({ contact_id }) => contact_id === customer.id) ?? this.thread(customer);
  }

  private changeTask(task: Work, body: Body): Task {
    const known = ["title", "description", "due_on", "due_at", "assignee_ids", "priority", "contact_id", "conversation_id"] as const;
    Object.assign(task, Object.fromEntries(known.filter((key) => key in body).map((key) => [key, body[key]])));
    if ("assigned_user_id" in body && !("assignee_ids" in body)) task.assignee_ids = body.assigned_user_id ? [asText(body.assigned_user_id)] : [];
    if ("due_at" in body) task.due_time_set = body.due_at !== null;
    if (typeof body.due_at === "string") task.due_on = null;
    if (typeof body.due_on === "string") task.due_at = null;
    if ("address" in body) {
      const at = body.address as TaskAddressInput | null;
      Object.assign(task, {
        addr_street: at?.street ?? null, addr_unit: at?.unit ?? null, addr_city: at?.city ?? null, addr_state: at?.state ?? null,
        addr_postal_code: at?.postal_code ?? null, addr_country: at?.country ?? null, addr_provenance: at?.provenance ?? null,
      });
    }
    if ("repeat" in body) task.repeat = body.repeat ? repeatOf(task.repeat?.id ?? this.id(), body.repeat as RepeatRequest) : null;
    if ("done" in body && body.done !== (task.done_at !== null)) this.finishTask(task, body.done === true);
    task.updated_at = minutesAgo(0);
    return this.taskRow(task);
  }

  /** A repeating task comes back when it is done, and doesn't when that is taken back. */
  private finishTask(task: Work, done: boolean) {
    const day = done ? comesBackOn(task.repeat, task.due_on ?? null) : null;
    const next = this.nextTasks.get(task.id);
    if (next && !done) this.tasks.splice(this.tasks.indexOf(next), 1);
    this.nextTasks.delete(task.id);
    if (day) {
      const { id: _id, number: _number, done_at: _done, done_by_user_id: _by, confirmed_at: _at, confirmed_by: _who, contact: _contact, ...same } = task;
      this.nextTasks.set(task.id, this.task({
        ...same, due_on: day, due_at: null, due_time_set: false, created_at: minutesAgo(0), message_id: null,
        labels: [...task.labels], checklist: task.checklist.map(({ text }) => ({ id: this.id(), text, done: false })),
      }));
    }
    finish(task, done);
    this.extras.event(task.id, this.id(), done ? "done" : "reopened", this.person(YOU));
  }

  private nextOf(task: Work): TaskDetail["next_task"] {
    const next = this.nextTasks.get(task.id);
    return next && this.tasks.includes(next) && !next.done_at ? { id: next.id, due_at: next.due_at, due_on: next.due_on, scheduled_at: null } : null;
  }

  /** What was done to it, newest first. Its notes stand on their own. */
  private historyOf(task: Work): ActivityItem[] {
    const line = (id: string, kind: string, person: TaskFeedPerson | null, occurred_at: string): ActivityItem => ({
      id, kind, category: "change", occurred_at, payload: {}, source: { type: "task", id: task.id, conversation_id: task.conversation_id },
      actor: { type: "member", user_id: person?.user_id ?? null, display_name: person?.display_name ?? null },
    });
    return [
      ...this.extras.feed(task.id).flatMap((item) => (item.kind === "event" ? [line(item.id, item.event === "done" ? "completed" : item.event, item.actor, item.created_at)] : [])),
      line(task.id, "created", this.person(task.created_by_user_id), task.created_at),
    ];
  }

  private book(body: Body) {
    const save = (body.save ?? []) as Booking[];
    const gone = new Set([...(body.remove ?? []) as string[], ...save.map(({ id }) => id)]);
    const before = this.bookings.filter(({ id }) => gone.has(id));
    const crews = ((body.assignees ?? []) as { task_id: string; assignee_ids: string[] }[]).map(({ task_id, assignee_ids }) => {
      const task = rowOf(this.tasks, task_id);
      const was = { task_id, assignee_ids: task.assignee_ids };
      task.assignee_ids = assignee_ids;
      return was;
    });
    this.bookings = [...this.bookings.filter(({ id }) => !gone.has(id)), ...save.map(({ id, task_id, assignee_id, date, start, end }) => ({ id, task_id, assignee_id, date, start, end }))];
    for (const { task_id, assignee_id } of save) {
      const task = rowOf(this.tasks, task_id);
      if (assignee_id && !task.assignee_ids.includes(assignee_id)) {
        crews.push({ task_id, assignee_ids: task.assignee_ids });
        task.assignee_ids = [...task.assignee_ids, assignee_id];
      }
    }
    const stays = new Set(before.map(({ id }) => id));
    const week = this.week(asText(body.day), Number(body.days));
    return {
      week, warning: week.bookings.find(({ id, warning }) => warning && save.some((one) => one.id === id))?.warning ?? null, offers: [], repeated: false,
      undo: { save: before, remove: save.flatMap(({ id }) => (stays.has(id) ? [] : [id])), assignees: crews.toReversed() },
    };
  }

  /** `before` is where a visit that moves stands now: its old time is named when that has to change. */
  private visitOf({ id, task_id, date, start, end, assignee_id }: Booking, before: Booking[] = []) {
    const { title } = rowOf(this.tasks, task_id);
    const old = before.find((one) => one.id === id && (one.start !== start || one.end !== end));
    return { ids: [id], task_id, title, date, start, end, was: old ? { start: old.start, end: old.end } : null, assignee_ids: assignee_id ? [assignee_id] : [], warning: null };
  }

  /** "Book all": each task without a day gets free hours of whoever has it, or of anybody: on the day it is due, or the first. */
  private fill(from: string, people: string[] | null): FilledWeek {
    const who = people ?? this.people.map(({ user_id }) => user_id);
    const taken = [...this.bookings];
    const save: Booking[] = [];
    const slots = slotsOn(nextDays(from, 7).filter((day) => day >= today()));
    const waiting = this.tasks.filter((task) => task.done_at === null && this.visitsOf(task).length === 0);
    for (const task of waiting) {
      const crew = task.assignee_ids.length > 0 ? task.assignee_ids : who;
      const onTime = slots.toSorted((a, b) => Number(b.date === task.due_on) - Number(a.date === task.due_on));
      const place = onTime.flatMap((slot) => crew.map((person) => ({ ...slot, assignee_id: person }))).find((slot) => isFree(taken, slot));
      if (!place) continue;
      const booking = { id: this.id(), task_id: task.id, ...place };
      taken.push(booking);
      save.push(booking);
    }
    return { people, visits: save.map((one) => this.visitOf(one)), save, texts: [], left: waiting.length - save.length };
  }

  /** "Move day": each visit keeps its time on the new day if it can, and else gets the first free hours. */
  private move(params: Params): DayMove {
    const from = params.get("from") ?? today();
    const giveTo = params.get("give_to");
    const days = params.get("to") ? [params.get("to")!] : (giveTo ? [from] : nextDays(shiftDay(from, 1), 7));
    const kept = params.get("keep")?.split(",") ?? [];
    const leaving = this.bookings.filter(({ id, date, assignee_id, task_id }) =>
      date === from && !kept.includes(id) && rowOf(this.tasks, task_id).done_at === null && (!params.get("person") || assignee_id === params.get("person")));
    const taken = this.bookings.filter((one) => !leaving.includes(one));
    const save: Booking[] = [];
    for (const one of leaving) {
      const person = giveTo ?? one.assignee_id;
      const place = [...days.map((date) => ({ date, start: one.start, end: one.end })), ...slotsOn(days)]
        .map((slot) => ({ ...slot, assignee_id: person })).find((slot) => isFree(taken, slot));
      const moved = { ...one, ...(place ?? { date: days[0], assignee_id: person }) };
      taken.push(moved);
      save.push(moved);
    }
    return { to: save[0]?.date ?? days[0], visits: save.map((one) => this.visitOf(one, leaving)), save, remove: [], texts: [] };
  }

  // ---- Routes --------------------------------------------------------------------------------

  me(): Me {
    const company = tryCompany(this.locale);
    return {
      user_id: YOU, display_name: this.words.you, locale: this.locale, has_password: true, linked_accounts: [], closed_workspaces: [],
      memberships: [{ company_id: COMPANY, name: company.name, role: "owner", subscription_status: "active", locale: this.locale, dashboard_hidden: [], dashboard_layout: this.layout }],
      company,
    };
  }

  private listThreads(params: Params) {
    const q = (params.get("q") ?? "").toLowerCase();
    const assigned = params.get("assigned_user_id");
    const rows = this.threads.filter((thread) => {
      const customer = rowOf(this.customers, thread.contact_id);
      return !(params.get("pinned") === "only" && !thread.pinned_at) &&
        !(params.get("is_spam") === "true" && !thread.is_spam) && !(params.get("is_spam") !== "true" && thread.is_spam) &&
        !(params.get("status") && thread.status !== params.get("status")) &&
        !(params.get("unread") === "true" && !thread.unread) && (params.get("snoozed") === "all" || (params.get("snoozed") === "only") === isAsleep(thread)) &&
        !(assigned && thread.assigned_user_id !== (assigned === "me" ? YOU : assigned)) &&
        !(params.get("unassigned") === "true" && thread.assigned_user_id !== null) &&
        !(params.get("tag_id") && !thread.tags.some(({ id }) => id === params.get("tag_id"))) &&
        `${customer.name} ${customer.phone_e164} ${thread.messages.map(({ body }) => body).join(" ")}`.toLowerCase().includes(q);
    });
    return page(newest(rows, (row) => row.last_message_at).map((thread) => this.threadRow(thread)));
  }

  private listTasks(params: Params) {
    const q = (params.get("q") ?? "").toLowerCase();
    const assigned = params.get("assigned_user_id");
    const rows = this.tasks.filter((task) => {
      const { contact } = this.taskRow(task);
      return !(params.get("status") === "open" && task.done_at) && !(params.get("status") === "done" && !task.done_at) &&
        !(assigned === "me" && !task.assignee_ids.includes(YOU)) &&
        !(assigned === "unassigned" && task.assignee_ids.length > 0) &&
        !(assigned && !["me", "unassigned", "all", "any"].includes(assigned) && !task.assignee_ids.includes(assigned)) &&
        !(params.get("contact_id") && contact?.id !== params.get("contact_id")) &&
        `${task.title} ${contact?.name ?? ""}`.toLowerCase().includes(q);
    });
    return page(rows.toSorted((a, b) => (a.due_on ?? "9").localeCompare(b.due_on ?? "9")).map((task) => this.taskRow(task)));
  }

  private search(q: string): SearchResult {
    const wanted = q.trim().toLowerCase();
    const has = (...texts: (string | null)[]) => texts.some((text) => text?.toLowerCase().includes(wanted));
    const conversations = this.threads.flatMap((thread) => {
      const { id, contact, status, is_spam, last_message_at } = this.threadRow(thread);
      const hit = thread.messages.findLast(({ body }) => has(body));
      if (!hit) return [];
      const { id: matched_message_id, body: snippet, created_at: matched_at, direction } = hit;
      return [{ id, contact, status, is_spam, last_message_at, matched_message_id, snippet, matched_at, direction }];
    });
    return {
      conversations, attachments: [], voicemails: [], next_cursor: null,
      contacts: this.customers.filter(({ name, phone_e164, address }) => has(name, phone_e164, address)),
      tasks: this.tasks.filter(({ title }) => has(title)).map(({ id, title, conversation_id, done_at, updated_at }) =>
        ({ id, title, conversation_id, done: done_at !== null, matched_at: updated_at })),
      templates: this.templates.filter(({ name, body }) => has(name, body)).map(({ id, name, body }) => ({ id, name, snippet: body })),
    };
  }

  private tagIn(tags: Tag[], body: Body): Tag {
    let tag = this.tags.find(({ id, name }) => id === body.tag_id || name.toLowerCase() === asText(body.name).trim().toLowerCase());
    if (!tag) {
      tag = { id: this.id(), name: asText(body.name), color: typeof body.color === "string" ? body.color : null };
      this.tags.push(tag);
    }
    if (!tags.some(({ id }) => id === tag.id)) tags.push(tag);
    return tag;
  }

  private changeThread(thread: Thread, body: Body) {
    if (typeof body.status === "string") {
      thread.status = body.status as Thread["status"];
      thread.closed_at = body.status === "closed" ? minutesAgo(0) : null;
    }
    if ("assigned_user_id" in body) thread.assigned_user_id = body.assigned_user_id as string | null;
    if (typeof body.is_spam === "boolean") thread.is_spam = body.is_spam;
    if (typeof body.pinned === "boolean") {
      thread.pinned_at = body.pinned ? minutesAgo(0) : null;
      thread.pinned_by_user_id = body.pinned ? YOU : null;
    }
    return this.threadRow(thread);
  }

  /** Somebody asked for no more texts, or for them again. */
  private optOut(id: string, out: boolean): OptOut {
    const customer = Object.assign(rowOf(this.customers, id), { opted_out: out, opt_out_source: out ? "manual" : null });
    return { id, phone_e164: customer.phone_e164, source: "manual", created_at: minutesAgo(0), revoked_at: out ? null : minutesAgo(0) };
  }

  private messageById(id: string): Message {
    return rowOf(this.threads.flatMap(({ messages }) => messages), id);
  }

  private changeMessage(message: Message, body: Body): Message {
    const now = minutesAgo(0);
    if (typeof body.body === "string") Object.assign(message, { body: body.body, edited_at: now });
    if (typeof body.pinned === "boolean") Object.assign(message, { pinned_at: body.pinned ? now : null, pinned_by_user_id: body.pinned ? YOU : null });
    if (typeof body.done === "boolean") {
      Object.assign(message, { done_at: body.done ? now : null, done_by_user_id: body.done ? YOU : null });
      for (const task of this.tasks) if (task.message_id === message.id && body.done !== (task.done_at !== null)) this.finishTask(task, body.done);
    }
    return this.messageRow(message);
  }

  private newTask(body: Body): Task {
    const source = typeof body.message_id === "string" ? this.messageById(body.message_id) : undefined;
    const thread = this.threads.find(({ id }) => id === (source?.conversation_id ?? body.conversation_id));
    const customer = this.customers.find(({ id }) => id === (thread?.contact_id ?? body.contact_id));
    const task = this.task({
      title: (asText(body.title) || (source?.body ?? "")).slice(0, 200), thread, contact: customer, message_id: source?.id ?? null,
      addr_street: customer?.address ?? null,
    });
    return this.changeTask(task, { ...body, title: task.title, conversation_id: task.conversation_id, contact_id: task.contact_id });
  }

  private compose(body: Body) {
    const to = typeof body.contact_id === "string" ? rowOf(this.customers, body.contact_id) : undefined;
    const phone = asText(body.phone_e164) || asText(body.to) || (to?.phone_e164 ?? "");
    const customer = to ?? this.customers.find(({ phone_e164 }) => phone_e164 === phone) ?? this.customer(null, phone, 0);
    const thread = this.threadWith(customer);
    const message = typeof body.body === "string" && body.body ? this.send(thread, body.body) : undefined;
    return { conversation: this.threadRow(thread), message };
  }

  /** The first line that fits wins. `:id` is one part of the path. */
  private readonly routes: Record<string, Answer> = {
    ...Object.fromEntries(NOTHING.map((path) => [`GET ${path}`, () => page([])])),
    "GET /v1/me": () => this.me(),
    "PATCH /v1/me": () => this.me(),
    "GET /v1/company": () => tryCompany(this.locale),
    "GET /v1/company/ai-settings": () => this.lou,
    "PATCH /v1/company/ai-settings": (_, __, body) => (this.lou = { ...this.lou, ...body }),
    "PUT /v1/me/dashboard-layout": (_, __, body) => ({ layout: (this.layout = body.layout as DashboardLayout | null) }),
    "GET /v1/company/ownership": () => ({
      owner_member_id: YOU, backup_member_id: null, i_am_backup: false, i_am_owner: true, pending: null, can_offer: false, can_claim: false, can_cancel: false,
    }),
    "GET /v1/members": () => page(this.people.map((person) => ({ ...person, id: person.user_id, deactivated_at: null, created_at: minutesAgo(200 * DAY) }))),
    "GET /v1/conversations/:id/mentionable-members": () => page(this.people.map(({ user_id, display_name }) => ({ user_id, display_name }))),
    "GET /v1/numbers": () => page(tryCompany(this.locale).numbers.map((number) => ({
      ...number, allowed_actions: [], retrying: false, suspended_at: null, released_at: null, has_own_settings: false, health: null, ring_targets: 1, ring_target_limit: 24,
    }))),
    "GET /v1/notifications/unread-count": () => ({ count: 0, unread_conversations: this.threads.filter(({ unread }) => unread).length }),
    "GET /v1/saved-views": () => ({ ...page([]), defaults: { conversations: null, tasks: null } }),
    "GET /v1/calendar/attention": () => ({ attention: [] }),
    "GET /v1/scheduled-messages": (_, params) => ({
      scheduled_messages: this.waiting
        .filter(({ status, conversation_id }) => status === "pending" && this.threads.some(({ id }) => id === conversation_id) &&
          [null, conversation_id].includes(params.get("conversation_id")))
        .toSorted((a, b) => a.send_at.localeCompare(b.send_at)),
    }),
    "POST /v1/scheduled-messages": (_, __, body) => ({
      scheduled_message: this.schedule(rowOf(this.threads, asText(body.conversation_id)), asText(body.body), asText(body.send_at)),
    }),
    "PATCH /v1/scheduled-messages/:id": ([id], _, body) => ({ scheduled_message: this.reschedule(rowOf(this.waiting, id), body) }),
    "DELETE /v1/scheduled-messages/:id": ([id]) => {
      rowOf(this.waiting, id).status = "canceled";
      return { canceled_at: minutesAgo(0) };
    },
    "POST /v1/scheduled-messages/:id/restore": ([id]) => ({ scheduled_message: Object.assign(rowOf(this.waiting, id), { status: "pending" }) }),
    "GET /v1/payment-requests": () => ({ data: [], total: 0, totals: [] }),
    "GET /v1/quotes/last-choice": () => ({ auto_remind: false }),
    "GET /v1/quotes": () => ({ ...page([]), total: 0 }),
    "GET /v1/referrals/moment": () => ({ ask: false, refusal: "not_activated" }),
    "GET /v1/contact-fields": () => ({ data: [], cap: 10 }),
    "GET /v1/for-you": () => this.forYou(),
    "GET /v1/usage": () => usage(this.locale),
    "GET /v1/payments/account": () => payoutAccount(),
    "GET /v1/reports/response-time": () => responseTime(this.unanswered()),
    "GET /v1/reports/satisfaction": () => satisfaction(),
    "GET /v1/reports/pipeline": () => pipeline(),
    "GET /v1/reports/lead-sources": () => leadSources(),

    "GET /v1/conversations": (_, params) => this.listThreads(params),
    "POST /v1/conversations": (_, __, body) => this.compose(body),
    "GET /v1/conversations/:id": ([id]) => this.threadPage(rowOf(this.threads, id)),
    "PATCH /v1/conversations/:id": ([id], _, body) => this.changeThread(rowOf(this.threads, id), body),
    "GET /v1/conversations/:id/messages": ([id], params) => this.messagesOf(rowOf(this.threads, id), params.get("only")),
    "GET /v1/conversations/:id/payment-requests": () => ({ payment_requests: [] }),
    "GET /v1/conversations/:id/pinned": ([id]) => page(rowOf(this.threads, id).messages.filter(({ pinned_at }) => pinned_at).map((row) => this.messageRow(row))),
    "GET /v1/conversations/:id/tasks": ([id]) => page(this.tasks.filter(({ conversation_id }) => conversation_id === id)
      .map((task): ChecklistTask => ({ ...this.taskRow(task), attachment_count: 0, blocked_by: null }))),
    "GET /v1/conversations/:id/tasks/source": (_, params) => page(this.tasks.filter(({ message_id }) => message_id && message_id === params.get("message_id"))
      .map((task) => ({ id: task.id, title: task.title, done: task.done_at !== null }))),
    "POST /v1/conversations/:id/reply-suggestions": ([id]) => this.suggest(rowOf(this.threads, id)),
    "POST /v1/conversations/:id/read": ([id]) => read(rowOf(this.threads, id), false),
    "DELETE /v1/conversations/:id/read": ([id]) => read(rowOf(this.threads, id), true),
    "POST /v1/conversations/:id/notes": ([id], _, body) => this.messageRow(this.message(rowOf(this.threads, id), {
      direction: "note", body: asText(body.body), sent_by_user_id: YOU, task_id: typeof body.task_id === "string" ? body.task_id : null,
    })),
    "POST /v1/conversations/:id/snooze": ([id], _, body) => {
      const note = asText(body.note) || null;
      Object.assign(rowOf(this.threads, id), { snoozed_until: asText(body.until), snooze_note: note, snooze_kind: body.kind ?? "snooze" });
      return { until: body.until, note };
    },
    "DELETE /v1/conversations/:id/snooze": ([id]) => wake(rowOf(this.threads, id)),
    "PUT /v1/conversations/:id/mute": ([id], _, body) => {
      const hours = { "1h": 1, "8h": 8, "1w": 168 }[asText(body.duration)];
      return hear(rowOf(this.threads, id), { muted: true, muted_until: hours ? minutesAgo(-60 * hours) : null });
    },
    "DELETE /v1/conversations/:id/mute": ([id]) => hear(rowOf(this.threads, id), { muted: false, muted_until: null }),
    "PUT /v1/conversations/:id/follow": ([id]) => hear(rowOf(this.threads, id), { followed: true }),
    "DELETE /v1/conversations/:id/follow": ([id]) => hear(rowOf(this.threads, id), { followed: false }),
    "POST /v1/conversations/:id/opt-out": ([id]) => this.optOut(rowOf(this.threads, id).contact_id, true),
    "DELETE /v1/conversations/:id/opt-out": ([id]) => this.optOut(rowOf(this.threads, id).contact_id, false),
    "POST /v1/contacts/:id/opt-out": ([id]) => this.optOut(id, true),
    "POST /v1/contacts/:id/opt-out/revoke": ([id]) => this.optOut(id, false),
    "POST /v1/conversations/:id/tags": ([id], _, body) => this.tagIn(rowOf(this.threads, id).tags, body),
    "DELETE /v1/conversations/:id/tags/:id": ([id, tag]) => {
      const thread = rowOf(this.threads, id);
      thread.tags = thread.tags.filter((one) => one.id !== tag);
    },
    "POST /v1/messages/send": (_, __, body) => this.send(rowOf(this.threads, asText(body.conversation_id)), asText(body.body)),
    "POST /v1/ai/outcome": () => {},
    "DELETE /v1/conversations/:id": ([id]) => this.deleteThread(id),
    "POST /v1/conversations/delete": (_, __, body) => {
      const deleted = (body.ids as string[]).filter((id) => this.threads.some((thread) => thread.id === id));
      for (const id of deleted) this.deleteThread(id);
      return { deleted };
    },
    "DELETE /v1/messages/:id": ([id], params) => this.deleteSource("message", id, params),
    "DELETE /v1/calls/:id": ([id], params) => this.deleteSource("call", id, params),
    "GET /v1/trash": () => page(this.bin.map(({ row }) => row)),
    "POST /v1/trash/restore": (_, __, body) => this.takeBack(body.id),
    ...Object.fromEntries(["conversation", "message", "call", "task"].map((kind) => [`DELETE /v1/trash/${kind}/:id`, ([id]: string[]) => {
      this.bin = this.bin.filter(({ row }) => row.id !== id);
    }])),
    "GET /v1/trash/source-tasks/call/:id": () => ({ linked_tasks: [] }),
    "PATCH /v1/messages/:id": ([id], _, body) => this.changeMessage(this.messageById(id), body),

    "GET /v1/trash/source-tasks/message/:id": ([id]) => ({
      linked_tasks: this.tasks.filter(({ message_id }) => message_id === id).map(({ id: task, number, title }) => ({ id: task, number, title })),
    }),
    "GET /v1/search": (_, params) => this.search(params.get("q") ?? ""),
    "GET /v1/templates": () => page(this.templates),
    "GET /v1/tags": () => page(this.tags),
    "GET /v1/contacts": (_, params) => {
      const q = (params.get("q") ?? "").toLowerCase();
      const rows = this.customers.filter(({ name, phone_e164, address, tags }) =>
        `${name ?? ""} ${phone_e164} ${address ?? ""}`.toLowerCase().includes(q) &&
        (!params.get("tag_id") || tags?.some(({ id }) => id === params.get("tag_id"))));
      return page(newest(rows, (row) => row.last_activity_at ?? "").map((row) => this.customerPage(row)));
    },
    "POST /v1/contacts": (_, __, body) => this.customer(null, asText(body.phone_e164), 0, body),
    "GET /v1/contacts/:id": ([id]) => this.customerPage(rowOf(this.customers, id)),
    "PATCH /v1/contacts/:id": ([id], _, body) => {
      const { notes_was: _was, ...changes } = body;
      return Object.assign(rowOf(this.customers, id), changes, { updated_at: minutesAgo(0), updated_by_user_id: YOU, updated_by_name: this.words.you });
    },
    "POST /v1/contacts/:id/tags": ([id], _, body) => this.tagIn((rowOf(this.customers, id).tags ??= []), body),
    "DELETE /v1/contacts/:id/tags/:id": ([id, tag]) => {
      const customer = rowOf(this.customers, id);
      customer.tags = customer.tags?.filter((one) => one.id !== tag);
    },

    "GET /v1/tasks": (_, params) => this.listTasks(params),
    "POST /v1/tasks": (_, __, body) => this.newTask(body),
    "GET /v1/tasks/:id": ([id]) => this.taskPage(rowOf(this.tasks, id)),
    "PATCH /v1/tasks/:id": ([id], _, body) => this.changeTask(rowOf(this.tasks, id), body),
    "PUT /v1/tasks/:id/reminders": ([id], _, body) => this.taskRow(Object.assign(rowOf(this.tasks, id), { reminders_off: body.off === true })),
    "POST /v1/tasks/:id/subscription": ([id]) => this.extras.hears(id, true),
    "DELETE /v1/tasks/:id/subscription": ([id]) => this.extras.hears(id, false),
    "PUT /v1/tasks/:id/confirmation": ([id], _, body) => {
      const { confirmed_at, confirmed_by } = Object.assign(rowOf(this.tasks, id), body.confirmed === true
        ? { confirmed_at: minutesAgo(0), confirmed_by: "crew" as const } : { confirmed_at: null, confirmed_by: null });
      return { confirmed_at, confirmed_by };
    },
    "POST /v1/tasks/:id/tags": ([id], _, body) => {
      const { labels } = rowOf(this.tasks, id);
      return { tag: this.tagIn(labels, body), labels };
    },
    "DELETE /v1/tasks/:id/tags/:id": ([id, tag]) => {
      const task = rowOf(this.tasks, id);
      task.labels = task.labels.filter((one) => one.id !== tag);
    },
    "GET /v1/tasks/:id/activity": ([id]) => page(this.extras.feed(rowOf(this.tasks, id).id)),
    "GET /v1/tasks/:id/record-activity": ([id]) => page(this.historyOf(rowOf(this.tasks, id))),
    "POST /v1/tasks/:id/comments": ([id], _, body) => this.extras.add(rowOf(this.tasks, id).id, {
      kind: "comment", id: this.id(), body: asText(body.body), author: this.person(YOU), edited_at: null, attachments: [], created_at: minutesAgo(0),
    }),
    "PATCH /v1/tasks/:id/comments/:id": ([id, note], _, body) => this.extras.editNote(id, note, asText(body.body)),
    "DELETE /v1/tasks/:id/comments/:id": ([id, note]) => this.extras.dropNote(id, note),
    "GET /v1/tasks/:id/links": ([id]) => this.extras.linksOf(id, this.tasks),
    "POST /v1/tasks/:id/links": ([id], _, body) => {
      this.extras.link(id, body.relation as TaskRelation, rowOf(this.tasks, asText(body.task_id)).id);
      return this.extras.linksOf(id, this.tasks);
    },
    "DELETE /v1/tasks/:id/links/:id": ([id, other], params) => {
      this.extras.unlink(id, params.get("relation") as TaskRelation, other);
      return this.extras.linksOf(id, this.tasks);
    },
    "DELETE /v1/tasks/:id": ([id]) => this.deleteTask(id),
    "POST /v1/tasks/:id/checklist": ([id], _, body) => checklist(rowOf(this.tasks, id), (lines) => [
      ...lines, ...(body.items as { id?: string; text: string }[] | string[]).map((item) =>
        (typeof item === "string" ? { id: this.id(), text: item, done: false } : { id: item.id ?? this.id(), text: item.text, done: false })),
    ]),
    "PATCH /v1/tasks/:id/checklist/:id": ([id, line], _, body) => checklist(rowOf(this.tasks, id), (lines) =>
      lines.map((one) => (one.id === line ? { ...one, ...body } : one))),
    "DELETE /v1/tasks/:id/checklist/:id": ([id, line]) => checklist(rowOf(this.tasks, id), (lines) => lines.filter((one) => one.id !== line)),

    "GET /v1/planner": (_, params) => this.week(params.get("day") ?? mondayOf(today()), Number(params.get("days") ?? 14)),
    "PUT /v1/planner/bookings": (_, __, body) => this.book(body),
    "GET /v1/planner/fill": (_, params) => this.fill(params.get("from") ?? today(), params.get("people")?.split(",") ?? null),

    "GET /v1/planner/move": (_, params) => this.move(params),
    "GET /v1/visit-offers": (_, params) => ({ offers: this.openOffers(params.get("task_id"), params.get("conversation_id")) }),
    "POST /v1/visit-offers/preview": (_, __, body) => this.offer(body),
    "POST /v1/visit-offers": (_, __, body) => this.sendOffer(body),
    "POST /v1/visit-offers/:id/book": ([id]) => this.bookPicked(id),
    "DELETE /v1/visit-offers/:id": ([id]) => {
      this.offers = this.offers.filter((one) => one.id !== id);
    },

    "GET /v1/calls": (_, params) => page(newest(this.calls, (call) => call.started_at).filter(({ contact_id, outcome }) =>
      (!params.get("contact_id") || contact_id === params.get("contact_id")) && (!params.get("outcome") || outcome === params.get("outcome")))),
    "GET /v1/calls/:id": ([id]) => {
      const call = this.calls.find((one) => one.id === id || one.call_session_id === id);
      if (!call) throw notFound();
      return call;
    },
  };

  answer(method: string, path: string, params: Params, body: Body): unknown {
    const parts = path.split("/");
    for (const [route, reply] of Object.entries(this.routes)) {
      const [verb, pattern] = route.split(" ");
      const wanted = pattern.split("/");
      if (verb !== method || wanted.length !== parts.length) continue;
      if (wanted.every((part, index) => (part === ":id" ? UUID.test(parts[index]) : part === parts[index]))) {
        return reply(parts.filter((_, index) => wanted[index] === ":id"), params, body);
      }
    }
    throw new NotHereError(403, "try.notHere");
  }
}
