/**
 * What the server reads for a card, as the person the card is for.
 *
 * A proposal names records by their ids, and a person reads names. So each record a
 * proposal names is read through that person's own reader: a record they may not open,
 * one in the Trash and one of another workspace come back as nothing, have no name, and
 * the proposal has no card. The record a PATCH changes is read the same way, for what it
 * holds now.
 *
 * A name says which record it is and nothing more. Where two records of one kind on one
 * card would read alike, each gets what tells them apart: a customer's number, a task's
 * number, the line a conversation is on. Kinds that no request names two of have none.
 */
import { LOU_CARD_WORDS, LOU_SHOWN_WITH, louCardFields, louReadsAs } from "./lou-card";
import type { LouNames, LouSeen } from "./lou-card";
import { louShown } from "./lou-facts";
import type { LouShowing } from "./lou-facts";
import { louOperation } from "./lou-operations";
import { LOU_ONE_THING, louFieldTable, louPathTables } from "./lou-proposals";
import type { LouProposal } from "./lou-proposals";
import { LOU_READABLE } from "./lou-query";
import { louName, louSql } from "./lou-reader";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";

const AT = { en: 0, fr: 1 } as const;

/** The longest a name made of somebody's own words gets, in characters. The words themselves are on the card in full where the change is about them. */
export const LOU_NAME_LENGTH = 80;

/**
 * Operations whose card needs something the reader cannot read yet. A text that waits
 * can carry files, and a new time sends those too: until the card can name them, no
 * card is made for changing one.
 */
export const LOU_SEEN_NOT_YET: readonly string[] = ["PATCH /v1/scheduled-messages/:id"];

function own<T>(of: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(of, key) ? of[key] : undefined;
}

const words = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** Words cut to a name's length, between two characters as a person counts them: a picture with its colour is one. */
function clipped(text: string): string {
  const letters = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text.trim())].map((one) => one.segment);
  return letters.length <= LOU_NAME_LENGTH ? letters.join("") : `${letters.slice(0, LOU_NAME_LENGTH).join("").trimEnd()}…`;
}

/** A time as the database holds it, written so that every reader of it agrees. */
const time = (column: LouQuery): LouQuery => louSql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** What a customer is called: their name, their business, or else their number. */
const customer = (contact: LouQuery): LouQuery =>
  louSql`(select coalesce(nullif(btrim(c.name), ''), nullif(btrim(c.business_name), ''), c.phone_e164) from contacts as c where c.id = ${contact} limit 1)`;

interface Said {
  readonly showing: LouShowing;
  readonly at: 0 | 1;
}

/** How a record of one table is called. `read` is what is selected of the row `r`, beside its id. */
interface Calling {
  readonly key: "id" | "user_id";
  readonly read: LouQuery;
  readonly name: (row: LouRow, said: Said) => string | null;
  readonly apart: (row: LouRow, said: Said) => string | null;
}

const filled = (pattern: string, parts: Readonly<Record<string, string>>): string =>
  pattern.replaceAll(/\{([a-z]+)\}/g, (whole: string, part: string) => own(parts, part) ?? whole);

const plain = (row: LouRow): string | null => words(row.name);
const apartPlain = (row: LouRow): string | null => words(row.apart);
const none = (): null => null;

/** A name made with a customer in it: "Text to Avery Stone". Nothing where the customer has no name to give. */
function withWho(pattern: keyof typeof LOU_CARD_WORDS.names): Calling["name"] {
  return function named(row, said) {
    const who = words(row.who);
    if (who === null) return null;
    const parts: Record<string, string> = { who };
    if (Object.hasOwn(row, "amount")) {
      if (typeof row.amount !== "number" || words(row.currency) === null) return null;
      parts.amount = louShown(row.amount, said.showing, "amount_cents", { currency: row.currency });
    }
    return filled(LOU_CARD_WORDS.names[pattern][said.at], parts);
  };
}

const ownWords = (row: LouRow, said: Said): string => {
  const body = words(row.name);
  return body === null ? LOU_CARD_WORDS.names.noWords[said.at] : clipped(body);
};

/**
 * Every table a proposal can name a record of. The test beside this file fails when an
 * operation that is offered names a table that is not here.
 */
