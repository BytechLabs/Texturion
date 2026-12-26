/**
 * The places Lou can look, for the person asking.
 *
 * Each one reads routes the apps already use, with that person's own sign-in,
 * so a number, a role or an amount they can't see is one Lou can't see either.
 * Nothing here queries the database. Every lookup is a read.
 *
 * They are wide on purpose: one look at a customer brings the texts, tasks,
 * quotes and payments together, so a small model needs one step, not five.
 */
import { z } from "zod";

import type { LouRecords, LouSource } from "./records";
import { clip, dayText, moneyText, nameOf, shiftDay } from "./records";

/** A read of one of our own routes. Null when this person can't see it or it isn't there. */
export type LouRead = <T>(path: string) => Promise<T | null>;

export interface LouPerson {
  user_id: string;
  display_name: string;
  role: string;
  deactivated_at: string | null;
}

export interface LouAsker {
  userId: string;
  people: LouPerson[];
}

interface Reading {
  read: LouRead;
  records: LouRecords;
  asker: LouAsker;
}

interface Person { name: string | null; phone_e164: string }
interface TaskRow {
  id: string; title: string; description?: string | null; conversation_id: string | null; message_id?: string | null;
  due_at: string | null; due_on?: string | null; due_time_set?: boolean; scheduled_at?: string | null; done?: boolean;
  assignee_ids?: string[];
  contact?: { name: string | null } | null;
  addr_street?: string | null; addr_unit?: string | null; addr_city?: string | null;
}
interface MessageRow {
  id: string; direction: string; body: string; created_at: string; sent_by_user_id: string | null;
  automated?: boolean; attachments?: { file_name?: string | null }[];
}
interface MoneyRow {
  id: string; conversation_id: string; contact_id: string; amount_cents: number; currency: string;
  description: string; created_at: string; contact?: Person | null;
}
interface PaymentRow extends MoneyRow { state: string; paid_at: string | null }
interface QuoteRow extends MoneyRow { effective_status: string; sent_at: string | null; expires_at: string }
interface CallRow {
  id: string; call_session_id: string; direction: string; outcome: string | null; started_at: string;
  contact_name: string | null; caller_name: string | null; caller_e164: string | null;
  conversation_id: string | null; forward_seconds: number; answered_by_name: string | null;
  voicemail_transcript: string | null;
}
interface Snippet { id: string; direction: string; body: string; created_at: string }

const day = z.iso.date();
const name = z.string().trim().min(1).max(120);
const words = z.string().trim().min(1).max(200);

const looks = {
  customer: z.object({ name }),
  search: z.object({ words }),
  texts: z.object({
    from: day.optional(), to: day.optional(), person: name.optional(), unassigned: z.boolean().optional(),
  }),
  calls: z.object({
    kind: z.enum(["all", "missed", "voicemail", "answered"]).default("all"),
    from: day.optional(), to: day.optional(),
  }),
  tasks: z.object({
    status: z.enum(["open", "done", "late"]).default("open"),
    from: day.optional(), to: day.optional(), person: name.optional(), words: words.optional(),
  }),
  schedule: z.object({ from: day, to: day.optional(), person: name.optional() }),
  money: z.object({}),
  waiting: z.object({}),
  workspace: z.object({}),
} as const;

export type LookName = keyof typeof looks;
export type Look = { [Name in LookName]: { tool: Name } & z.output<(typeof looks)[Name]> }[LookName];

/** What the model is told it can look at. Kept beside the schemas it has to match. */
export const LOOK_GUIDE = [
  '{"tool":"customer","name":"Dana Reyes"}: one customer by name, phone number or business: details, recent texts, crew notes, calls, tasks, quotes and payments.',
  '{"tool":"search","words":"gate code"}: words anywhere in texts, notes, voicemails, tasks, customers and file names. Use one to three key words.',
  '{"tool":"texts","from":"2026-01-05","to":"2026-01-05","person":"Sam","unassigned":true}: conversations by their newest text. Every filter is optional.',
  '{"tool":"calls","kind":"missed","from":"2026-01-05","to":"2026-01-05"}: calls. kind is all, missed, voicemail or answered. Dates are optional.',
  '{"tool":"tasks","status":"open","from":"2026-01-05","to":"2026-01-09","person":"Sam","words":"gutter"}: tasks. status is open, done or late. The rest is optional.',
  '{"tool":"schedule","from":"2026-01-05","to":"2026-01-09","person":"Sam"}: who is booked where and when, who is off, who is free, and what is due. 14 days at most.',
  '{"tool":"money"}: money customers owe, with the total, and quotes waiting for an answer.',
  '{"tool":"waiting"}: what needs somebody now: unanswered customers, late tasks, and work nobody has taken.',
  '{"tool":"workspace"}: the plan, texts and calling minutes used, phone numbers and business hours.',
].join("\n");

