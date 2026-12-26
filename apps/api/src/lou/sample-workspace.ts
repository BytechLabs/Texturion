/**
 * A made-up crew and the answers our routes would give about it, so Lou can be
 * tried without a database. Every name and number is invented.
 *
 * It is Monday, January 5, 2026, 10:00 in Toronto, and Sam is asking.
 */
import type { LouAsker, LouRead } from "./lookups";

export const SAMPLE_NOW = Date.parse("2026-01-05T15:00:00Z");
export const SAMPLE_TIMEZONE = "America/Toronto";

const SAM = "11111111-1111-4111-8111-111111111111";
const PRIYA = "22222222-2222-4222-8222-222222222222";
const MARCO = "33333333-3333-4333-8333-333333333333";

export const SAMPLE_ASKER: LouAsker = {
  userId: SAM,
  people: [
    { user_id: SAM, display_name: "Sam Lee", role: "owner", deactivated_at: null },
    { user_id: PRIYA, display_name: "Priya Shah", role: "admin", deactivated_at: null },
    { user_id: MARCO, display_name: "Marco Diaz", role: "member", deactivated_at: null },
  ],
};

interface SampleCustomer {
  id: string; name: string; phone_e164: string; address: string | null; notes: string | null;
  email: string | null; business_name: string | null; assigned: string | null; opted_out?: boolean;
  texts: [at: string, direction: "inbound" | "outbound" | "note", body: string, by?: string, file?: string][];
}

/** Newest activity first, which is how every list in the apps comes back. */
const CUSTOMERS: SampleCustomer[] = [
  {
    id: "dana", name: "Dana Reyes", phone_e164: "+12025550143", address: "12 Oak Street, Hamilton", notes: "Two dogs, call before opening the gate",
    email: "dana@example.com", business_name: null, assigned: SAM,
    texts: [
      ["2026-01-02T14:10:00Z", "outbound", "Hi Dana, the gutter repair comes to $450. Here is the link to pay.", SAM],
      ["2026-01-02T16:30:00Z", "note", "Gate code is 4417, side door sticks", PRIYA],
      ["2026-01-05T13:45:00Z", "inbound", "Morning! Can you come Thursday instead of Wednesday? Also the downspout is loose again."],
    ],
  },
  {
    id: "tom", name: "Tom Walsh", phone_e164: "+12025550118", address: "88 Birch Road, Burlington", notes: null,
    email: null, business_name: "Walsh Rentals", assigned: null,
    texts: [
      ["2026-01-04T19:00:00Z", "inbound", "Do you do furnace tune-ups? Need a price for three units."],
      ["2026-01-05T12:20:00Z", "inbound", "Hello, anyone there?"],
    ],
  },
  {
    id: "marie", name: "Marie Tremblay", phone_e164: "+12025550162", address: "5 rue des Érables, Gatineau", notes: "Prefers French",
    email: null, business_name: null, assigned: PRIYA,
    texts: [
      ["2026-01-03T15:00:00Z", "outbound", "Bonjour Marie, le devis pour le chauffe-eau est de 1 250,50 $.", PRIYA],
      ["2026-01-04T17:05:00Z", "inbound", "Merci, j'y pense et je vous reviens mercredi."],
    ],
  },
  {
    id: "lakeside", name: "Lakeside Condos", phone_e164: "+12025550177", address: "400 Lakeshore Drive, Oakville", notes: "Invoice to the property manager, Jean",
    email: "office@example.com", business_name: "Lakeside Property Management", assigned: MARCO,
    texts: [
      ["2025-12-30T18:00:00Z", "inbound", "Unit 204 has a leak under the sink, photo attached.", undefined, "leak-204.jpg"],
      ["2025-12-30T18:20:00Z", "outbound", "On it. Marco can be there Tuesday at 1.", MARCO],
    ],
  },
  {
    id: "ola", name: "Ola Berg", phone_e164: "+12025550199", address: null, notes: null,
    email: null, business_name: null, assigned: null, opted_out: true,
    texts: [["2025-12-20T15:00:00Z", "inbound", "STOP"]],
  },
];

