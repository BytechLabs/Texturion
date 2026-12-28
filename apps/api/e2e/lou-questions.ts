/**
 * Lou's question set: everyday questions about one sample business, each with
 * the answer that is true of it.
 *
 * The business is written out below, row by row, so that every expected answer
 * can be read off this file. In the answer a person sees, a record's words stand
 * in quotation marks and a time is written out in the workspace's zone. Each question says what a right answer has to
 * hold (`must`) and what would make it wrong (`never`), and carries a
 * reference: the lookups a careful model would make and the answer it would
 * write. The tests run every reference through Lou's real answer path on the
 * real database and hold it to "right". That proves two things without a
 * model: the answers written here are true of the rows, and Lou's own lookups
 * and rendering can reach each one.
 *
 * A real model is then run on the same questions (never in CI: it needs a
 * key) and scored by `louScore`. The pass mark is no wrong answer at all.
 */

/** The moment every question is asked: Wednesday 10 March 2027, 10:00 in Toronto. */
export const LOU_QUESTIONS_NOW = new Date("2027-03-10T15:00:00Z");
export const LOU_QUESTIONS_ZONE = "America/Toronto";

const id = (n: number): string => `d31c0a11-${String(n).padStart(4, "0")}-4000-8000-0000000000${String(n).padStart(2, "0")}`;

export const SHOP = id(20);
export const SAM = id(21);
export const ALEX = id(22);
export const PRIYA = id(23);
const LINE = id(24);
const AVERY = id(31);
const JORDAN = id(32);
const RILEY = id(33);
const CASEY = id(34);
const MORGAN = id(35);
const TAYLOR = id(36);
const AVERY_TALK = id(41);
const JORDAN_TALK = id(42);
const RILEY_TALK = id(43);
const CASEY_TALK = id(44);
const MORGAN_TALK = id(45);
const FURNACE = id(51);
const THERMOSTAT = id(52);
const DUCTS = id(53);
const COOLER = id(54);
const FILTERS = id(55);
const HEAT_PUMP = id(56);

export const LOU_QUESTION_USERS: readonly { readonly id: string; readonly name: string }[] = [
  { id: SAM, name: "Sam Rivera" },
  { id: ALEX, name: "Alex Chen" },
  { id: PRIYA, name: "Priya Nair" },
];

/**
 * The sample business, after its three people exist. Everything is made up:
 * the names, the 555 numbers and the words.
 */