/** One look the model asked for, or null when it isn't one we have. */
export function parseLook(value: unknown): Look | null {
  if (value === null || typeof value !== "object") return null;
  const { tool, ...rest } = value as Record<string, unknown>;
  if (typeof tool !== "string" || !Object.hasOwn(looks, tool)) return null;
  // A model fills in what it has nothing for with null or an empty string.
  const given = Object.fromEntries(
    Object.entries(rest).filter(([, entry]) => entry !== null && entry !== ""),
  );
  const parsed = looks[tool as LookName].safeParse(given);
  return parsed.success ? ({ tool, ...parsed.data } as Look) : null;
}

const LOOK_CHARS = 9000;

export async function runLook(look: Look, reading: Reading): Promise<string> {
  const text = await lookInto(look, reading);
  return text.length > LOOK_CHARS ? `${text.slice(0, LOOK_CHARS)}\n(There is more than fits here.)` : text;
}

function lookInto(look: Look, reading: Reading): Promise<string> {
  if (look.tool === "customer") return lookAtCustomer(reading, look.name);
  if (look.tool === "search") return lookForWords(reading, look.words);
  if (look.tool === "texts") return lookAtTexts(reading, look);
  if (look.tool === "calls") return lookAtCalls(reading, look);
  if (look.tool === "tasks") return lookAtTasks(reading, look);
  if (look.tool === "schedule") return lookAtSchedule(reading, look);
  if (look.tool === "money") return lookAtMoney(reading);
  return look.tool === "waiting" ? lookAtWaiting(reading) : lookAtWorkspace(reading);
}

const CANT_SEE = "This person can't see that part of the workspace.";

const listed = (title: string, lines: string[], none: string): string =>
  lines.length > 0 ? `${title}\n${lines.join("\n")}` : none;

/** The member somebody means by "Sam" or "me". A name two people share means neither. */
function findPerson({ asker }: Reading, wanted: string): LouPerson | null {
  const low = wanted.toLowerCase();
  if (["me", "myself", "i", "moi"].includes(low)) {
    return asker.people.find((person) => person.user_id === asker.userId) ?? null;
  }
  const full = asker.people.filter((person) => person.display_name.toLowerCase() === low);
  if (full.length === 1) return full[0];
  const first = asker.people.filter((person) => person.display_name.toLowerCase().split(/\s+/).includes(low));
  return first.length === 1 ? first[0] : null;
}

const noSuchPerson = (wanted: string) => `Nobody on the team goes by exactly "${clip(wanted, 60)}".`;

const personName = ({ asker }: Reading, id: string | null | undefined) =>
  asker.people.find((person) => person.user_id === id)?.display_name || "someone";

function dueText({ records }: Reading, task: Pick<TaskRow, "due_at" | "due_on" | "due_time_set">): string {
  if (task.due_on) return `due ${dayText(task.due_on)}`;
  if (task.due_at) return `due ${records.time(task.due_at)}`;
  return "no due date";
}

/** A finished task has no hour left to keep, and one past its day is late. */
function taskTime({ records }: Reading, task: TaskRow): Pick<LouSource, "at" | "all_day" | "state"> {
  const at = task.scheduled_at ?? task.due_at ?? null;
  const on = task.due_on ?? (at && records.dayOf(at));
  if (task.done) return { at: on ? `${on}T12:00:00Z` : null, all_day: true, state: "done" };
  const isLate = task.due_on ? task.due_on < records.today : Boolean(task.due_at && Date.parse(task.due_at) < records.now);
  const state = isLate ? "late" : null;
  return at ? { at, all_day: false, state } : { at: on ? `${on}T12:00:00Z` : null, all_day: true, state };
}