const TASKS = [
  { id: "t-gutter", title: "Fix gutter and downspout", customer: "dana", due_on: "2026-01-07", done: false, who: [SAM], visit: ["2026-01-07", "09:00", "11:00"], details: "Bring the 10 foot ladder" },
  { id: "t-leak", title: "Repair leak under sink, unit 204", customer: "lakeside", due_on: "2026-01-06", done: false, who: [MARCO], visit: ["2026-01-06", "13:00", "14:30"], details: "Shutoff is in the hall closet" },
  { id: "t-heater", title: "Order water heater part", customer: "marie", due_on: "2026-01-02", done: false, who: [PRIYA], visit: null, details: null },
  { id: "t-van", title: "Oil change for the van", customer: null, due_on: "2026-01-09", done: false, who: [], visit: null, details: null },
  { id: "t-filter", title: "Replace furnace filter", customer: "lakeside", due_on: "2025-12-29", done: true, who: [MARCO], visit: null, details: null },
] as const;

const PAYMENTS = [
  { id: "p-lakeside", customer: "lakeside", amount_cents: 82_000, description: "Boiler service", state: "expired", created_at: "2025-12-01T15:00:00Z", paid_at: null },
  { id: "p-dana", customer: "dana", amount_cents: 45_000, description: "Gutter repair", state: "requested", created_at: "2026-01-02T14:10:00Z", paid_at: null },
  { id: "p-old", customer: "dana", amount_cents: 20_000, description: "Eavestrough cleaning", state: "paid", created_at: "2025-11-10T15:00:00Z", paid_at: "2025-11-11T15:00:00Z" },
];

const QUOTES = [
  { id: "q-marie", customer: "marie", amount_cents: 125_050, description: "New water heater, installed", effective_status: "viewed", sent_at: "2026-01-03T15:00:00Z", expires_at: "2026-02-02T15:00:00Z", created_at: "2026-01-03T14:50:00Z" },
];

const CALLS = [
  { id: "k-1", customer: "tom", outcome: "voicemail", started_at: "2026-01-05T14:05:00Z", by: null, seconds: 0, voicemail: "Hi, it's Tom Walsh. The furnace at 88 Birch is making a grinding noise, call me back please." },
  { id: "k-2", customer: null, caller: "+12025550105", outcome: "missed", started_at: "2026-01-05T13:10:00Z", by: null, seconds: 0, voicemail: null },
  { id: "k-3", customer: "dana", outcome: "answered", started_at: "2026-01-02T20:00:00Z", by: "Priya Shah", seconds: 240, voicemail: null },
];

const customerOf = (id: string | null) => CUSTOMERS.find((row) => row.id === id) ?? null;
const summary = (id: string | null) => {
  const row = customerOf(id);
  return row && { id: `c-${row.id}`, name: row.name, phone_e164: row.phone_e164 };
};
const threadOf = (id: string) => `conv-${id}`;
const customerIn = (path: string, prefix: string) => customerOf(path.split("/")[2]?.slice(prefix.length) ?? null);
const instant = (day: string, time: string) => new Date(`${day}T${time}:00-05:00`).toISOString();
const has = (text: string | null, words: string) => (text ?? "").toLowerCase().includes(words.toLowerCase());
const messageId = (row: SampleCustomer, index: number) => `m-${row.id}-${index}`;

const taskRow = (task: (typeof TASKS)[number]) => ({
  id: task.id, title: task.title, description: task.details, conversation_id: task.customer && threadOf(task.customer),
  due_at: null, due_on: task.due_on, scheduled_at: task.visit && instant(task.visit[0], task.visit[1]), done: task.done,
  assignee_ids: [...task.who], contact: summary(task.customer), addr_street: null,
});
const paymentRow = (row: (typeof PAYMENTS)[number]) => ({
  ...row, conversation_id: threadOf(row.customer), contact_id: `c-${row.customer}`, currency: "cad", contact: summary(row.customer),
});
const quoteRow = (row: (typeof QUOTES)[number]) => ({
  ...row, conversation_id: threadOf(row.customer), contact_id: `c-${row.customer}`, currency: "cad", contact: summary(row.customer),
});
const callRow = (call: (typeof CALLS)[number]) => ({
  id: call.id, call_session_id: `s-${call.id}`, direction: "inbound", outcome: call.outcome, started_at: call.started_at,
  contact_name: customerOf(call.customer)?.name ?? null, caller_name: null,
  caller_e164: customerOf(call.customer)?.phone_e164 ?? call.caller ?? null, conversation_id: call.customer && threadOf(call.customer),
  forward_seconds: call.seconds, answered_by_name: call.by, voicemail_transcript: call.voicemail,
});
const threadRow = (row: SampleCustomer) => {
  const index = row.texts.length - 1;
  const [at, direction, body] = row.texts[index];
  return {
    id: threadOf(row.id), status: "open", contact: summary(row.id), assigned_user_id: row.assigned, last_message_at: at,
    last_message: { id: messageId(row, index), direction, body, created_at: at },
  };
};