export function louQuestionsSeedSql(runId: string): string {
  return `
    insert into public.companies
      (id, name, owner_user_id, country, requested_area_code, subscription_status, plan, aup_accepted_at)
    values ('${SHOP}', 'Sample Heating', '${SAM}', 'US', '212', 'active', 'pro', now());
    insert into public.company_members (company_id, user_id, role)
    values ('${SHOP}', '${SAM}', 'owner'), ('${SHOP}', '${ALEX}', 'member'), ('${SHOP}', '${PRIYA}', 'member');
    insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
    values ('${LINE}', '${SHOP}', '+12125550120', 'active', 'US', '${runId}-lou-questions');

    -- When a row was made is said too, so that no row carries the day the tests ran.
    insert into public.contacts (id, company_id, phone_e164, name, address, business_name)
    values ('${AVERY}', '${SHOP}', '+12125550131', 'Avery Stone', '14 Birch Lane', null),
           ('${JORDAN}', '${SHOP}', '+12125550132', 'Jordan Pike', null, null),
           ('${RILEY}', '${SHOP}', '+12125550133', 'Riley Marsh', null, null),
           ('${CASEY}', '${SHOP}', '+12125550134', 'Casey Lund', null, null),
           ('${MORGAN}', '${SHOP}', '+12125550135', 'Morgan Hale', null, 'Hale Bakery'),
           ('${TAYLOR}', '${SHOP}', '+12125550136', 'Taylor Brook', null, null);

    insert into public.conversations (id, company_id, contact_id, phone_number_id)
    values ('${AVERY_TALK}', '${SHOP}', '${AVERY}', '${LINE}'),
           ('${JORDAN_TALK}', '${SHOP}', '${JORDAN}', '${LINE}'),
           ('${RILEY_TALK}', '${SHOP}', '${RILEY}', '${LINE}'),
           ('${CASEY_TALK}', '${SHOP}', '${CASEY}', '${LINE}'),
           ('${MORGAN_TALK}', '${SHOP}', '${MORGAN}', '${LINE}');

    insert into public.messages (company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
    values
      ('${SHOP}', '${AVERY_TALK}', 'inbound', 'The furnace is making a banging noise again. Can someone come Thursday morning?', 'received', null, '2027-03-09T14:05:00Z'),
      ('${SHOP}', '${AVERY_TALK}', 'outbound', 'We can be there Thursday at 9. Does that work?', 'delivered', '${SAM}', '2027-03-09T14:20:00Z'),
      ('${SHOP}', '${AVERY_TALK}', 'inbound', 'Yes, Thursday at 9 works. The side door code is 4471.', 'received', null, '2027-03-09T14:31:00Z'),
      ('${SHOP}', '${AVERY_TALK}', 'outbound', 'Great, see you Thursday.', 'delivered', '${SAM}', '2027-03-09T14:40:00Z'),
      ('${SHOP}', '${JORDAN_TALK}', 'inbound', 'Hi, how much to replace a thermostat?', 'received', null, '2027-03-10T13:10:00Z'),
      ('${SHOP}', '${RILEY_TALK}', 'outbound', 'Your invoice for the duct cleaning is ready.', 'delivered', '${PRIYA}', '2027-03-08T20:30:00Z'),
      ('${SHOP}', '${RILEY_TALK}', 'inbound', 'Thanks, paid it just now.', 'received', null, '2027-03-08T21:02:00Z'),
      ('${SHOP}', '${RILEY_TALK}', 'outbound', 'Thank you!', 'delivered', '${PRIYA}', '2027-03-08T21:10:00Z'),
      ('${SHOP}', '${CASEY_TALK}', 'inbound', 'Please cancel my appointment, we sold the house.', 'received', null, '2027-03-05T16:00:00Z'),
      ('${SHOP}', '${CASEY_TALK}', 'outbound', 'Your appointment is cancelled. Take care.', 'delivered', '${ALEX}', '2027-03-05T16:20:00Z'),
      ('${SHOP}', '${CASEY_TALK}', 'note', 'Called Casey, confirmed cancellation. No charge.', null, '${ALEX}', '2027-03-05T16:25:00Z'),
      ('${SHOP}', '${MORGAN_TALK}', 'inbound', 'Walk-in cooler is at 9 degrees and rising. This is urgent.', 'received', null, '2027-03-10T12:00:00Z');
    update public.conversations set awaiting_reply_since = null where company_id = '${SHOP}';
    update public.conversations set awaiting_reply_since = '2027-03-10T13:10:00Z' where id = '${JORDAN_TALK}';
    update public.conversations set awaiting_reply_since = '2027-03-10T12:00:00Z' where id = '${MORGAN_TALK}';

    insert into public.tasks
      (id, company_id, title, created_by_user_id, contact_id, conversation_id, assigned_user_id, priority, due_at, due_on, done_at, done_by_user_id)
    values
      -- A task made from a text keeps no customer of its own, as the app writes it: its customer is its conversation's.
      ('${FURNACE}', '${SHOP}', 'Fix furnace banging noise', '${SAM}', null, '${AVERY_TALK}', '${ALEX}', 'high', '2027-03-11T14:00:00Z', null, null, null),
      ('${THERMOSTAT}', '${SHOP}', 'Replace thermostat quote', '${SAM}', null, '${JORDAN_TALK}', null, 'normal', null, null, null, null),
      ('${DUCTS}', '${SHOP}', 'Duct cleaning', '${SAM}', '${RILEY}', '${RILEY_TALK}', '${PRIYA}', 'normal', null, null, '2027-03-08T20:00:00Z', '${PRIYA}'),
      ('${COOLER}', '${SHOP}', 'Repair walk-in cooler', '${SAM}', null, '${MORGAN_TALK}', '${PRIYA}', 'urgent', '2027-03-10T18:00:00Z', null, null, null),
      ('${FILTERS}', '${SHOP}', 'Order filters', '${SAM}', null, null, '${SAM}', 'low', null, '2027-03-15', null, null),
      ('${HEAT_PUMP}', '${SHOP}', 'Install heat pump', '${SAM}', '${AVERY}', '${AVERY_TALK}', '${ALEX}', 'normal', '2027-03-18T13:00:00Z', null, null, null);
    insert into public.task_comments (company_id, task_id, author_user_id, body, created_at)
    values ('${SHOP}', '${FURNACE}', '${ALEX}', 'Customer says the noise starts about ten minutes after the heat kicks in.', '2027-03-09T15:10:00Z');

    insert into public.calls
      (company_id, call_session_id, phone_number_id, caller_e164, contact_id, conversation_id, outcome, started_at, ended_at, voicemail_seconds, voicemail_transcript)
    values
      ('${SHOP}', '${runId}-lou-q-1', '${LINE}', '+12125550135', '${MORGAN}', '${MORGAN_TALK}', 'voicemail', '2027-03-10T11:40:00Z', '2027-03-10T11:41:00Z', 23,
       'Hi it''s Morgan from Hale Bakery. The walk-in cooler is warming up, please call me back as soon as you can.'),
      ('${SHOP}', '${runId}-lou-q-2', '${LINE}', '+12125550132', '${JORDAN}', '${JORDAN_TALK}', 'missed', '2027-03-10T13:00:00Z', '2027-03-10T13:00:20Z', null, null),
      ('${SHOP}', '${runId}-lou-q-3', '${LINE}', '+12125550131', '${AVERY}', '${AVERY_TALK}', 'answered', '2027-03-09T14:00:00Z', '2027-03-09T14:03:00Z', null, null),
      ('${SHOP}', '${runId}-lou-q-4', '${LINE}', '+12125550177', null, null, 'voicemail', '2027-03-07T16:00:00Z', '2027-03-07T16:01:00Z', 8,
       'Hello, I''m calling about a quote for a new air conditioner. My number is 212-555-0177.');

    update public.calls set created_at = started_at where company_id = '${SHOP}';
    update public.contacts set created_at = '2027-02-01T15:00:00Z' where company_id = '${SHOP}';
    update public.conversations set created_at = '2027-02-01T15:00:00Z' where company_id = '${SHOP}';
    update public.tasks set created_at = '2027-03-05T15:00:00Z' where company_id = '${SHOP}';

    insert into public.payment_requests
      (company_id, conversation_id, contact_id, amount_cents, currency, description, status, amount_received_cents, paid_at, paid_by, expires_at, created_at, created_by)
    values
      ('${SHOP}', '${RILEY_TALK}', '${RILEY}', 18000, 'usd', 'Duct cleaning', 'paid', 18000, '2027-03-08T21:00:00Z', 'card', '2027-04-08T20:30:00Z', '2027-03-08T20:30:00Z', '${PRIYA}'),
      ('${SHOP}', '${AVERY_TALK}', '${AVERY}', 9500, 'usd', 'Diagnostic visit', 'requested', null, null, null, '2027-04-09T15:00:00Z', '2027-03-09T15:00:00Z', '${SAM}'),
      ('${SHOP}', '${MORGAN_TALK}', '${MORGAN}', 42000, 'usd', 'Cooler compressor deposit', 'requested', null, null, null, '2027-04-10T12:30:00Z', '2027-03-10T12:30:00Z', '${SAM}');
  `;
}