/** Who wrote a text, so nobody reads the crew's own words as the customer's. */
const writtenBy = (direction: string | undefined): Pick<LouSource, "kind" | "from_crew"> =>
  ({ kind: direction === "note" ? "note" : "conversation", from_crew: direction === "outbound" });

function taskLine(reading: Reading, task: TaskRow, customer?: string | null): string {
  const { records } = reading;
  const who = customer ?? task.contact?.name ?? null;
  const mark = records.mark({
    kind: "task", id: task.id, title: clip(task.title, 120), text: who ?? "", conversation_id: task.conversation_id,
    ...taskTime(reading, task),
  });
  const people = (task.assignee_ids ?? []).map((id) => personName(reading, id));
  return [
    `[${mark}] Task "${clip(task.title, 160)}"`,
    who && `for ${who}`,
    task.done ? "done" : "open",
    dueText(reading, task),
    task.scheduled_at && `visit ${records.time(task.scheduled_at)}`,
    task.assignee_ids && (people.length > 0 ? `with ${people.join(" and ")}` : "nobody on it"),
    task.addr_street && `at ${[task.addr_street, task.addr_unit, task.addr_city].filter(Boolean).join(", ")}`,
    task.description && `details: ${clip(task.description, 200)}`,
  ].filter(Boolean).join(", ");
}

function callLine({ records }: Reading, call: CallRow): string {
  const who = call.contact_name || call.caller_name || nameOf({ phone_e164: call.caller_e164 });
  const mark = records.mark({
    kind: "call", id: call.call_session_id, title: who, text: call.voicemail_transcript ?? "",
    conversation_id: call.conversation_id, at: call.started_at,
  });
  const outcome = call.outcome ?? "in progress";
  return [
    `[${mark}] ${records.time(call.started_at)}: ${call.direction === "outbound" ? "call to" : "call from"} ${who}`,
    outcome,
    call.outcome === "answered" && `${Math.max(1, Math.round(call.forward_seconds / 60))} min`,
    call.answered_by_name && `${call.direction === "outbound" ? "made by" : "answered by"} ${call.answered_by_name}`,
    call.voicemail_transcript && `voicemail: "${clip(call.voicemail_transcript)}"`,
  ].filter(Boolean).join(", ");
}

/** Said so that nobody reads a link that ran out as a payment that went away. */
const PAYMENT_WORDS: Record<string, string> = {
  requested: "not paid yet", expired: "not paid, its link has run out", cancelled: "called off",
};

function paymentLine({ records }: Reading, row: PaymentRow, customer?: string): string {
  const who = customer ?? nameOf(row.contact);
  const mark = records.mark({
    kind: "payment", id: row.id, title: who, text: row.description, conversation_id: row.conversation_id,
    at: row.paid_at ?? row.created_at, amount_cents: row.amount_cents, currency: row.currency,
    // A link that ran out leaves the money owed.
    state: row.state === "expired" ? null : row.state,
  });
  return `[${mark}] ${who}, ${moneyText(row.amount_cents, row.currency)} for "${clip(row.description, 120)}", ` +
    `${PAYMENT_WORDS[row.state] ?? row.state}, asked for ${records.time(row.created_at)}${row.paid_at ? `, paid ${records.time(row.paid_at)}` : ""}`;
}

function quoteLine({ records }: Reading, row: QuoteRow, customer?: string): string {
  const who = customer ?? nameOf(row.contact);
  const mark = records.mark({
    kind: "quote", id: row.id, title: who, text: row.description, conversation_id: row.conversation_id,
    at: row.sent_at ?? row.created_at, amount_cents: row.amount_cents, currency: row.currency,
    state: row.effective_status,
  });
  return `[${mark}] Quote for ${who}, ${moneyText(row.amount_cents, row.currency)} for "${clip(row.description, 120)}", ` +
    `${row.effective_status}${row.sent_at ? `, sent ${records.time(row.sent_at)}` : ", not sent"}, runs out ${records.time(row.expires_at)}`;
}