function contacts(query: URLSearchParams) {
  const words = query.get("q") ?? "";
  const digits = words.replaceAll(/\D/g, "");
  return { data: CUSTOMERS.filter((row) => has(row.name, words) || has(row.business_name, words) || (digits.length > 3 && row.phone_e164.includes(digits)))
    .map((row) => ({ ...summary(row.id), ...row, id: `c-${row.id}` })) };
}

function tasks(query: URLSearchParams) {
  const customer = query.get("contact_id");
  const data = TASKS.filter((task) =>
    (customer ? `c-${task.customer}` === customer : task.done === (query.get("status") === "done")) &&
    (query.get("overdue") !== "true" || task.due_on < "2026-01-05") &&
    (!query.get("due_on_after") || task.due_on >= query.get("due_on_after")!) &&
    (!query.get("due_on_before") || task.due_on <= query.get("due_on_before")!) &&
    (!query.get("assigned_user_id") || (task.who as readonly string[]).includes(query.get("assigned_user_id")!)) &&
    (!query.get("q") || has(task.title, query.get("q")!)));
  return { data: data.map((task) => taskRow(task)), total_count: data.length };
}

function search(query: URLSearchParams) {
  const words = query.get("q") ?? "";
  return {
    contacts: CUSTOMERS.filter((row) => has(row.name, words)).map((row) => summary(row.id)),
    conversations: CUSTOMERS.flatMap((row) => row.texts.flatMap(([at, direction, body], index) => has(body, words)
      ? { id: threadOf(row.id), contact: summary(row.id), matched_message_id: messageId(row, index), matched_at: at, direction, snippet: body } : [])),
    tasks: TASKS.filter((task) => has(task.title, words) || has(task.details, words))
      .map((task) => ({ ...taskRow(task), matched_at: `${task.due_on}T12:00:00Z` })),
    attachments: CUSTOMERS.flatMap((row) => row.texts.flatMap((text) => text[4] && has(text[4], words)
      ? { id: `f-${row.id}`, file_name: text[4], conversation_id: threadOf(row.id), created_at: text[0] } : [])),
    voicemails: CALLS.filter((call) => has(call.voicemail, words)).map((call) => ({
      call_session_id: `s-${call.id}`, caller_e164: callRow(call).caller_e164, started_at: call.started_at, snippet: call.voicemail,
    })),
  };
}

function planner(query: URLSearchParams) {
  const first = Date.parse(query.get("day") ?? "2026-01-05");
  const days = Array.from({ length: Number(query.get("days") ?? 7) }, (_, at) => new Date(first + at * 86_400_000).toISOString().slice(0, 10));
  return {
    days,
    people: SAMPLE_ASKER.people.map((person) => ({
      id: person.user_id, name: person.display_name,
      days: Object.fromEntries(days.map((on) => [on, {
        off: [0, 6].includes(new Date(on).getUTCDay()) || (person.user_id === PRIYA && on === "2026-01-08"), start: "08:00", end: "17:00",
      }])),
    })),
    tasks: TASKS.map((task) => ({
      id: task.id, title: task.title, due: task.due_on, done: task.done, booked: task.visit !== null, assignee_ids: [...task.who],
      customer_text: task.customer ? { customer: customerOf(task.customer)?.name ?? null } : null,
    })),
    bookings: TASKS.flatMap((task) => task.visit && days.includes(task.visit[0])
      ? { task_id: task.id, assignee_id: task.who[0], date: task.visit[0], start: task.visit[1], end: task.visit[2] } : []),
  };
}

function customerPage(row: SampleCustomer) {
  return { ...summary(row.id), ...row, id: `c-${row.id}`, tags: [], first_conversation_at: row.texts[0][0] };
}