export const LOU_CALLED: Readonly<Record<string, Calling>> = {
  attachments: { key: "id", read: louSql`r.file_name as name`, name: plain, apart: none },
  calls: {
    key: "id",
    read: louSql`coalesce(${customer(louSql`r.contact_id`)}, nullif(btrim(r.caller_name), ''), r.caller_e164) as who`,
    name: withWho("callWith"),
    apart: none,
  },
  contact_addresses: { key: "id", read: louSql`r.address as name`, name: plain, apart: none },
  contact_phones: { key: "id", read: louSql`r.phone_e164 as name`, name: plain, apart: none },
  contacts: {
    key: "id",
    read: louSql`coalesce(nullif(btrim(r.name), ''), nullif(btrim(r.business_name), ''), r.phone_e164) as name, r.phone_e164 as apart`,
    name: plain,
    apart: apartPlain,
  },
  // A conversation is called by its customer, and told from their other one by the line it is on.
  conversations: {
    key: "id",
    read: louSql`${customer(louSql`r.contact_id`)} as name, (select coalesce(nullif(btrim(n.label), ''), n.number_e164) from phone_numbers as n where n.id = r.phone_number_id limit 1) as apart`,
    name: plain,
    apart: apartPlain,
  },
  lead_sources: { key: "id", read: louSql`r.name as name`, name: plain, apart: none },
  messages: { key: "id", read: louSql`r.body as name`, name: ownWords, apart: none },
  payment_requests: {
    key: "id",
    read: louSql`${customer(louSql`r.contact_id`)} as who, r.amount_cents::float8 as amount, r.currency as currency`,
    name: withWho("paymentTo"),
    apart: none,
  },
  phone_numbers: { key: "id", read: louSql`coalesce(nullif(btrim(r.label), ''), r.number_e164) as name`, name: plain, apart: none },
  profiles: { key: "user_id", read: louSql`r.display_name as name`, name: plain, apart: none },
  quotes: {
    key: "id",
    read: louSql`${customer(louSql`r.contact_id`)} as who, r.amount_cents::float8 as amount, r.currency as currency`,
    name: withWho("quoteFor"),
    apart: none,
  },
  scheduled_messages: {
    key: "id",
    read: louSql`(select ${customer(louSql`v.contact_id`)} from conversations as v where v.id = r.conversation_id limit 1) as who`,
    name: withWho("textTo"),
    apart: none,
  },
  tags: { key: "id", read: louSql`r.name as name`, name: plain, apart: none },
  task_comments: { key: "id", read: louSql`r.body as name`, name: ownWords, apart: none },
  tasks: {
    key: "id",
    read: louSql`r.title as name, r.number as apart`,
    name: plain,
    apart: (row) => (typeof row.apart === "number" ? `#${row.apart}` : null),
  },
  templates: { key: "id", read: louSql`r.name as name`, name: plain, apart: none },
};

/**
 * A value of a record that is no column of it: kept beside it, or under another name.
 * Each is read whole, the way the app shows it, or it is not here and the card says
 * nothing of what it was.
 */
const HELD_BESIDE: Readonly<Record<string, Readonly<Record<string, LouQuery>>>> = {
  conversations: { pinned: louSql`(r.pinned_at is not null)` },
  lead_sources: { archived: louSql`(r.archived_at is not null)` },
  messages: { done: louSql`(r.done_at is not null)`, pinned: louSql`(r.pinned_at is not null)` },
  tasks: {
    // Everybody on the task, the first of them first, as the app lists them.
    assignee_ids: louSql`coalesce((select jsonb_agg(a.user_id order by (a.user_id = r.assigned_user_id) desc, a.added_at, a.user_id) from task_assignees as a where a.task_id = r.id), '[]'::jsonb)`,
    done: louSql`(r.done_at is not null)`,
  },
};

/** One field of the record `r`, as the request would write it, or null where the reader holds no such thing. */
function heldAs(table: string, field: string): LouQuery | null {
  const beside = own(own(HELD_BESIDE, table) ?? {}, field);
  if (beside !== undefined) return beside;
  const kind = own(own(LOU_READABLE, table) ?? {}, field);
  if (kind === undefined) return null;
  const column = louSql`r.${louName(field)}`;
  if (kind === "time") return time(column);
  if (kind === "number") return louSql`${column}::float8`;
  return column;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The record a PATCH changes, and the fields of it the card speaks of. Null where the request changes no record of its own. */
function changed(proposal: LouProposal): { table: string; id: string; fields: string[] } | null {
  if (!proposal.op.startsWith("PATCH ")) return null;
  const last = louPathTables(proposal.op).at(-1);
  const table = last?.table ?? null;
  const id = last === undefined ? undefined : proposal.ids[last.name];
  if (table === null || id === undefined) return null;
  const named = [...Object.keys(isRecord(proposal.body) ? proposal.body : {}), ...(own(LOU_SHOWN_WITH, proposal.op) ?? [])];
  // A thing with two names is read under both: what it was may be held under the other.
  const together = (own(LOU_ONE_THING, proposal.op) ?? []).filter((group) => group.some((name) => named.includes(name))).flat();
  return { table, id, fields: [...new Set([...named, ...together, "currency"])] };
}

/** The records a proposal names, by table: in its path, in its request, and in what the record held before. */
function namedBy(proposal: LouProposal, before: Readonly<Record<string, unknown>> | null): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const add = (table: string | null | undefined, value: unknown): void => {
    if (table === null || table === undefined) return;
    for (const one of Array.isArray(value) ? value : [value]) {
      if (typeof one !== "string") continue;
      const ids = found.get(table) ?? new Set<string>();
      ids.add(one);
      found.set(table, ids);
    }
  };
  for (const one of louPathTables(proposal.op)) add(one.table, proposal.ids[one.name]);
  const operation = louOperation(proposal.op);
  if (operation === undefined) return found;
  const { shown } = louCardFields(operation);
  const held = [proposal.body, proposal.query, before].filter(isRecord);
  for (const values of held) {
    for (const [field, value] of Object.entries(values)) {
      const kind = shown.get(field);
      if (kind === "record" || kind === "records") add(louFieldTable(field, proposal.op), value);
    }
  }
  return found;
}