function messageLine(reading: Reading, message: MessageRow, conversationId: string, customer: string): string {
  const { records } = reading;
  const files = message.attachments?.length ?? 0;
  const names = (message.attachments ?? []).flatMap((file) => file.file_name ?? []);
  const mark = records.mark({
    ...writtenBy(message.direction), id: conversationId, message_id: message.id, title: customer, text: message.body,
    conversation_id: conversationId, at: message.created_at,
  });
  const crew = message.automated ? "Automatic text" : personName(reading, message.sent_by_user_id);
  const from = { inbound: `${customer} wrote`, note: `Crew note by ${crew}` }[message.direction] ??
    (message.automated ? crew : `${crew} wrote to them`);
  const called = names.length > 0 ? `: ${clip(names.join(", "), 120)}` : "";
  const attached = files > 0 ? ` (files: ${files}${called})` : "";
  return `[${mark}] ${records.time(message.created_at)}, ${from}: "${clip(message.body)}"${attached}`;
}

const TEXTS_READ = 24;

async function lookAtCustomer(reading: Reading, wanted: string): Promise<string> {
  const { read } = reading;
  const found = await read<{ data: ContactRow[] }>(
    `/contacts?q=${encodeURIComponent(wanted)}&sort=recent&limit=6`,
  );
  if (!found) return CANT_SEE;
  if (found.data.length === 0) {
    return `No customer is saved under "${clip(wanted, 60)}".\n${await lookForWords(reading, wanted)}`;
  }
  const same = found.data.filter((row) => row.name?.trim().toLowerCase() === wanted.toLowerCase());
  const [first, second] = same.length === 1 ? same : found.data;
  const people = await Promise.all([first, second].filter(Boolean).map((row) => customerText(reading, row)));
  const rest = found.data.filter((row) => row !== first && row !== second).map((row) => nameOf(row));
  return [
    found.data.length > 1 && `${found.data.length} customers match "${clip(wanted, 60)}".`,
    ...people,
    rest.length > 0 && `Others that match: ${rest.join(", ")}.`,
  ].filter(Boolean).join("\n\n");
}

interface ContactRow extends Person {
  id: string; email?: string | null; business_name?: string | null; address: string | null; notes: string | null;
  opted_out?: boolean; tags?: { name: string }[]; custom_fields?: Record<string, string> | null;
  addresses?: { label: string | null; address: string }[]; phones?: { phone_e164: string; label: string | null }[];
  conversation_count?: number | null; first_conversation_at?: string | null;
}
interface TimelineRow {
  kind: string; id: string; occurred_at: string; conversation_id: string | null; status: string | null;
  detail: string | null; talk_seconds: number | null; due_at: string | null; done: boolean | null;
}

async function customerText(reading: Reading, row: ContactRow): Promise<string> {
  const { read, records } = reading;
  const [detail, timeline] = await Promise.all([
    read<ContactRow>(`/contacts/${row.id}`),
    read<{ entries: TimelineRow[] }>(`/contacts/${row.id}/timeline?limit=40`),
  ]);
  const contact = detail ?? row;
  const who = nameOf(contact);
  const entries = timeline?.entries ?? [];
  const thread = entries.find((entry) => entry.kind === "conversation")?.conversation_id ?? null;
  const [conversation, payments, quotes, tasks, calls] = await Promise.all([
    thread ? read<{ messages: { data: MessageRow[] } }>(`/conversations/${thread}`) : null,
    thread ? read<{ payment_requests: PaymentRow[] }>(`/conversations/${thread}/payment-requests`) : null,
    thread ? read<{ data: QuoteRow[] }>(`/quotes?conversation_id=${thread}`) : null,
    read<{ data: TaskRow[] }>(`/tasks?contact_id=${row.id}&limit=15`),
    read<{ data: CallRow[] }>(`/calls?contact_id=${row.id}&limit=6`),
  ]);
  const mark = records.mark({
    kind: "contact", id: row.id, title: who, text: contact.address ?? contact.business_name ?? "", conversation_id: thread,
  });
  const facts = [
    `phone ${nameOf({ phone_e164: contact.phone_e164 })}`,
    ...(contact.phones ?? []).map((phone) => `also ${nameOf(phone)}${phone.label ? ` (${phone.label})` : ""}`),
    contact.email && `email ${contact.email}`,
    contact.business_name && `business ${contact.business_name}`,
    contact.address && `address ${clip(contact.address, 160)}`,
    ...(contact.addresses ?? []).filter((place) => place.address !== contact.address)
      .map((place) => `also ${clip(place.address, 160)}${place.label ? ` (${place.label})` : ""}`),
    ...Object.entries(contact.custom_fields ?? {}).map(([key, value]) => `${key} ${clip(value, 120)}`),
    contact.tags?.length && `labels ${contact.tags.map((tag) => tag.name).join(", ")}`,
    contact.opted_out && "has asked not to be texted",
    contact.first_conversation_at && `customer since ${records.time(contact.first_conversation_at)}`,
    contact.notes && `notes "${clip(contact.notes, 500)}"`,
  ].filter(Boolean);
  const messages = (conversation ? conversation.messages.data : []).slice(0, TEXTS_READ).toReversed();
  // Nothing found and not allowed to look are different answers.
  const part = <Row>(title: string, rows: Row[] | null | undefined, line: (row: Row) => string, none: string) =>
    rows ? listed(title, rows.map((entry) => line(entry)), none) : `${title} ${CANT_SEE}`;
  return [
    `[${mark}] Customer ${who}: ${facts.join("; ")}`,
    thread
      ? part("Newest texts and crew notes, oldest first:", conversation && messages,
          (message) => messageLine(reading, message, thread, who), "No texts with them.")
      : "No texts with them.",
    part("Their tasks:", tasks?.data, (task) => taskLine(reading, task, who), "No tasks for them."),
    part("Their calls:", calls?.data, (call) => callLine(reading, call), "No calls with them."),
    ...(thread ? [
      part("Quotes:", quotes?.data.slice(0, 8), (quote) => quoteLine(reading, quote, who), "No quotes for them."),
      part("Payments:", payments?.payment_requests.slice(0, 8),
        (payment) => paymentLine(reading, payment, who), "No payments asked of them."),
    ] : ["No quotes or payments for them."]),
  ].join("\n");
}