const ROUTES: [pattern: RegExp, answer: (path: string, query: URLSearchParams) => unknown][] = [
  [/^\/contacts$/, (_path, query) => contacts(query)],
  [/^\/contacts\/c-\w+$/, (path) => customerPage(customerIn(path, "c-")!)],
  [/^\/contacts\/c-\w+\/timeline$/, (path) => {
    const row = customerIn(path, "c-")!;
    return { entries: [{ kind: "conversation", id: threadOf(row.id), conversation_id: threadOf(row.id), occurred_at: row.texts.at(-1)![0] }] };
  }],
  [/^\/conversations$/, (_path, query) => ({
    data: CUSTOMERS.filter((row) => (query.get("unassigned") !== "true" || row.assigned === null) &&
      (!query.get("assigned_user_id") || row.assigned === query.get("assigned_user_id"))).map((row) => threadRow(row)),
    next_cursor: null,
  })],
  [/^\/conversations\/conv-\w+$/, (path) => {
    const row = customerIn(path, "conv-")!;
    return { messages: { data: row.texts.map(([at, direction, body, by, file], index) => ({
      id: messageId(row, index), direction, body, created_at: at, sent_by_user_id: by ?? null, attachments: file ? [{ file_name: file }] : [],
    })).toReversed() } };
  }],
  [/^\/conversations\/conv-\w+\/payment-requests$/, (path) => ({
    payment_requests: PAYMENTS.filter((pay) => pay.customer === customerIn(path, "conv-")!.id).map((pay) => paymentRow(pay)),
  })],
  [/^\/quotes$/, (_path, query) => {
    const data = QUOTES.filter((quote) => !query.get("conversation_id") || threadOf(quote.customer) === query.get("conversation_id"));
    return { data: data.map((quote) => quoteRow(quote)), total: data.length };
  }],
  [/^\/payment-requests$/, () => {
    const data = PAYMENTS.filter((pay) => pay.state !== "paid");
    return { data: data.map((pay) => paymentRow(pay)), total: data.length,
      totals: [{ currency: "cad", amount_cents: data.reduce((sum, pay) => sum + pay.amount_cents, 0) }] };
  }],
  [/^\/tasks$/, (_path, query) => tasks(query)],
  [/^\/calls$/, (_path, query) => ({
    data: CALLS.filter((call) => (!query.get("outcome") || call.outcome === query.get("outcome")) &&
      (!query.get("contact_id") || `c-${call.customer}` === query.get("contact_id"))).map((call) => callRow(call)),
    next_cursor: null,
  })],
  [/^\/search$/, (_path, query) => search(query)],
  [/^\/planner$/, (_path, query) => planner(query)],
  [/^\/for-you$/, () => {
    const row = (id: string) => ({ ...threadRow(customerOf(id)!), conversation_id: threadOf(id) });
    const task = (id: string) => {
      const found = TASKS.find((entry) => entry.id === id)!;
      return { ...taskRow(found), task_id: id, customer: customerOf(found.customer)?.name ?? null, overdue: found.due_on < "2026-01-05" };
    };
    return {
      waiting_on_you: [row("dana")], follow_ups: [], my_tasks: [task("t-gutter")],
      triage: { conversations: [row("tom")], tasks: [task("t-van")] },
      totals: { waiting_on_you: 1, my_tasks: 1, triage_conversations: 1, triage_tasks: 1 },
    };
  }],
  [/^\/company$/, () => ({
    name: "Lee Home Services", plan: "pro",
    business_hours: { mon: { open: "08:00", close: "17:00" }, sat: null },
  })],
  [/^\/usage$/, () => ({
    used_segments: 812, included_segments: 2500, period_end: "2026-01-20T05:00:00Z", voice: { used_minutes: 96, included_minutes: 1000 },
  })],
  [/^\/numbers$/, () => ({ data: [{ number_e164: "+12025550100", status: "active" }] })],
];

/** What the asker would be told by our own routes. A path nobody wrote an answer for is a mistake in the test. */
export const sampleRead: LouRead = async <T>(path: string) => {
  const [route, query] = path.split("?");
  const found = ROUTES.find(([pattern]) => pattern.test(route));
  if (!found) throw new Error(`the sample workspace has no ${route}`);
  return found[1](route, new URLSearchParams(query)) as T;
};