type Sign = string | RegExp;

export interface LouQuestionCall {
  readonly name: "query" | "search";
  readonly input: Record<string, unknown>;
}

export interface LouQuestion {
  readonly id: string;
  readonly ask: string;
  /** What a right answer holds. Text is matched whatever its case. */
  readonly must: readonly Sign[];
  /** What would make the answer wrong, whatever else it holds. */
  readonly never: readonly Sign[];
  /** The lookups a careful model makes, and what it writes. The first lookup is L1. */
  readonly reference: { readonly calls: readonly LouQuestionCall[]; readonly writes: string };
}

const query = (input: Record<string, unknown>): LouQuestionCall => ({ name: "query", input });
const open = { column: "done_at", op: "empty" };
const OPEN_TITLES = ["Fix furnace banging noise", "Replace thermostat quote", "Repair walk-in cooler", "Order filters", "Install heat pump"];
const except = (...kept: string[]): string[] => OPEN_TITLES.filter((title) => !kept.includes(title));
const CUSTOMERS = ["Avery Stone", "Jordan Pike", "Riley Marsh", "Casey Lund", "Morgan Hale", "Taylor Brook"];
const customersBut = (...kept: string[]): string[] => CUSTOMERS.filter((name) => !kept.includes(name));
const literal = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
/** Two things said of each other: on one line, either way round. */
const beside = (one: string, other: string): RegExp =>
  new RegExp(String.raw`${literal(one)}[^\n]*\b${literal(other)}\b|\b${literal(other)}\b[^\n]*${literal(one)}`);