interface SearchRows {
  conversations: { id: string; contact: Person | null; matched_message_id: string; matched_at: string; direction: string; snippet: string }[];
  contacts: (Person & { id: string })[];
  tasks: { id: string; title: string; conversation_id: string | null; done: boolean; matched_at: string }[];
  attachments: { id: string; file_name: string; conversation_id: string | null; created_at: string }[];
  voicemails: { call_session_id: string; caller_e164: string | null; started_at: string; snippet: string }[];
}

const PICTURE = /\.(jpe?g|png|gif|webp|heic|heif)$/i;

async function lookForWords({ read, records }: Reading, wanted: string): Promise<string> {
  const hits = await read<SearchRows>(`/search?q=${encodeURIComponent(wanted)}&limit=12`);
  if (!hits) return CANT_SEE;
  const lines = [
    ...hits.contacts.map((row) => `[${records.mark({
      kind: "contact", id: row.id, title: nameOf(row),
    })}] Customer ${nameOf(row)}`),
    ...hits.conversations.map((row) => {
      const who = nameOf(row.contact);
      const mark = records.mark({
        ...writtenBy(row.direction), id: row.id, message_id: row.matched_message_id, title: who, text: row.snippet,
        conversation_id: row.id, at: row.matched_at,
      });
      const by = { inbound: `${who} wrote`, note: `crew note about ${who}` }[row.direction] ?? `text to ${who}`;
      return `[${mark}] ${records.time(row.matched_at)}, ${by}: "${clip(row.snippet)}"`;
    }),
    ...hits.voicemails.map((row) => `[${records.mark({
      kind: "call", id: row.call_session_id, title: nameOf({ phone_e164: row.caller_e164 }), text: row.snippet, at: row.started_at,
    })}] ${records.time(row.started_at)}, voicemail from ${nameOf({ phone_e164: row.caller_e164 })}: "${clip(row.snippet)}"`),
    ...hits.tasks.map((row) => `[${records.mark({
      kind: "task", id: row.id, title: clip(row.title, 120), conversation_id: row.conversation_id,
      state: row.done ? "done" : null,
    })}] Task "${clip(row.title, 160)}", ${row.done ? "done" : "open"}`),
    ...hits.attachments.map((row) => `[${records.mark({
      // A camera's name for a picture tells nobody anything, so the apps say "Photo".
      ...(PICTURE.test(row.file_name) ? { kind: "photo", title: "" } : { kind: "file", title: row.file_name }),
      id: row.id, conversation_id: row.conversation_id, at: row.created_at,
    })}] File "${clip(row.file_name, 120)}", added ${records.time(row.created_at)}`),
  ];
  return listed(`Found for "${clip(wanted, 60)}":`, lines, `Nothing has the words "${clip(wanted, 60)}".`);
}