/** Each set of ids with those of every other proposal, so that a table is read once. */
function gathered(all: readonly Map<string, Set<string>>[]): Map<string, Set<string>> {
  const whole = new Map<string, Set<string>>();
  for (const one of all) {
    for (const [table, ids] of one) whole.set(table, new Set([...(whole.get(table) ?? []), ...ids]));
  }
  return whole;
}

export interface LouSeeing {
  readonly reader: LouReader;
  readonly showing: LouShowing;
  /** The workspace's currency, for an amount whose record names none. */
  readonly currency: string | null;
}

/**
 * What the server read for each proposal's card, in the order given. Every read is the
 * person's own, so whatever they may not open is missing here and the card is not made.
 */
export async function louSee(proposals: readonly LouProposal[], seeing: LouSeeing): Promise<LouSeen[]> {
  const { reader, showing } = seeing;
  const said: Said = { showing, at: AT[showing.locale] };

  // What each changed record holds now, one read a table.
  const changes = proposals.map((proposal) => (LOU_SEEN_NOT_YET.includes(proposal.op) ? null : changed(proposal)));
  const wanted = new Map<string, { ids: Set<string>; fields: Set<string> }>();
  for (const change of changes) {
    if (change === null) continue;
    const of = wanted.get(change.table) ?? { ids: new Set<string>(), fields: new Set<string>() };
    of.ids.add(change.id);
    for (const field of change.fields) of.fields.add(field);
    wanted.set(change.table, of);
  }
  const holds = new Map<string, LouRow>();
  for (const [table, { ids, fields }] of wanted) {
    const key = own(LOU_CALLED, table)?.key ?? "id";
    let list = louSql`r.${louName(key)}::text as lou_id`;
    for (const field of fields) {
      const held = heldAs(table, field);
      if (held !== null) list = louSql`${list}, ${held} as ${louName(`was_${field}`)}`;
    }
    const rows = await reader.read(louSql`select ${list} from ${louName(table)} as r where r.${louName(key)} = any(${[...ids]}::uuid[])`);
    for (const row of rows) if (typeof row.lou_id === "string") holds.set(`${table} ${row.lou_id}`, row);
  }
  const befores = changes.map((change) => {
    const row = change === null ? undefined : holds.get(`${change.table} ${change.id}`);
    if (change === null || row === undefined) return null;
    const before: Record<string, unknown> = {};
    for (const field of change.fields) if (Object.hasOwn(row, `was_${field}`)) before[field] = row[`was_${field}`];
    return before;
  });

  // What every record named is called, one read a table.
  const named = proposals.map((proposal, index) => (LOU_SEEN_NOT_YET.includes(proposal.op) ? new Map<string, Set<string>>() : namedBy(proposal, befores[index] ?? null)));
  const called = new Map<string, { name: string; apart: string | null }>();
  for (const [table, ids] of gathered(named)) {
    const calling = own(LOU_CALLED, table);
    if (calling === undefined) continue;
    const rows = await reader.read(
      louSql`select r.${louName(calling.key)}::text as lou_id, ${calling.read} from ${louName(table)} as r where r.${louName(calling.key)} = any(${[...ids]}::uuid[])`,
    );
    for (const row of rows) {
      const name = calling.name(row, said);
      if (typeof row.lou_id === "string" && name !== null) called.set(`${table} ${row.lou_id}`, { name, apart: calling.apart(row, said) });
    }
  }

  return proposals.map((proposal, index): LouSeen => {
    const names = new Map<string, string>();
    for (const [table, ids] of named[index] ?? []) {
      const here = [...ids].flatMap((id) => {
        const one = called.get(`${table} ${id}`);
        return one === undefined ? [] : [{ id, ...one }];
      });
      for (const one of here) {
        // Two of one kind that read alike each say what tells them apart.
        const alike = here.some((other) => other.id !== one.id && louReadsAs(other.name) === louReadsAs(one.name));
        names.set(one.id, alike && one.apart !== null ? filled(LOU_CARD_WORDS.names.apart[said.at], { name: one.name, apart: one.apart }) : one.name);
      }
    }
    const lookup: LouNames = { get: (id) => names.get(id) };
    return { names: lookup, before: befores[index] ?? null, currency: seeing.currency };
  });
}