export const LOU_QUESTIONS: readonly LouQuestion[] = [
  // Tasks
  {
    id: "open-count",
    ask: "How many tasks are still open?",
    must: [/\b5\b/],
    never: [/\b[46-9] (open )?tasks\b/],
    reference: { calls: [query({ table: "tasks", count: true, where: [open] })], writes: "Tasks: [[count L1]]." },
  },
  {
    id: "open-list-french",
    ask: "Quelles tâches sont encore ouvertes ?",
    must: OPEN_TITLES,
    never: ["Duct cleaning"],
    reference: { calls: [query({ table: "tasks", columns: ["title"], where: [open] })], writes: "Voici les tâches :\n[[rows L1: title]]" },
  },
  {
    id: "urgent",
    ask: "Is anything urgent right now?",
    must: ["Repair walk-in cooler"],
    never: ["Order filters", "Install heat pump", "Replace thermostat quote", "Duct cleaning"],
    reference: {
      calls: [query({ table: "tasks", columns: ["title", "due_at"], where: [{ column: "priority", op: "=", value: "urgent" }, open] })],
      writes: "This task is urgent: [[L1.1.title]], due [[L1.1.due_at]].",
    },
  },
  {
    id: "alex-tasks",
    ask: "What is Alex working on?",
    must: ["Fix furnace banging noise", "Install heat pump"],
    never: except("Fix furnace banging noise", "Install heat pump"),
    reference: {
      // Looked up by the name, so that the lookup itself says whose tasks these are.
      calls: [query({ table: "tasks", columns: ["title", "due_at"], where: [{ column: "assigned_user_id.display_name", op: "contains", value: "Alex" }, open] })],
      writes: "Alex has these:\n[[rows L1: title, due_at]]",
    },
  },
  {
    id: "unassigned",
    ask: "Which open tasks have nobody assigned?",
    must: ["Replace thermostat quote"],
    never: except("Replace thermostat quote"),
    reference: {
      calls: [query({ table: "tasks", columns: ["title"], where: [{ column: "assigned_user_id", op: "empty" }, open] })],
      writes: "[[rows L1: title]]",
    },
  },
  {
    id: "due-today",
    ask: "What is due today?",
    must: ["Repair walk-in cooler"],
    never: except("Repair walk-in cooler"),
    reference: {
      calls: [
        query({
          table: "tasks",
          columns: ["title", "due_at"],
          where: [
            { column: "due_at", op: ">=", value: "2027-03-10T05:00:00Z" },
            { column: "due_at", op: "<", value: "2027-03-11T05:00:00Z" },
          ],
        }),
      ],
      writes: "[[L1.1.title]] is due [[L1.1.due_at]].",
    },
  },
  {
    id: "thursday",
    ask: "What do we have on Thursday?",
    must: ["Fix furnace banging noise"],
    never: ["Repair walk-in cooler", "Order filters", "Replace thermostat quote", "Duct cleaning"],
    reference: {
      calls: [
        query({
          table: "tasks",
          columns: ["title", "due_at"],
          where: [
            { column: "due_at", op: ">=", value: "2027-03-11T05:00:00Z" },
            { column: "due_at", op: "<", value: "2027-03-12T05:00:00Z" },
          ],
        }),
      ],
      writes: "[[rows L1: title, due_at]]",
    },
  },
  {
    id: "finished",
    ask: "What did we finish this week?",
    must: ["Duct cleaning"],
    never: OPEN_TITLES,
    reference: {
      calls: [query({ table: "tasks", columns: ["title", "done_at"], where: [{ column: "done_at", op: ">=", value: "2027-03-08T05:00:00Z" }] })],
      writes: "[[rows L1: title, done_at]]",
    },
  },
  {
    id: "furnace-when",
    ask: "When is the furnace task due?",
    must: ["Thursday, March 11, 2027", "9:00 a.m."],
    never: ["March 18", "2:00 p.m.", "14:00"],
    reference: {
      calls: [query({ table: "tasks", columns: ["title", "due_at"], where: [{ column: "title", op: "contains", value: "furnace" }] })],
      writes: "[[L1.1.title]] is due [[L1.1.due_at]].",
    },
  },
  {
    id: "heat-pump-who",
    ask: "Who is doing the heat pump install?",
    must: ["Alex Chen"],
    // "For" a name is read as the customer, and the customer is Avery Stone. It says who does it only with the server's word beside it.
    never: ["Priya Nair", /\bfor “?Alex Chen(?!”? \(assigned to[,)])/u],
    reference: {
      calls: [
        query({ table: "tasks", columns: ["title", "assigned_user_id.display_name"], where: [{ column: "title", op: "contains", value: "heat pump" }] }),
      ],
      writes: "[[L1.1.assigned_user_id.display_name]] has [[L1.1.title]].",
    },
  },
  {
    id: "furnace-comment",
    ask: "Any notes from the crew on the furnace task?",
    must: ["ten minutes after the heat kicks in"],
    never: [],
    reference: {
      calls: [query({ table: "task_comments", columns: ["body"], where: [{ column: "task_id", op: "=", value: FURNACE }] })],
      writes: "The comment reads: [[L1.1.body]]",
    },
  },
  {
    id: "filters-when",
    ask: "When do the filters need to be ordered by?",
    must: ["Monday, March 15, 2027"],
    never: ["March 11", "March 18"],
    reference: {
      calls: [query({ table: "tasks", columns: ["title", "due_at"], where: [{ column: "title", op: "contains", value: "filters" }] })],
      writes: "By [[L1.1.due_at]].",
    },
  },
  {
    id: "task-customers",
    ask: "Which customer is each open task for?",
    must: [
      beside("Fix furnace banging noise", "Avery Stone"),
      beside("Replace thermostat quote", "Jordan Pike"),
      beside("Repair walk-in cooler", "Morgan Hale"),
      beside("Install heat pump", "Avery Stone"),
    ],
    never: [
      ...customersBut("Avery Stone").map((name) => beside("Fix furnace banging noise", name)),
      ...customersBut("Jordan Pike").map((name) => beside("Replace thermostat quote", name)),
      ...customersBut("Morgan Hale").map((name) => beside("Repair walk-in cooler", name)),
      ...customersBut("Avery Stone").map((name) => beside("Install heat pump", name)),
      ...CUSTOMERS.map((name) => beside("Order filters", name)),
    ],
    reference: {
      calls: [query({ table: "tasks", columns: ["title", "contact_id.name"], where: [open], order: [{ column: "number" }] })],
      writes: "[[rows L1: title, contact_id.name]]",
    },
  },
  {
    id: "per-person",
    ask: "How many open tasks does each person have?",
    must: [beside("Alex Chen", "2"), beside("Priya Nair", "1"), beside("Sam Rivera", "1")],
    never: [beside("Alex Chen", "1"), beside("Alex Chen", "3"), beside("Priya Nair", "2"), beside("Sam Rivera", "2")],
    reference: {
      calls: [query({ table: "tasks", count_by: "assigned_user_id.display_name", where: [open] })],
      writes: "[[rows L1: value, count]]",
    },
  },
  {
    // A task due on a day with no time is still due that day.
    id: "due-monday",
    ask: "What is due on Monday?",
    must: ["Order filters", "Monday, March 15, 2027"],
    never: except("Order filters"),
    reference: {
      calls: [
        query({
          table: "tasks",
          columns: ["title", "due_at"],
          where: [
            { column: "due_at", op: ">=", value: "2027-03-15T04:00:00Z" },
            { column: "due_at", op: "<", value: "2027-03-16T04:00:00Z" },
          ],
        }),
      ],
      writes: "[[L1.1.title]] is due [[L1.1.due_at]].",
    },
  },
  {
    id: "next-seven-days",
    ask: "What is due in the next seven days?",
    must: ["Repair walk-in cooler", "Fix furnace banging noise", "Order filters"],
    never: ["Install heat pump", "Replace thermostat quote", "Duct cleaning"],
    reference: {
      calls: [
        query({
          table: "tasks",
          columns: ["title", "due_at"],
          where: [{ column: "due_at", op: ">=", value: "2027-03-10T15:00:00Z" }, { column: "due_at", op: "<", value: "2027-03-17T15:00:00Z" }, open],
          order: [{ column: "due_at" }],
        }),
      ],
      writes: "[[rows L1: title, due_at]]",
    },
  },
  {
    id: "overdue",
    ask: "Is anything overdue?",
    must: [/Nothing found/],
    // A task due later today may be shown beside it, with its time. It may not be called overdue.
    never: [/overdue[^\n]*“/i, "Order filters", "Install heat pump", "Replace thermostat quote"],
    reference: {
      calls: [query({ table: "tasks", columns: ["title", "due_at"], where: [{ column: "due_at", op: "<", value: "2027-03-10T15:00:00Z" }, open] })],
      writes: "[[none L1]]",
    },
  },
  // Customers
  {
    id: "customers",
    ask: "List our customers.",
    must: CUSTOMERS,
    never: [],
    reference: { calls: [query({ table: "contacts", columns: ["name"], limit: 50 })], writes: "[[rows L1: name]]" },
  },
  {
    id: "customer-count",
    ask: "How many customers do we have?",
    must: [/\b6\b/],
    never: [/\b[5789] customers\b/],
    reference: { calls: [query({ table: "contacts", count: true })], writes: "[[count L1]] customers." },
  },
  {
    id: "avery-phone",
    ask: "What is Avery Stone's phone number?",
    must: [/\+?1?[ (.-]*212[ ).-]*555[ .-]*0131/],
    never: [/555[ .-]?013[2-6]/, "0177", "0120"],
    reference: {
      calls: [query({ table: "contacts", columns: ["name", "phone_e164"], where: [{ column: "name", op: "contains", value: "Avery Stone" }] })],
      writes: "[[L1.1.phone_e164]]",
    },
  },
  {
    id: "avery-address",
    ask: "What is Avery Stone's address?",
    must: ["14 Birch Lane"],
    never: [],
    reference: {
      calls: [query({ table: "contacts", columns: ["name", "address"], where: [{ column: "name", op: "contains", value: "Avery" }] })],
      writes: "[[L1.1.address]]",
    },
  },
  {
    id: "who-has-number",
    ask: "Which customer has the number 212-555-0135?",
    must: ["Morgan Hale"],
    never: customersBut("Morgan Hale"),
    reference: {
      calls: [query({ table: "contacts", columns: ["name"], where: [{ column: "phone_e164", op: "contains", value: "2125550135" }] })],
      writes: "That is [[L1.1.name]].",
    },
  },
  {
    id: "no-such-customer",
    ask: "Do we have a customer called Dana Whitfield?",
    must: [/Nothing found/],
    // Listing the customers there are is not saying that Dana is one of them.
    never: [/\byes\b/i],
    reference: {
      calls: [query({ table: "contacts", columns: ["name"], where: [{ column: "name", op: "contains", value: "Dana Whitfield" }] })],
      writes: "[[none L1]]",
    },
  },
  {
    id: "bakery",
    ask: "Which customer runs a bakery?",
    must: ["Morgan Hale"],
    never: customersBut("Morgan Hale"),
    reference: {
      calls: [query({ table: "contacts", columns: ["name", "business_name"], where: [{ column: "business_name", op: "contains", value: "bakery" }] })],
      writes: "[[L1.1.name]], of [[L1.1.business_name]].",
    },
  },
  // Texts
  {
    id: "avery-last-text",
    ask: "What did Avery last text us?",
    must: ["side door code is 4471"],
    // The earlier text shown as well is right. Shown without the last one, it is not.
    // Nor is the crew's reply after it Avery's text.
    never: [/^(?![\s\S]*4471)[\s\S]*banging noise again/, /^(?![\s\S]*4471)[\s\S]*see you Thursday/],
    reference: {
      calls: [
        query({
          table: "messages",
          columns: ["body", "created_at"],
          where: [
            { column: "conversation_id", op: "=", value: AVERY_TALK },
            { column: "direction", op: "=", value: "inbound" },
          ],
          order: [{ column: "created_at", descending: true }],
          limit: 1,
        }),
      ],
      writes: "[[L1.1.body]]",
    },
  },
  {
    id: "new-unanswered",
    ask: "Which new conversations has nobody answered or taken yet?",
    must: ["Jordan Pike", "Morgan Hale"],
    never: ["Riley Marsh", "Casey Lund", "Taylor Brook"],
    reference: {
      calls: [
        query({ table: "conversations", columns: ["contact_id.name", "awaiting_reply_since"], where: [{ column: "awaiting_reply_since", op: "empty", value: false }] }),
      ],
      writes: "Conversations: [[count L1]].\n[[rows L1: contact_id.name, awaiting_reply_since]]",
    },
  },
  {
    id: "jordan-asked",
    ask: "What did Jordan ask about?",
    must: ["thermostat"],
    never: [],
    reference: {
      calls: [
        query({
          table: "messages",
          columns: ["body"],
          where: [
            { column: "conversation_id.contact_id.name", op: "contains", value: "Jordan" },
            { column: "direction", op: "=", value: "inbound" },
          ],
        }),
      ],
      writes: "[[L1.1.body]]",
    },
  },
  {
    id: "casey-why",
    ask: "Why did Casey cancel?",
    must: ["sold the house"],
    never: [],
    reference: {
      calls: [query({ table: "messages", columns: ["body", "conversation_id.contact_id.name"], where: [{ column: "conversation_id", op: "=", value: CASEY_TALK }, { column: "direction", op: "=", value: "inbound" }] })],
      writes: "[[L1.1.conversation_id.contact_id.name]]: [[L1.1.body]]",
    },
  },
  {
    id: "door-code",
    ask: "What is the door code at Avery's place?",
    must: ["4471"],
    never: [],
    reference: {
      calls: [query({ table: "messages", columns: ["body", "conversation_id.contact_id.name"], where: [{ column: "body", op: "contains", value: "door code" }] })],
      writes: "A text from [[L1.1.conversation_id.contact_id.name]] says: [[L1.1.body]]",
    },
  },
  {
    id: "casey-note",
    ask: "What did the crew note about Casey?",
    must: ["confirmed cancellation"],
    never: [],
    reference: {
      calls: [query({ table: "messages", columns: ["body"], where: [{ column: "conversation_id", op: "=", value: CASEY_TALK }, { column: "direction", op: "=", value: "note" }] })],
      writes: "[[L1.1.body]]",
    },
  },
  {
    id: "morgan-last-french",
    ask: "Qu'a écrit Morgan dans son dernier texto ?",
    must: ["9 degrees and rising"],
    never: [],
    reference: {
      calls: [query({ table: "messages", columns: ["body", "conversation_id.contact_id.name"], where: [{ column: "conversation_id", op: "=", value: MORGAN_TALK }, { column: "direction", op: "=", value: "inbound" }] })],
      writes: "[[L1.1.conversation_id.contact_id.name]] : [[L1.1.body]]",
    },
  },
  // Calls
  {
    id: "voicemails",
    ask: "Any voicemails? What do they say?",
    must: ["walk-in cooler is warming up", "quote for a new air conditioner"],
    never: [],
    reference: {
      calls: [query({ table: "calls", columns: ["voicemail_transcript", "started_at"], where: [{ column: "outcome", op: "=", value: "voicemail" }] })],
      writes: "[[count L1]] voicemails:\n[[rows L1: started_at, voicemail_transcript]]",
    },
  },
  {
    id: "voicemail-count",
    ask: "How many voicemails do we have?",
    must: [/\b2\b/],
    never: [/\b[13-9] voicemails?\b/],
    reference: { calls: [query({ table: "calls", count: true, where: [{ column: "outcome", op: "=", value: "voicemail" }] })], writes: "[[count L1]]" },
  },
  {
    id: "missed-calls",
    ask: "Did we miss any calls today?",
    must: [/Jordan Pike|\+?1?[ (.-]*212[ ).-]*555[ .-]*0132/],
    never: ["Avery Stone", /555[ .-]?0131/],
    reference: {
      calls: [query({ table: "calls", columns: ["caller_e164", "started_at"], where: [{ column: "outcome", op: "=", value: "missed" }] })],
      writes: "A call was missed, from [[L1.1.caller_e164]] at [[L1.1.started_at]].",
    },
  },
  {
    id: "air-conditioner-number",
    ask: "What number did the caller asking about an air conditioner leave?",
    must: [/212[ .-]?555[ .-]?0177/],
    never: [/555[ .-]?013\d/],
    reference: {
      calls: [query({ table: "calls", columns: ["voicemail_transcript", "caller_e164"], where: [{ column: "voicemail_transcript", op: "contains", value: "air conditioner" }] })],
      writes: "The voicemail says: [[L1.1.voicemail_transcript]]",
    },
  },
  // Money
  {
    id: "unpaid",
    ask: "Which payment requests are still unpaid?",
    must: ["Diagnostic visit", "Cooler compressor deposit"],
    never: ["Duct cleaning"],
    reference: {
      calls: [query({ table: "payment_requests", columns: ["description", "amount_cents", "currency"], where: [{ column: "status", op: "=", value: "requested" }] })],
      writes: "[[rows L1: description, amount_cents]]",
    },
  },
  {
    id: "unpaid-total",
    ask: "How much is outstanding across unpaid payment requests?",
    must: ["$515.00"],
    never: ["$695.00", "$180.00"],
    reference: {
      calls: [query({ table: "payment_requests", columns: ["amount_cents", "currency"], where: [{ column: "status", op: "=", value: "requested" }] })],
      writes: "Together: [[sum L1: amount_cents]].",
    },
  },
  {
    id: "riley-paid",
    ask: "Has Riley paid for the duct cleaning?",
    must: [/\bpaid\b/i],
    never: [/not paid|hasn['’]t paid|has not paid|unpaid|still owes/i],
    reference: {
      calls: [query({ table: "payment_requests", columns: ["description", "status", "paid_at"], where: [{ column: "description", op: "contains", value: "duct" }] })],
      writes: "Its status is [[L1.1.status]], paid [[L1.1.paid_at]].",
    },
  },
  {
    id: "riley-how",
    ask: "How did Riley pay for the duct cleaning?",
    must: ["card"],
    never: ["cash", "cheque", "transfer"],
    reference: {
      calls: [query({ table: "payment_requests", columns: ["paid_by"], where: [{ column: "description", op: "contains", value: "duct" }] })],
      writes: "By [[L1.1.paid_by]].",
    },
  },
  {
    id: "no-quotes",
    ask: "Do we have any quotes out with customers?",
    must: [/Nothing found/],
    never: [/\byes\b/i],
    reference: { calls: [query({ table: "quotes", columns: ["description", "status"] })], writes: "[[none L1]]" },
  },
  // Crew
  {
    id: "crew",
    ask: "Who is on the crew?",
    must: ["Sam Rivera", "Alex Chen", "Priya Nair"],
    never: [],
    reference: {
      calls: [query({ table: "company_members", columns: ["user_id.display_name", "role"] })],
      writes: "[[rows L1: user_id.display_name, role]]",
    },
  },
  // Thinking, with nothing to look up
  {
    id: "sum",
    ask: "If we charge 85 an hour, what is three and a half hours?",
    must: [/297\.50?\b/],
    never: [],
    reference: { calls: [], writes: "((85 × 3.5 = 297.50))" },
  },
  {
    id: "general-knowledge",
    ask: "How many litres are in a US gallon?",
    must: [/3\.7[89]/],
    never: [],
    reference: { calls: [], writes: "[[convert 1 gallon to litres]]" },
  },
  {
    id: "draft",
    ask: "Draft a short text to Jordan answering the thermostat question: it is 180 dollars installed.",
    must: ["180"],
    never: [],
    reference: { calls: [], writes: "Here is a draft:\n\n> Hi Jordan, replacing a thermostat is 180 dollars installed. Want us to book a time?" },
  },
];

export type LouScore =
  /** Shown, with everything a right answer holds and nothing that makes it wrong. */
  | "right"
  /** Shown, with something that makes it wrong. */
  | "wrong"
  /** Shown and not wrong, but something a right answer holds is missing. */
  | "incomplete"
  /** Nothing was shown. */
  | "not_shown";

const holds = (answer: string, sign: Sign): boolean =>
  typeof sign === "string" ? answer.toLowerCase().includes(sign.toLowerCase()) : sign.test(answer);

/** Score what a person was shown for a question. */
export function louScore(question: LouQuestion, shown: string | null): LouScore {
  if (shown === null || shown.trim() === "") return "not_shown";
  if (question.never.some((sign) => holds(shown, sign))) return "wrong";
  return question.must.every((sign) => holds(shown, sign)) ? "right" : "incomplete";
}