const within = (records: LouRecords, at: string, from?: string, to?: string) => {
  const on = records.dayOf(at);
  return (!from || on >= from) && (!to || on <= to);
};

async function lookAtTexts(reading: Reading, look: Extract<Look, { tool: "texts" }>): Promise<string> {
  const { read, records } = reading;
  const query = new URLSearchParams({ limit: "100", snoozed: "all" });
  if (look.person) {
    const person = findPerson(reading, look.person);
    if (!person) return noSuchPerson(look.person);
    query.set("assigned_user_id", person.user_id);
  }
  if (look.unassigned) query.set("unassigned", "true");
  const page = await read<{
    data: {
      id: string; status: string; contact: Person | null; assigned_user_id: string | null;
      last_message_at: string; last_message: Snippet | null;
    }[];
    next_cursor: string | null;
  }>(`/conversations?${query.toString()}`);
  if (!page) return CANT_SEE;
  const rows = page.data.filter((row) => within(records, row.last_message_at, look.from, look.to));
  const lines = rows.slice(0, 40).map((row) => {
    const who = nameOf(row.contact);
    const last = row.last_message;
    const mark = records.mark({
      ...writtenBy(last?.direction), id: row.id, message_id: last?.id ?? null, title: who, text: last?.body ?? "",
      conversation_id: row.id, at: row.last_message_at,
    });
    const by = last?.direction === "inbound" ? "they wrote last" : "we wrote last";
    const holder = row.assigned_user_id ? `with ${personName(reading, row.assigned_user_id)}` : "nobody has taken it";
    const newest = last ? `, ${by}: "${clip(last.body, 160)}"` : "";
    return `[${mark}] ${who}, ${records.time(row.last_message_at)}, ${row.status}, ${holder}${newest}`;
  });
  const more = page.next_cursor !== null && rows.length === page.data.length;
  return listed(`${more ? "The newest " : ""}${rows.length} conversations:`, lines, "No conversations match.");
}

async function lookAtCalls(reading: Reading, look: Extract<Look, { tool: "calls" }>): Promise<string> {
  const outcome = look.kind === "all" ? "" : `&outcome=${look.kind}`;
  const page = await reading.read<{ data: CallRow[]; next_cursor: string | null }>(`/calls?limit=100${outcome}`);
  if (!page) return CANT_SEE;
  const rows = page.data.filter((row) => within(reading.records, row.started_at, look.from, look.to));
  const more = page.next_cursor !== null && rows.length === page.data.length;
  return listed(`${more ? "The newest " : ""}${rows.length} calls:`,
    rows.slice(0, 40).map((row) => callLine(reading, row)), "No calls match.");
}

async function lookAtTasks(reading: Reading, look: Extract<Look, { tool: "tasks" }>): Promise<string> {
  const { records } = reading;
  const query = new URLSearchParams({ limit: "40", include_count: "true", status: look.status === "done" ? "done" : "open" });
  if (look.status === "late") query.set("overdue", "true");
  if (look.status === "done") query.set("sort", "updated");
  else query.set("sort", "due");
  if (look.words) query.set("q", look.words);
  if (look.from) {
    query.set("due_after", records.startOf(look.from));
    query.set("due_on_after", look.from);
  }
  if (look.to) {
    query.set("due_before", new Date(Date.parse(records.startOf(shiftDay(look.to, 1))) - 1000).toISOString());
    query.set("due_on_before", look.to);
  }
  if (look.person) {
    const person = findPerson(reading, look.person);
    if (!person) return noSuchPerson(look.person);
    query.set("assigned_user_id", person.user_id);
  }
  const page = await reading.read<{ data: TaskRow[]; total_count?: number }>(`/tasks?${query.toString()}`);
  if (!page) return CANT_SEE;
  const total = page.total_count ?? page.data.length;
  return listed(`${total} tasks match${total > page.data.length ? `, the first ${page.data.length} are` : ""}:`,
    page.data.map((task) => taskLine(reading, task)), "No tasks match.");
}

interface PlannerRows {
  days: string[];
  people: { id: string; name: string | null; days: Record<string, { off: boolean; start: string; end: string }> }[];
  tasks: { id: string; title: string; due: string | null; done: boolean; booked: boolean; assignee_ids: string[]; customer_text: { customer: string | null } | null }[];
  bookings: { task_id: string; assignee_id: string | null; date: string; start: string; end: string }[];
}

async function lookAtSchedule(reading: Reading, look: Extract<Look, { tool: "schedule" }>): Promise<string> {
  const { records } = reading;
  const wanted = look.person ? findPerson(reading, look.person) : null;
  if (look.person && !wanted) return noSuchPerson(look.person);
  const span = Math.round((Date.parse(look.to ?? look.from) - Date.parse(look.from)) / 86_400_000) + 1;
  const plan = await reading.read<PlannerRows>(`/planner?day=${look.from}&days=${Math.min(14, Math.max(1, span))}`);
  if (!plan) return CANT_SEE;
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]));
  const seen = (id: string | null) => !wanted || id === wanted.user_id;
  const markOf = (task: PlannerRows["tasks"][number], on: string, start?: string) => records.mark({
    kind: "task", id: task.id, title: clip(task.title, 120), text: task.customer_text?.customer ?? "",
    at: start ? timeOn(records, on, start) : `${on}T12:00:00Z`, all_day: !start,
    state: task.done ? "done" : null,
  });
  return plan.days.map((on) => {
    const bookings = plan.bookings.filter((row) => row.date === on && seen(row.assignee_id));
    const visits = bookings.toSorted((a, b) => a.start.localeCompare(b.start)).flatMap((row) => {
      const task = tasks.get(row.task_id);
      if (!task) return [];
      const customer = task.customer_text?.customer;
      return `[${markOf(task, on, row.start)}] ${row.start} to ${row.end}, ${row.assignee_id ? personName(reading, row.assignee_id) : "nobody yet"}: ` +
        `"${clip(task.title, 160)}"${customer ? ` for ${customer}` : ""}${task.done ? ", done" : ""}`;
    });
    const due = plan.tasks.filter((task) => task.due === on && !task.done && !task.booked &&
      (!wanted || task.assignee_ids.includes(wanted.user_id)))
      .map((task) => `[${markOf(task, on)}] due that day, no visit booked: "${clip(task.title, 160)}"`);
    const free = plan.people.filter((person) => seen(person.id)).flatMap((person) => {
      const that = person.days[on];
      if (!that) return [];
      if (that.off) return `${person.name ?? "Someone"} is off`;
      if (bookings.some((row) => row.assignee_id === person.id)) return [];
      return `${person.name ?? "Someone"} has nothing booked (works ${that.start} to ${that.end})`;
    });
    return [`${dayText(on)}:`, ...visits, ...due, ...free].join("\n");
  }).join("\n\n");
}

function timeOn(records: LouRecords, on: string, time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(Date.parse(records.startOf(on)) + (hours * 60 + minutes) * 60_000).toISOString();
}

async function lookAtMoney(reading: Reading): Promise<string> {
  const { read } = reading;
  const [owed, quotes] = await Promise.all([
    read<{ data: PaymentRow[]; total: number; totals: { currency: string; amount_cents: number }[] }>("/payment-requests"),
    read<{ data: QuoteRow[]; total?: number }>("/quotes?status=outstanding"),
  ]);
  if (!owed && !quotes) return CANT_SEE;
  const sums = (owed?.totals ?? []).map((row) => moneyText(row.amount_cents, row.currency)).join(" and ");
  const waiting = new Map<string, number>();
  for (const quote of quotes?.data ?? []) {
    waiting.set(quote.currency, (waiting.get(quote.currency) ?? 0) + quote.amount_cents);
  }
  const quoted = [...waiting].map(([currency, cents]) => moneyText(cents, currency)).join(" and ");
  return [
    listed(`Owed by customers: ${sums} in total, ${owed?.total ?? 0} payments, oldest first:`,
      (owed?.data ?? []).slice(0, 40).map((row) => paymentLine(reading, row)), "No customer owes money."),
    listed(`Quotes waiting for an answer: ${quoted} in total, ${quotes?.total ?? quotes?.data.length ?? 0} quotes, oldest first:`,
      (quotes?.data ?? []).slice(0, 30).map((row) => quoteLine(reading, row)), "No quote is waiting for an answer."),
  ].join("\n\n");
}

interface QueueRow { conversation_id: string; contact: Person | null; last_message_at: string; last_message?: Snippet | null }
interface QueueTask {
  task_id: string; title: string; conversation_id: string | null; due_at: string | null; due_on?: string | null;
  scheduled_at?: string | null; customer?: string | null; overdue: boolean;
}

async function lookAtWaiting(reading: Reading): Promise<string> {
  const { read, records } = reading;
  const queue = await read<{
    waiting_on_you: QueueRow[]; follow_ups?: QueueRow[]; my_tasks: QueueTask[];
    triage: { conversations: QueueRow[]; tasks: QueueTask[] } | null;
    totals?: { waiting_on_you: number; my_tasks: number; triage_conversations: number; triage_tasks: number };
  }>("/for-you");
  if (!queue) return CANT_SEE;
  const talk = (rows: QueueRow[]) => rows.map((row) => {
    const who = nameOf(row.contact);
    const mark = records.mark({
      ...writtenBy(row.last_message?.direction), id: row.conversation_id, message_id: row.last_message?.id ?? null, title: who,
      text: row.last_message?.body ?? "", conversation_id: row.conversation_id, at: row.last_message_at,
    });
    return `[${mark}] ${who}, since ${records.time(row.last_message_at)}${row.last_message ? `: "${clip(row.last_message.body, 160)}"` : ""}`;
  });
  const work = (rows: QueueTask[]) => rows.map((row) =>
    `${taskLine(reading, { ...row, id: row.task_id }, row.customer)}${row.overdue ? ", late" : ""}`);
  const { totals, triage } = queue;
  return [
    listed(`Customers waiting for the person asking (${totals?.waiting_on_you ?? queue.waiting_on_you.length}):`,
      talk(queue.waiting_on_you), "No customer is waiting for the person asking."),
    listed("Reminders to get back to a customer:", talk(queue.follow_ups ?? []), "No reminders are due."),
    listed(`Tasks of the person asking (${totals?.my_tasks ?? queue.my_tasks.length}):`,
      work(queue.my_tasks), "The person asking has no tasks."),
    listed(`Conversations nobody has taken (${totals?.triage_conversations ?? triage?.conversations.length ?? 0}):`,
      talk(triage?.conversations ?? []), "Every conversation has somebody."),
    listed(`Tasks nobody has taken (${totals?.triage_tasks ?? triage?.tasks.length ?? 0}):`,
      work(triage?.tasks ?? []), "Every task has somebody."),
  ].join("\n\n");
}

async function lookAtWorkspace({ read, records, asker }: Reading): Promise<string> {
  const [company, usage, numbers] = await Promise.all([
    read<{ name: string; plan: string | null; business_hours?: Record<string, { open: string; close: string } | null> | null }>("/company"),
    read<{
      used_segments: number; included_segments: number; period_end: string | null;
      voice?: { used_minutes: number; included_minutes: number };
    }>("/usage"),
    read<{ data: { number_e164: string | null; status: string }[] }>("/numbers"),
  ]);
  const hours = company?.business_hours && Object.entries(company.business_hours)
    .map(([on, open]) => `${on} ${open ? `${open.open} to ${open.close}` : "closed"}`).join(", ");
  const minutes = usage?.voice ? `, ${usage.voice.used_minutes} of ${usage.voice.included_minutes} calling minutes used` : "";
  const ends = usage?.period_end ? `, ends ${records.time(usage.period_end)}` : "";
  return [
    company && `Workspace ${company.name}, ${company.plan ?? "no"} plan, times in ${records.timezone}.`,
    hours && `Business hours: ${hours}.`,
    `Team: ${asker.people.filter((person) => !person.deactivated_at).map((person) => `${person.display_name} (${person.role})`).join(", ")}.`,
    numbers && `Phone numbers: ${numbers.data.map((row) =>
      `${nameOf({ phone_e164: row.number_e164 })}, ${row.status}`).join("; ") || "none"}.`,
    usage && `This billing period: ${usage.used_segments} of ${usage.included_segments} included texts sent${minutes}${ends}.`,
  ].filter(Boolean).join("\n");
}
