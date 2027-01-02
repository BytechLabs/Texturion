/**
 * What Lou proposes, made into requests a person can press (D267, D324).
 *
 * A model never holds a record's id, so it cannot type one. It names a record by the row
 * of a lookup it made, `L1.2`, and this file fills the id in from what the server kept
 * beside that lookup. So a proposal can only be about records the person's own reader
 * handed over in this answer, and which record goes where is checked against the table
 * the route and the field are for.
 *
 * - A path id is a row: `{ id: "L1.2" }`.
 * - A body field that takes a record is a row, or a list of rows. A field that takes a
 *   person is a row of the crew, or `me`.
 * - Where a record goes, `L1.2.contact_id` names the record that row points at: the
 *   customer of a task. The server reads which one, as the person.
 * - Any other body value may be a row's own value, `L1.2.title`, copied by the server
 *   and never retyped.
 * - `L1.*` in place of a row makes one request for each row of L1.
 * - Where the row holds nothing, or points at no record, the field is left out, and the
 *   request says which fields were. A list that would come out empty that way is refused:
 *   an empty list clears what is saved, and only a model's own `[]` asks for that.
 * - A task's customer is its own or else its conversation's, as the app shows it.
 *
 * What comes out has been read by the route's own schema (`louCheckRequest`), has its
 * press told from the request, and holds nothing of the model's but the values it wrote
 * for fields that take words, numbers and times.
 */
import { PAID_BY_HAND } from "@loonext/shared";
import type { MemberRole } from "@loonext/shared";

import type { LouLedger, LouLookup } from "./lou-facts";
import follows from "./lou-follows.json";
import { LOU_OPERATIONS, LOU_SERVER_SETS, louCheckRequest, louOperationsFor, louServerSet, louTyped } from "./lou-operations";
import type { LouHeld, LouOperation, LouPress, LouReach } from "./lou-operations";
import { louOwnIdColumn } from "./lou-query";
import { LOU_SEARCH_KIND_TABLES } from "./lou-search";
import type { LouSearchKind } from "./lou-search";

const LOU_FOLLOWS: Readonly<Record<string, Readonly<Record<string, string>>>> = follows;

/** As many changes as one answer may propose: the rows one lookup hands over. */
export const LOU_PROPOSALS_AT_ONCE = 50;

/** A person, where a field takes one: who a task is assigned to, who is mentioned. */
const PERSON = "a person";

/**
 * The table a route's path id is of, by the path with its ids named. A route that is not
 * here takes an id Lou cannot name yet, so nothing can be proposed for it.
 */
export const LOU_PATH_TABLES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  attachments: { id: "attachments" },
  calls: { id: "calls" },
  contacts: { id: "contacts", tag_id: "tags", phoneId: "contact_phones", addressId: "contact_addresses" },
  conversations: { id: "conversations", tag_id: "tags" },
  "lead-sources": { id: "lead_sources" },
  members: { id: "company_members" },
  messages: { id: "messages" },
  "on-call": { id: "on_call_shifts" },
  "payment-requests": { id: "payment_requests" },
  planner: { id: "member_time_off" },
  quotes: { id: "quotes" },
  "scheduled-messages": { id: "scheduled_messages" },
  tags: { id: "tags" },
  tasks: { id: "tasks", commentId: "task_comments", otherId: "tasks", tag_id: "tags" },
  templates: { id: "templates" },
};

/**
 * A part of a record that is no row of its own: one entry of a list the record holds, as an
 * item of a task's checklist is. Lou has no row to name it by, so it writes the entry's
 * words as the list holds them, and the server finds the entry in the list as the person
 * reads it. `under` is the path id of the record that holds the list, `by` what names an
 * entry there and `words` what it reads as.
 */
export interface LouHeldPart {
  readonly under: string;
  readonly table: string;
  readonly column: string;
  readonly by: string;
  readonly words: string;
}

export const LOU_HELD_PARTS: Readonly<Record<string, Readonly<Record<string, LouHeldPart>>>> = {
  tasks: { lineId: { under: "id", table: "tasks", column: "checklist", by: "id", words: "text" } },
};

/** One entry of a list a record holds: what names it, its words, and all of it as it was read. */
export interface LouHeldEntry {
  readonly id: string;
  readonly words: string;
  readonly entry: Readonly<Record<string, unknown>>;
}

/** The entries of a list a record holds. Null where what was read is no list of such entries. */
export function louHeldEntries(held: unknown, part: LouHeldPart): readonly LouHeldEntry[] | null {
  if (!Array.isArray(held)) return null;
  const entries: LouHeldEntry[] = [];
  for (const one of held as unknown[]) {
    if (typeof one !== "object" || one === null || Array.isArray(one)) return null;
    const entry = one as Record<string, unknown>;
    const id = entry[part.by];
    const words = entry[part.words];
    if (typeof id !== "string" || typeof words !== "string") return null;
    entries.push({ id, words, entry });
  }
  return entries;
}

/**
 * A character nobody can see, or one that turns the words around it: whatever a screen is
 * told to leave out, a character that only directs the ones beside it, a control character,
 * a line or paragraph separator, a blank braille cell. A card writes each as its code, and
 * words are compared without them: one list, so the two cannot come apart.
 */
export const LOU_UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Zl}\p{Zp}\u2800]/gu;

/** What stands between two words: a space of any width, a tab, a line break. */
const BETWEEN_WORDS = /(?:\r\n|[\t\n\p{Zs}])+/gu;

/**
 * Words as a person sees them, in the case they are in: one space between two words, nothing
 * that cannot be seen, one form of each letter. What cannot be seen comes out before the
 * letters are put in one form, so a mark hidden between a letter and its accent changes
 * nothing. Two that differ only in what nobody sees are the same words to whoever reads a card.
 */
export function louSeenAs(text: string): string {
  return text.replaceAll(BETWEEN_WORDS, " ").replaceAll(LOU_UNSEEN, "").normalize("NFKC").replaceAll(/\s+/gu, " ").trim();
}

/** The table a body field's id is of, by the field's name, wherever in the body it stands. */
export const LOU_FIELD_TABLES: Readonly<Record<string, string>> = {
  contact_id: "contacts",
  into_contact_id: "contacts",
  conversation_id: "conversations",
  task_id: "tasks",
  quote_id: "quotes",
  message_id: "messages",
  source_call_id: "calls",
  phone_number_id: "phone_numbers",
  template_id: "templates",
  lead_source_id: "lead_sources",
  replaces_quote_id: "quotes",
  tag_id: "tags",
  target_tag_id: "tags",
  into_tag_id: "tags",
  label_ids: "tags",
  assigned_user_id: PERSON,
  target_user_id: PERSON,
  assignee_id: PERSON,
  assignee_ids: PERSON,
  mention_user_ids: PERSON,
  worker_id: PERSON,
  reassign_to: PERSON,
  user_id: PERSON,
};

/** `ids` names rows of the table the route is about: a set of tasks, of customers, of conversations, of texts. */
const SET_OF: Readonly<Record<string, string>> = {
  tasks: "tasks",
  contacts: "contacts",
  conversations: "conversations",
  "scheduled-messages": "scheduled_messages",
};

/**
 * Fields that take an id and that Lou cannot fill yet: a block on the planner, a checklist
 * line, what the Trash holds, a saved view. A request that needs one is not proposed. The test beside
 * this file fails when a body gains an id field that is in neither list.
 */
export const LOU_FIELDS_NOT_YET: readonly string[] = ["id", "task", "remove", "texts", "created_by", "source_line_id", "view_id"];

/** The table a body field's record is of, or undefined where the field takes no record. */
function tableFor(field: string, first: string): string | undefined {
  if (field === "ids" && Object.hasOwn(SET_OF, first)) return SET_OF[first];
  return Object.hasOwn(LOU_FIELD_TABLES, field) ? LOU_FIELD_TABLES[field] : undefined;
}

/**
 * What a row holds nothing of. A field copied from it is left out of the request: nothing
 * is sent for what the record does not have. To empty a field a model writes null itself.
 */
const NOTHING = Symbol("nothing held");

const ROW = /^L(\d+)\.(\d+|\*)$/u;
const VALUE = /^L(\d+)\.(\d+|\*)\.([a-z][a-z0-9_.]*)$/u;
const ID_NAME = /^(?:id|row)$|_ids?$/u;
const AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu;
const WHOLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
/** After a row, its own record again: a found row shows an `id`, and `L1.2.id` is how a model reads that. */
const OWN_RECORD = "id";

/**
 * Whether a column written after a row names that row's own record: `id`, or the column
 * the table keeps its own id in, which for the crew's profiles is `user_id`. The id is
 * never read from the row. It is the one the server kept for that row.
 */
function isOwnRecord(table: string, column: string): boolean {
  return column === OWN_RECORD || column === louOwnIdColumn(table);
}

/** Why a change cannot be proposed, in fixed words a model can act on. Nothing of the request is in them. */
export type LouProposalRefusal =
  | "no_such_operation"
  | "not_a_row"
  | "wrong_kind_of_row"
  | "cannot_name_that_yet"
  /** An entry of a list was named by a row, or by nothing. */
  | "not_the_words"
  | "no_such_part"
  | "parts_read_alike"
  | "typed_an_id"
  | "rows_of_two_lookups"
  | "search_is_no_list"
  | "copy_from_a_query"
  | "too_many"
  | "too_much_reading"
  | "list_came_to_nothing"
  | "not_lous"
  | "ones_own"
  /** It is done for a colleague, and the person asking may do it only for themselves. */
  | "someone_elses"
  | "not_valid";

export const LOU_PROPOSAL_REFUSALS: Readonly<Record<LouProposalRefusal, string>> = {
  no_such_operation: "There is no such operation for this person. Use a name from your list exactly as written.",
  not_a_row: "A record is named by a row you looked up, such as L1.2: a row of a query, or one thing a search found. A count names none.",
  wrong_kind_of_row: "That row is not the kind of record this takes: a task where a task goes, a customer where a customer goes, a crew member where a person goes.",
  cannot_name_that_yet: "This takes a record you cannot name here yet. Tell the person where they do it in the app.",
  not_the_words: "An item of a list is no row. Name it by its own words, written out as the list on its record holds them.",
  no_such_part: "No item of that list reads so. Read the list on its record, and write the item's words as they stand there.",
  parts_read_alike: "Two items of that list read the same, so nobody could tell which is meant. That one is the person's to do in the app.",
  typed_an_id: "Never type an id. Name a record by the row you looked up, such as L1.2.",
  rows_of_two_lookups: "L1.* stands for each row of one lookup. One change cannot run over the rows of two.",
  search_is_no_list: "A search hands back what is nearest, and some of it is about something else. Name its rows one at a time, such as L1.1, or read the list with query and use that.",
  copy_from_a_query: "A row of a search names its record and holds only the start of its words. To copy a value, read the record with query and copy from that row.",
  too_many: `That is more changes than one answer may propose. The most is ${LOU_PROPOSALS_AT_ONCE}.`,
  too_much_reading: "That takes more reading than one answer may do. Propose fewer rows at a time.",
  list_came_to_nothing:
    "Every row you named for a list holds nothing there, so the list would come out empty and clear what is saved. Leave the field out, or write [] yourself to empty it on purpose.",
  not_lous: "This holds something only the person can say or set, so it is not yours to propose. Leave that field out.",
  ones_own: "That is the person asking, and this is only ever done to somebody else. Leaving the workspace is theirs to do: the actions tool says where.",
  someone_elses: "That is a colleague's, and the person asking may do this only for themselves: an owner or an admin does it for somebody else.",
  not_valid: "The operation would not take this. Ask the actions tool what it takes.",
};

/**
 * Operations anybody does for themselves, and only these roles for a colleague, as the app
 * itself keeps it. `field` is the body field that names the person, and `of` the column of
 * the record in the path that says whose it is. Lou does not propose what the app would
 * always refuse: the app still decides at the press.
 */
export interface LouOwnOrRole {
  readonly roles: readonly MemberRole[];
  readonly field?: string;
  readonly of?: { readonly param: string; readonly table: string; readonly user: string };
}

export const LOU_OWN_OR_ROLE: Readonly<Record<string, LouOwnOrRole>> = {
  "POST /v1/planner/time-off": { roles: ["owner", "admin"], field: "assignee_id" },
  "DELETE /v1/planner/time-off/:id": { roles: ["owner", "admin"], of: { param: "id", table: "member_time_off", user: "user_id" } },
};

/**
 * Operations on somebody of the crew that are never about the person asking: taking
 * somebody off the team is done to a colleague, and leaving is the person's own to do in
 * the app. `param` is the path id that names the crew member and `user` the column that
 * says whose row it is. `notAlso` is a field that cannot name that same person: nobody
 * gets their own work as they leave. `left` is the column that holds when they left: it
 * is not done twice. `stays` is who it is never done to at all, as the app itself refuses.
 */
export interface LouNeverOneself {
  readonly param: string;
  readonly table: string;
  readonly user: string;
  readonly notAlso?: string;
  readonly left: string;
  readonly stays: { readonly column: string; readonly is: string };
}

export const LOU_NEVER_ONESELF: Readonly<Record<string, LouNeverOneself>> = {
  "DELETE /v1/members/:id": { param: "id", table: "company_members", user: "user_id", notAlso: "reassign_to", left: "deactivated_at", stays: { column: "role", is: "owner" } },
};

/**
 * Operations for somebody of the crew that the app refuses once they are off the team, by
 * the field of the body that names them. Lou does not propose one for somebody who has
 * left: the propose tool reads whether they have, as the person.
 */
export const LOU_STILL_ON_THE_TEAM: Readonly<Record<string, string>> = {
  "POST /v1/planner/time-off": "assignee_id",
  "POST /v1/on-call": "user_id",
};

/**
 * Operations about days or a time to come, by the field of the body that holds the last of
 * them. The app's own picker starts at today, and a model gets a year wrong easily: days
 * that are over where the workspace is are not proposed, and neither is a time that has passed.
 */
export const LOU_NOT_OVER: Readonly<Record<string, string>> = {
  "POST /v1/planner/time-off": "to",
  "POST /v1/on-call": "ends_at",
};



/**
 * Why a record, as it stands, rules a change out, or would make something else of it than
 * its card says.
 */
export type LouRuledOut =
  /** What the record holds could not be read, or is nothing the app writes. */
  | "unclear_state"
  /** Only an accepted quote has anything left to bill. */
  | "not_accepted"
  /** The money is owed as it is. */
  | "still_owed"
  /** A card payment is not taken back in the app. */
  | "by_card"
  /** It was called off with nobody's name on that: the app does not take such a one back. */
  | "called_off"
  /** The app may remove the record: it is for a quote, and no text of it is kept. */
  | "would_remove"
  /** Another record reads the same, so the change would leave one like it standing and no card could say which. */
  | "there_twice";

/**
 * Operations a record's own state decides. The app refuses one, does nothing, or does
 * something else than the card for it says, and none of those is proposed: the propose
 * tool reads the record as the person, and a press reads it again before it sends
 * anything. `param` is the part of the path that names the record, `reads` the columns
 * read of it, each as text or as nothing, and `rules` says why not, as the route itself
 * decides it. `twins` are the columns that say all a person reads of such a record: where
 * another record of the table holds the same in each, taking this one away changes nothing
 * a person would see, and it is not proposed.
 */
export interface LouOnlyWhile {
  readonly param: string;
  readonly table: string;
  readonly reads: readonly string[];
  readonly rules: (held: Readonly<Record<string, string | null>>) => LouRuledOut | null;
  readonly twins?: readonly string[];
}

const BY_HAND: ReadonlySet<string> = new Set(PAID_BY_HAND);

export const LOU_ONLY_WHILE: Readonly<Record<string, LouOnlyWhile>> = {
  // The route changes only a quote the customer accepted, and answers "no such quote" for any other.
  "POST /v1/quotes/:id/settled": {
    param: "id",
    table: "quotes",
    reads: ["status"],
    rules: (held) => (held.status === "accepted" ? null : "not_accepted"),
  },
  // As the route in routes/money-owed.ts decides it. Whether a link to pay was made is not Lou's to read, so a
  // payment for a quote that was never sent or reminded counts as one the route would remove.
  "POST /v1/payment-requests/:id/unpaid": {
    param: "id",
    table: "payment_requests",
    reads: ["status", "paid_at", "paid_by", "refunded_at", "disputed_at", "cancelled_by", "quote_id", "message_id", "reminded_at"],
    rules(held) {
      const touched = held.refunded_at !== null || held.disputed_at !== null;
      if (held.status === "requested" || held.status === "expired") return touched || held.paid_at !== null ? "unclear_state" : "still_owed";
      if (held.status === "cancelled") {
        if (touched || held.paid_at !== null) return "unclear_state";
        return held.cancelled_by === null ? "called_off" : null;
      }
      if (held.status !== "paid") return "unclear_state";
      if (held.paid_by === "card") return "by_card";
      if (held.paid_by === null || !BY_HAND.has(held.paid_by) || touched) return "unclear_state";
      if (held.quote_id !== null && held.message_id === null && held.reminded_at === null) return "would_remove";
      return null;
    },
  },
  // The app keeps two shifts that read the same side by side. With one of them gone the person is on call as before.
  "DELETE /v1/on-call/:id": {
    param: "id",
    table: "on_call_shifts",
    reads: [],
    rules: () => null,
    twins: ["user_id", "starts_at", "ends_at", "phone_number_id"],
  },
};

/**
 * Operations that give somebody a stretch of time, where the app would keep a second one
 * over a stretch they hold already: such a one adds nothing, and taking it away later would
 * change nothing either, so it is not proposed. `who`, `first` and `last` name the fields of
 * the body and the columns of the table alike, and a row counts only where `all` holds
 * nothing: a shift for one number does not cover the others.
 */
export interface LouOnceOnly {
  readonly table: string;
  readonly who: string;
  readonly first: string;
  readonly last: string;
  readonly all: string;
}

export const LOU_ONCE_ONLY: Readonly<Record<string, LouOnceOnly>> = {
  "POST /v1/on-call": { table: "on_call_shifts", who: "user_id", first: "starts_at", last: "ends_at", all: "phone_number_id" },
};

/** One request, ready to be written down for its person's press. */
export interface LouProposal {
  readonly op: string;
  /** The ids the path asks for, by name. */
  readonly ids: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly query: unknown;
  readonly press: LouPress;
  readonly reaches: readonly LouReach[];
  /** Fields the change named a row for, where that row held nothing: left out of this request, and said so. */
  readonly leftOut: readonly string[];
  /** The lookup this stands for had more rows than were handed over, so more records like this one are not covered. */
  readonly more: boolean;
}

export type LouResolved =
  /** `used` are the rows of lookups the change named, each by its reference, such as L1.2. */
  | { readonly ok: true; readonly proposals: readonly LouProposal[]; readonly used: readonly string[] }
  /** `problems` are the route's schema's own words, for the model and nobody else. */
  /**
   * `at` is where in the change it went wrong, by the route's own name for the id or the
   * field, and `takes` what goes there. Both are the server's words: nothing a model wrote
   * is repeated in them.
   */
  | { readonly ok: false; readonly why: LouProposalRefusal; readonly problems?: readonly string[]; readonly at?: string; readonly takes?: string };

/** One change as a model writes it. */
export interface LouChange {
  readonly op?: unknown;
  readonly ids?: unknown;
  readonly body?: unknown;
  readonly query?: unknown;
}

/**
 * The record a row points at: the id in `column` of the row of `table` with that id, read
 * by the server as the person. The table and the column are always a link the database
 * declares (lou-follows.json), and the id is one the ledger kept. The customer of a record
 * that is also in a conversation is its own or else its conversation's (`louIsCustomerOf`).
 */
export type LouFollow = (table: string, id: string, column: string) => Promise<string | null>;

/** As many links as one answer reads to find the records its rows point at. */
export const LOU_FOLLOWS_AN_ANSWER = 100;

/**
 * Changes that cover everything up to now, and the request each is kept as: one that says
 * up to when, with the time the server read when the change was proposed. Pressed later, it
 * covers what was there when the person was shown the card and nothing that came after.
 * The time is never Lou's: whatever it wrote there is not read.
 */
export const LOU_UP_TO_THE_PROPOSAL: Readonly<Record<string, { readonly op: string; readonly field: string }>> = {
  "POST /v1/notifications/mark-all-read": { op: "POST /v1/notifications/mark-read", field: "before" },
  "POST /v1/notifications/mark-read": { op: "POST /v1/notifications/mark-read", field: "before" },
};

/** The operation a proposed one is kept as: itself, but for one that is kept with the server's time. */
export function louKeptAs(op: string): string {
  return Object.hasOwn(LOU_UP_TO_THE_PROPOSAL, op) ? (LOU_UP_TO_THE_PROPOSAL[op]?.op ?? op) : op;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class RefusedError extends Error {
  readonly why: LouProposalRefusal;
  /** The id of the path or the field of the body a record was wanted for, by the route's own name. */
  readonly at: string | null;
  /** The table that place takes a row of. */
  readonly want: string | null;

  constructor(why: LouProposalRefusal, at: string | null = null, want: string | null = null) {
    super(why);
    this.name = "RefusedError";
    this.why = why;
    this.at = at;
    this.want = want;
  }
}

/** What goes where a record is wanted, in words a model can act on. */
function takes(want: string): string {
  return want === PERSON ? "It takes a crew member: a row of company_members or profiles, such as L1.2, or me." : `It takes a row of ${want}, such as L1.2.`;
}

/** Where a request as it was written holds a field that the route's schema did not keep, by its path. */
export function louDropped(written: unknown, read: unknown, at: string): string[] {
  if (Array.isArray(written)) return Array.isArray(read) ? written.flatMap((one, index) => louDropped(one, read[index], `${at}.${index}`)) : [];
  if (!isRecord(written) || !isRecord(read)) return [];
  return Object.entries(written).flatMap(([field, value]) => (Object.hasOwn(read, field) ? louDropped(value, read[field], `${at}.${field}`) : [`${at}.${field}`]));
}

/**
 * A follow for one answer: each link is read once, and no more than an answer may read.
 * Past that the change is refused, so a few written lines cannot ask for thousands of reads.
 */
export function louFollowOnce(follow: LouFollow, most = LOU_FOLLOWS_AN_ANSWER): LouFollow {
  const read = new Map<string, Promise<string | null>>();
  async function once(table: string, id: string, column: string): Promise<string | null> {
    const key = `${table} ${id} ${column}`;
    const before = read.get(key);
    if (before !== undefined) return before;
    if (read.size >= most) throw new RefusedError("too_much_reading");
    const reading = follow(table, id, column);
    read.set(key, reading);
    return reading;
  }
  return once;
}

const isSearchKind = (kind: unknown): kind is LouSearchKind => typeof kind === "string" && Object.hasOwn(LOU_SEARCH_KIND_TABLES, kind);

/**
 * The record one row of a lookup is: its table and its id, both the server's own. A row
 * of a query is of the table that was asked, with the id the tool kept beside it. A row of
 * a search is of the table its kind is read from, with the id the search read. Null for
 * anything else: a count, a count for each value, and a row that is no record.
 */
function recordOf(lookup: LouLookup, at: number): { readonly table: string; readonly id: string } | null {
  if (lookup.kind !== "rows" || at < 0 || at >= lookup.rows.length) return null;
  if (lookup.tool === "query") {
    const id = lookup.ids?.[at];
    return typeof lookup.input.table === "string" && typeof id === "string" ? { table: lookup.input.table, id } : null;
  }
  if (lookup.tool !== "search") return null;
  const row = lookup.rows[at] ?? {};
  const kind = Object.hasOwn(row, "kind") ? row.kind : undefined;
  const id = Object.hasOwn(row, "id") ? row.id : undefined;
  return isSearchKind(kind) && typeof id === "string" && WHOLE_ID.test(id) ? { table: LOU_SEARCH_KIND_TABLES[kind], id } : null;
}

function lookupOf(ledger: LouLedger, ref: string): LouLookup | undefined {
  return ledger.lookups.find((one) => one.ref === ref);
}

/** The table a link leads to, or undefined where the column of that table is no link. */
function leadsTo(table: string, column: string): string | undefined {
  const links = Object.hasOwn(LOU_FOLLOWS, table) ? LOU_FOLLOWS[table] : undefined;
  const leads = links !== undefined && Object.hasOwn(links, column) ? links[column] : undefined;
  return leads?.split(".")[0];
}

/**
 * Whether a column is the customer of a record that is also in a conversation. A task made
 * from a text keeps no customer of its own: its customer is its conversation's, and the app
 * shows it so. Followed by its own link alone, such a task would be nobody's.
 */
export function louIsCustomerOf(table: string, column: string): boolean {
  return column === "contact_id" && leadsTo(table, "contact_id") === "contacts" && leadsTo(table, "conversation_id") === "conversations";
}

/** Every `L1.*` in a value, by lookup. */
function starred(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    const found = ROW.exec(value) ?? VALUE.exec(value);
    if (found?.[2] === "*") into.add(`L${found[1] ?? ""}`);
  } else if (Array.isArray(value)) {
    for (const inner of value) starred(inner, into);
  } else if (isRecord(value)) {
    for (const inner of Object.values(value)) starred(inner, into);
  }
}

/** The lookup a change runs over, one request a row, and how many requests it stands for. Nothing is read. */
function sized(change: LouChange, ledger: LouLedger): { readonly over: LouLookup | null; readonly times: number } {
  const stars = new Set<string>();
  starred([change.ids, change.body, change.query], stars);
  if (stars.size > 1) throw new RefusedError("rows_of_two_lookups");
  const [each] = [...stars];
  const over = each === undefined ? null : (lookupOf(ledger, each) ?? null);
  if (each !== undefined && over === null) throw new RefusedError("not_a_row");
  // What a search hands back is what is nearest, some of it about something else. It is no list to run a change over.
  if (over?.tool === "search") throw new RefusedError("search_is_no_list");
  const times = over === null ? 1 : over.rows.length;
  if (times < 1) throw new RefusedError("not_a_row");
  if (times > LOU_PROPOSALS_AT_ONCE) throw new RefusedError("too_many");
  return { over, times };
}

/**
 * How many requests a written change stands for, told before anything is read, so that
 * the most an answer may hold is checked first.
 */
export function louChangeSize(change: LouChange, ledger: LouLedger): number | LouProposalRefusal {
  try {
    return sized(change, ledger).times;
  } catch (error) {
    if (error instanceof RefusedError) return error.why;
    throw error;
  }
}

/** The day it is where the workspace is, written as the database writes a day. */
function louToday(showing: { readonly timezone: string; readonly now?: Date }): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: showing.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(showing.now ?? new Date());
}

/** A time written whole, as a route takes one: a day, a clock and where it is counted from. */
const A_TIME = /^\d{4}-\d{2}-\d{2}T/u;

/**
 * Whether what a request is about is over, where its operation is only for what is to come:
 * a last day before today where the workspace is, or a time that has passed, whatever day it
 * is on. Asked when a change is proposed and again when it is pressed, since a card can wait.
 */
export function louIsOver(op: string, body: unknown, showing: { readonly timezone: string; readonly now?: Date }): "day" | "time" | null {
  const last: unknown = Object.hasOwn(LOU_NOT_OVER, op) && isRecord(body) ? body[LOU_NOT_OVER[op] ?? ""] : undefined;
  if (typeof last !== "string") return null;
  if (A_TIME.test(last)) return new Date(last).getTime() > (showing.now ?? new Date()).getTime() ? null : "time";
  return last < louToday(showing) ? "day" : null;
}

interface Pointed {
  readonly lookup: LouLookup;
  readonly table: string;
  readonly at: number;
  readonly id: string;
}

/**
 * Make the requests one written change stands for. `who` is the person asking, and
 * `follow` reads which record a row points at.
 */
export async function louResolveChange(
  change: LouChange,
  ledger: LouLedger,
  who: { readonly role: MemberRole; readonly userId: string },
  follow: LouFollow,
  holds?: LouHeld,
): Promise<LouResolved> {
  const named = typeof change.op === "string" ? change.op.trim() : "";
  const operation = louOperationsFor(who.role).find((one) => one.op === named);
  if (operation === undefined) return { ok: false, why: "no_such_operation" };
  const segments = (operation.op.split(" ")[1] ?? "").split("/").slice(2);
  const [first = ""] = segments;
  const params = segments.filter((part) => part.startsWith(":")).map((part) => part.slice(1));
  const written = isRecord(change.ids) ? change.ids : {};
  const followed = new Map<string, Promise<string | null>>();
  const read = (table: string, id: string, column: string): Promise<string | null> => {
    const key = `${table} ${id} ${column}`;
    const before = followed.get(key);
    if (before !== undefined) return before;
    const reading = follow(table, id, column);
    followed.set(key, reading);
    return reading;
  };

  try {
    // A model has no id to type, so one in a request came from somewhere it should not have.
    if (AN_ID.test(JSON.stringify([change.ids ?? null, change.body ?? null, change.query ?? null]))) throw new RefusedError("typed_an_id");
    if (Object.keys(written).some((name) => !params.includes(name))) throw new RefusedError("not_a_row");
    const { over, times } = sized(change, ledger);

    const used = new Set<string>();
    const pointed = (found: RegExpExecArray, row: number): Pointed => {
      const lookup = lookupOf(ledger, `L${found[1] ?? ""}`);
      const at = found[2] === "*" ? row : Number(found[2]) - 1;
      // Only a row that is one record, with the table and the id the server kept for it.
      const one = lookup === undefined ? null : recordOf(lookup, at);
      if (lookup === undefined || one === null) throw new RefusedError("not_a_row");
      used.add(`${lookup.ref}.${at + 1}`);
      return { lookup, table: one.table, at, id: one.id };
    };

    /**
     * The id of the record a value names, which must be of the table wanted. Null where a
     * row points at none. `at` is the route's own name for the place, said with a refusal.
     */
    const record = async (value: unknown, want: string, row: number, at: string): Promise<string | null> => {
      if (want === PERSON && value === "me") return who.userId;
      if (typeof value !== "string") throw new RefusedError("not_a_row", at, want);
      const table = want === PERSON ? "profiles" : want;
      const found = ROW.exec(value) ?? VALUE.exec(value);
      if (found === null) throw new RefusedError("not_a_row", at, want);
      let one: Pointed;
      try {
        one = pointed(found, row);
      } catch (error) {
        throw error instanceof RefusedError ? new RefusedError(error.why, at, want) : error;
      }
      // A bare row has no third part.
      const column = found[3] ?? null;
      // The row itself: written bare, or with its own id column after it.
      if (column === null || isOwnRecord(one.table, column)) {
        if (one.table === table) return one.id;
        // A row of the crew is a person, and whose it is the server reads.
        if (want !== PERSON || one.table !== "company_members") throw new RefusedError("wrong_kind_of_row", at, want);
        const user = await read("company_members", one.id, "user_id");
        if (user === null) throw new RefusedError("not_a_row", at, want);
        return user;
      }
      if (leadsTo(one.table, column) !== table) throw new RefusedError("wrong_kind_of_row", at, want);
      return read(one.table, one.id, column);
    };

    /**
     * `top` is the body's own field the value stands in, and `left` gathers the fields
     * a row held nothing for.
     */
    const filled = async (value: unknown, field: string | null, row: number, top: string | null, left: Set<string>): Promise<unknown> => {
      const want = field === null ? undefined : tableFor(field, first);
      const nothing = (): typeof NOTHING => {
        left.add(top ?? field ?? "");
        return NOTHING;
      };
      if (want !== undefined) {
        if (value === null || value === undefined) return value;
        // The field's name is the route's own here: only a name the server knows takes a record.
        if (!Array.isArray(value)) return (await record(value, want, row, field ?? "")) ?? nothing();
        const ids: string[] = [];
        for (const inner of value) {
          const id = await record(inner, want, row, field ?? "");
          if (id === null) nothing();
          else ids.push(id);
        }
        // An empty list takes everybody off. Only a list the model wrote empty asks for that.
        if (value.length > 0 && ids.length === 0) throw new RefusedError("list_came_to_nothing");
        return ids;
      }
      if (typeof value === "string") {
        // A row where no record goes names nothing this can fill in.
        if (ROW.test(value)) throw new RefusedError(field !== null && LOU_FIELDS_NOT_YET.includes(field) ? "cannot_name_that_yet" : "not_a_row");
        const copied = VALUE.exec(value);
        if (copied === null) return value;
        const one = pointed(copied, row);
        // A found row holds the start of a record's words under one name, whatever they are. Nothing is copied from it.
        if (one.lookup.tool === "search") throw new RefusedError("copy_from_a_query");
        const cells = one.lookup.rows[one.at] ?? {};
        const column = copied[3] ?? "";
        const held = Object.hasOwn(cells, column) ? cells[column] : undefined;
        if (held === undefined || (typeof held === "object" && held !== null)) throw new RefusedError("not_a_row");
        // An id is never copied as words: it would stand in a title or a note, where no record goes.
        if (ID_NAME.test(column.split(".").at(-1) ?? "") || (typeof held === "string" && AN_ID.test(held))) throw new RefusedError("not_a_row");
        return held ?? nothing();
      }
      if (Array.isArray(value)) {
        const list: unknown[] = [];
        for (const inner of value) {
          const made = await filled(inner, field, row, top, left);
          if (made !== NOTHING) list.push(made);
        }
        if (value.length > 0 && list.length === 0) throw new RefusedError("list_came_to_nothing");
        return list;
      }
      if (isRecord(value)) {
        const into: Record<string, unknown> = {};
        for (const [key, inner] of Object.entries(value)) {
          const made = await filled(inner, key, row, top ?? key, left);
          if (made !== NOTHING) into[key] = made;
        }
        return into;
      }
      return value;
    };

    /**
     * The entry of a list that a record holds, found by its words in the list as the person
     * reads it now. The words as a person sees them first, then whatever case they are in. One
     * entry, or none is named: two that read the same are not told apart by guessing, and two
     * that differ only in what nobody can see read the same.
     */
    const entryOf = async (part: LouHeldPart, value: unknown, holder: string | undefined, at: string): Promise<LouHeldEntry> => {
      if (typeof value !== "string" || louSeenAs(value) === "" || ROW.test(value) || VALUE.test(value)) throw new RefusedError("not_the_words", at);
      if (holds === undefined || holder === undefined) throw new RefusedError("cannot_name_that_yet");
      const entries = louHeldEntries(await holds({ table: part.table, param: part.under, column: part.column }, holder), part);
      // A list that could not be read, or holds what the app never writes, names nothing.
      if (entries === null) throw new RefusedError("cannot_name_that_yet");
      const wanted = louSeenAs(value);
      for (const reads of [(text: string): string => louSeenAs(text), (text: string): string => louSeenAs(text).toLowerCase()]) {
        const found = entries.filter((entry) => reads(entry.words) === reads(wanted));
        if (found.length > 1) throw new RefusedError("parts_read_alike", at);
        const [one] = found;
        if (one === undefined) continue;
        // The route takes an id in its path. An entry named by anything else is not sent there.
        // It is sent in small letters, and the list is asked for it as written: one kept in any other way is not found.
        const sent = one.id.toLowerCase();
        if (!WHOLE_ID.test(one.id) || one.id !== sent || entries.filter((entry) => entry.id.toLowerCase() === sent).length !== 1) throw new RefusedError("cannot_name_that_yet");
        return one;
      }
      throw new RefusedError("no_such_part", at);
    };

    const tables = Object.hasOwn(LOU_PATH_TABLES, first) ? (LOU_PATH_TABLES[first] ?? {}) : {};
    const parts = Object.hasOwn(LOU_HELD_PARTS, first) ? (LOU_HELD_PARTS[first] ?? {}) : {};
    const proposals: LouProposal[] = [];
    for (let row = 0; row < times; row += 1) {
      const ids: Record<string, string> = {};
      const entries: LouHeldEntry[] = [];
      for (const param of params) {
        const part = Object.hasOwn(parts, param) ? parts[param] : undefined;
        if (part !== undefined) {
          const entry = await entryOf(part, written[param], ids[part.under], `ids.${param}`);
          entries.push(entry);
          ids[param] = entry.id;
          continue;
        }
        const want = Object.hasOwn(tables, param) ? tables[param] : undefined;
        if (want === undefined) throw new RefusedError("cannot_name_that_yet");
        const id = await record(written[param], want, row, `ids.${param}`);
        if (id === null) throw new RefusedError("not_a_row", `ids.${param}`, want);
        ids[param] = id;
      }
      const left = new Set<string>();
      const wroteBody = change.body === undefined || change.body === null ? null : await filled(change.body, null, row, null, left);
      const wroteQuery = change.query === undefined || change.query === null ? null : await filled(change.query, null, row, null, left);
      // "true" and "5" in quotes are read as the route's schema says, before anything is told from the request.
      const typed = louTyped(operation, wroteBody, wroteQuery);
      // A query string cannot say null. Left out says the same, and that is what is kept and sent. A route that
      // reads its query string reads an empty one where nothing was written.
      const asked = isRecord(typed.query) ? Object.fromEntries(Object.entries(typed.query).filter(([, value]) => value !== null)) : typed.query;
      const unset = asked === null && operation.query !== null ? {} : asked;
      // What the route asks for that is not the change, the server writes. Lou writing one is refused.
      const today = louToday(ledger.showing);
      const set = await louServerSet(operation, typed.body, unset, today, ids, holds);
      if (set === null) return { ok: false, why: "not_lous" };
      const { query } = set;
      // A change that covers everything up to now is kept as one that says up to when, and the server says when.
      const upTo = Object.hasOwn(LOU_UP_TO_THE_PROPOSAL, operation.op) ? LOU_UP_TO_THE_PROPOSAL[operation.op] : undefined;
      const kept = upTo === undefined ? operation : louOperationsFor(who.role).find((one) => one.op === upTo.op);
      if (kept === undefined) return { ok: false, why: "no_such_operation" };
      const body = upTo === undefined ? set.body : { [upTo.field]: (ledger.showing.now ?? new Date()).toISOString() };
      const checked = louCheckRequest(kept, body, query);
      if (!checked.ok) {
        if (checked.why !== "not_valid") return { ok: false, why: "not_lous" };
        // A field the server writes from one of Lou's is wrong only because Lou's is: Lou is told of its own.
        const servers = Object.hasOwn(LOU_SERVER_SETS, kept.op) ? LOU_SERVER_SETS[kept.op] : undefined;
        const own = checked.problems.filter((problem) => servers?.names.every((name) => !problem.startsWith(`${servers.in}.${name}:`)) ?? true);
        return { ok: false, why: "not_valid", problems: own.length > 0 ? own : checked.problems };
      }
      const past = louIsOver(kept.op, checked.body, ledger.showing);
      if (past === "time") {
        return { ok: false, why: "not_valid", problems: [`body.${LOU_NOT_OVER[kept.op] ?? ""}: that time has passed. It is ${(ledger.showing.now ?? new Date()).toISOString()} now, so give a time still to come`] };
      }
      if (past === "day") {
        return { ok: false, why: "not_valid", problems: [`body.${LOU_NOT_OVER[kept.op] ?? ""}: that day is over. It is ${today} today, so give days from today on`] };
      }
      // A route that is not strict reads a request and drops what it does not know. What Lou wrote and the route
      // would not keep is never left out in silence: the request is refused, and Lou writes it as the route takes it.
      const dropped = [...louDropped(body, checked.body, "body"), ...louDropped(query, checked.query, "query")];
      if (dropped.length > 0) return { ok: false, why: "not_valid", problems: dropped.slice(0, 5).map((field) => `${field}: this operation does not take it as written here`) };
      const never = Object.hasOwn(LOU_NEVER_ONESELF, kept.op) ? LOU_NEVER_ONESELF[kept.op] : undefined;
      if (never !== undefined) {
        const whose = await read(never.table, ids[never.param] ?? "", never.user);
        // Whose row it is could not be read: nothing is proposed for somebody the server cannot tell from the person asking.
        if (whose === null) throw new RefusedError("not_a_row", `ids.${never.param}`, never.table);
        if (whose === who.userId) throw new RefusedError("ones_own");
        const also = never.notAlso === undefined ? undefined : { ...(isRecord(checked.body) ? checked.body : {}), ...(isRecord(checked.query) ? checked.query : {}) }[never.notAlso];
        if (also === whose) return { ok: false, why: "not_valid", problems: [`${never.notAlso ?? ""}: it names the same person again. Name somebody else, or leave it out`] };
      }
      const others = Object.hasOwn(LOU_OWN_OR_ROLE, kept.op) ? LOU_OWN_OR_ROLE[kept.op] : undefined;
      if (others !== undefined && !others.roles.includes(who.role)) {
        const inBody: unknown = others.field === undefined ? null : (isRecord(checked.body) ? checked.body : {})[others.field];
        const whose = others.of === undefined ? inBody : await read(others.of.table, ids[others.of.param] ?? "", others.of.user);
        // Whose it is could not be read: it cannot be told from a colleague's.
        if (typeof whose !== "string") throw new RefusedError("not_a_row", others.of === undefined ? `body.${others.field ?? ""}` : `ids.${others.of.param}`, others.of?.table ?? null);
        if (whose !== who.userId) throw new RefusedError("someone_elses");
      }
      // An entry that holds already what the request would set: there is nothing to change, and no card for it.
      const [entry] = entries;
      const sets = entry === undefined || !kept.op.startsWith("PATCH ") || !isRecord(checked.body) ? [] : Object.entries(checked.body);
      const asItIs = sets.filter(([field, value]) => entry?.entry[field] === value);
      if (sets.length > 0 && asItIs.length === sets.length) {
        return { ok: false, why: "not_valid", problems: asItIs.map(([field]) => `body.${field}: the item holds that already, so there is nothing to change`) };
      }
      const twice = louNamedTwice(kept.op, checked.body);
      if (twice !== null) return { ok: false, why: "not_valid", problems: [`${twice.join(" and ")} are two names for one thing. Give one of them`] };
      proposals.push({
        op: kept.op,
        ids,
        body: checked.body,
        query: checked.query,
        press: checked.press,
        reaches: checked.reaches,
        leftOut: [...left].toSorted(),
        more: over?.more === true,
      });
    }
    return { ok: true, proposals, used: [...used] };
  } catch (error) {
    if (error instanceof RefusedError) {
      const told = error.why === "not_a_row" || error.why === "wrong_kind_of_row";
      return { ok: false, why: error.why, ...(error.at !== null && error.at !== "" ? { at: error.at } : {}), ...(told && error.want !== null ? { takes: takes(error.want) } : {}) };
    }
    throw error;
  }
}

/**
 * The table a body field's record is of, for an operation: `profiles` where it takes a
 * person. Undefined where the field takes no record.
 */
export function louFieldTable(field: string, op: string): string | undefined {
  const table = tableFor(field, (op.split(" ")[1] ?? "").split("/")[2] ?? "");
  return table === PERSON ? "profiles" : table;
}

/** One id of an operation's path: the table it is a row of, or the list of another record it is an entry of. */
export interface LouPathId {
  readonly name: string;
  readonly table: string | null;
  readonly held: LouHeldPart | null;
}

/** What each id of an operation's path names, in the path's order. Neither a table nor a list where Lou cannot name one yet. */
export function louPathTables(op: string): readonly LouPathId[] {
  const segments = (op.split(" ")[1] ?? "").split("/").slice(2);
  const tables = Object.hasOwn(LOU_PATH_TABLES, segments[0] ?? "") ? (LOU_PATH_TABLES[segments[0] ?? ""] ?? {}) : {};
  const parts = Object.hasOwn(LOU_HELD_PARTS, segments[0] ?? "") ? (LOU_HELD_PARTS[segments[0] ?? ""] ?? {}) : {};
  return segments
    .filter((part) => part.startsWith(":"))
    .map((part) => ({
      name: part.slice(1),
      table: Object.hasOwn(tables, part.slice(1)) ? (tables[part.slice(1)] ?? null) : null,
      held: Object.hasOwn(parts, part.slice(1)) ? (parts[part.slice(1)] ?? null) : null,
    }));
}

/** How Lou reads `row_of` in what an operation takes. Said once, where Lou is told how to propose, and not on every field. */
export const LOU_ROWS_NOTE =
  "row_of names a table: write the row you looked up in it, such as L1.2, never an id. A row of a query or one thing a search found will do. rows_of takes a list of them. " +
  "For person, write a row of company_members or profiles, or me for the person asking. " +
  "L1.2.contact_id names the record that row points at. L1.* makes one change for each row of L1. " +
  "Where words go, L1.2.title copies that row's own value. cannot_name_yet marks a record you cannot name here: leave it out, or tell the person where they do it in the app.";

function rowOf(table: string): string {
  return table === PERSON ? "person" : table;
}

/**
 * A request's shape as Lou is told it: where the route takes an id, Lou reads which row
 * goes there. An id it cannot fill in yet says so, and nothing is called an id.
 */
export function louRowsShape(shape: Record<string, unknown> | null, op: string): Record<string, unknown> | null {
  if (shape === null) return null;
  const first = (op.split(" ")[1] ?? "").split("/")[2] ?? "";
  const takesId = (value: unknown): boolean => JSON.stringify(value ?? null).includes('"format":"uuid"');
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!isRecord(value)) return value;
    const into: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (key !== "properties" || !isRecord(inner)) {
        into[key] = walk(inner);
        continue;
      }
      const fields: Record<string, unknown> = {};
      for (const [field, sub] of Object.entries(inner)) {
        const table = tableFor(field, first);
        if (table !== undefined) {
          fields[field] = JSON.stringify(sub).includes('"type":"array"') ? { rows_of: rowOf(table) } : { row_of: rowOf(table) };
        } else if ((LOU_FIELDS_NOT_YET.includes(field) || field === "ids") && takesId(sub)) {
          // `ids` of a route whose rows Lou cannot name is as unfillable as the fields on the list.
          fields[field] = { cannot_name_yet: true };
        } else {
          fields[field] = walk(sub);
        }
      }
      into[key] = fields;
    }
    return into;
  };
  return walk(shape) as Record<string, unknown>;
}

/** What goes in each id of a route's path. */
export function louPathRows(op: string): Record<string, { row_of: string } | { words_of_one_item_of: string } | { cannot_name_yet: true }> {
  const into: Record<string, { row_of: string } | { words_of_one_item_of: string } | { cannot_name_yet: true }> = {};
  for (const one of louPathTables(op)) {
    // An entry of a list has no row: Lou writes its words, as the list on the record holds them.
    if (one.held === null) into[one.name] = one.table === null ? { cannot_name_yet: true } : { row_of: one.table };
    else into[one.name] = { words_of_one_item_of: one.held.column };
  }
  return into;
}

/**
 * Fields of one operation that are two names for one thing: who a task is given to, when
 * it is due, when a text that waits is sent. The route reads one and drops or refuses the
 * other. So a request never holds two of them, and a later change that writes one takes
 * the other out of the earlier change.
 */
export const LOU_ONE_THING: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "POST /v1/tasks": [
    ["assignee_ids", "assigned_user_id"],
    ["due_at", "due_on"],
  ],
  "PATCH /v1/tasks/:id": [
    ["assignee_ids", "assigned_user_id"],
    ["due_at", "due_on"],
  ],
  "POST /v1/tasks/bulk": [["assignee_ids", "target_user_id"]],
  "PATCH /v1/scheduled-messages/:id": [["send_at", "send_now"]],
};

/**
 * Fields of a PATCH that say how far the request reaches and are no value of the record,
 * each with what the route takes where it is left out. Two changes are one request only
 * where they reach the same: a title for this visit and a priority for every later one
 * are two requests, or the title would be written on every later visit too.
 */
export const LOU_REACH: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "PATCH /v1/tasks/:id": { scope: "this" },
};

/**
 * Fields of a PATCH that are no column of the record and still a value of it, written
 * whole: kept in a table beside it, or under another name. The test beside this file
 * fails when a PATCH gains a field that is no column and is in none of these three lists,
 * so a field like `scope` cannot arrive unseen.
 */
export const LOU_PATCH_VALUES: Readonly<Record<string, readonly string[]>> = {
  // The words a text was written over (D330), which say nothing new of the record.
  "PATCH /v1/contacts/:id": ["notes_was"],
  "PATCH /v1/conversations/:id": ["pinned", "spam_reviewed", "spam_suspected"],
  "PATCH /v1/lead-sources/:id": ["archived"],
  "PATCH /v1/messages/:id": ["done", "pinned"],
  "PATCH /v1/tasks/:id/comments/:commentId": ["mention_user_ids"],
  "PATCH /v1/tasks/:id": ["done", "address", "repeat", "description_was"],
};

function groupsOf(op: string): readonly (readonly string[])[] {
  return Object.hasOwn(LOU_ONE_THING, op) ? (LOU_ONE_THING[op] ?? []) : [];
}

/** Two fields of one request that are two names for one thing, or null where it holds none. */
export function louNamedTwice(op: string, body: unknown): readonly string[] | null {
  if (!isRecord(body)) return null;
  return groupsOf(op).find((group) => group.filter((field) => Object.hasOwn(body, field)).length > 1) ?? null;
}

/** How far a request reaches, as words to compare: its query, and each reach field or what the route takes without it. */
function reachOf(proposal: LouProposal): string {
  const reach = Object.hasOwn(LOU_REACH, proposal.op) ? (LOU_REACH[proposal.op] ?? {}) : {};
  const body = isRecord(proposal.body) ? proposal.body : {};
  return JSON.stringify([proposal.query, Object.entries(reach).map(([field, without]) => [field, Object.hasOwn(body, field) ? body[field] : without])]);
}

/** A value a route writes whole: a word, a number, yes or no, nothing, or a list of those. */
function isWhole(value: unknown): boolean {
  if (Array.isArray(value)) return value.every((one) => !Array.isArray(one) && isWhole(one));
  return value === null || typeof value !== "object";
}

/**
 * The state a request sets, or null where it adds something. A request with ids in its
 * path sets the state of that record, whatever its method: a change and a delete of one
 * task are about the same thing. A POST adds (a label, a comment, a note) unless the very
 * same path can also be deleted, changed or put: then it switches something on that the
 * other switches off, as a snooze.
 */
export function louSets(proposal: Pick<LouProposal, "op" | "ids">): string | null {
  const [method, path] = proposal.op.split(" ");
  if (Object.keys(proposal.ids).length === 0) return null;
  if (method === "POST" && !LOU_OPERATIONS.some((one) => one.op !== proposal.op && one.op.split(" ")[1] === path)) return null;
  return JSON.stringify([path, proposal.ids]);
}

/** What two requests that set the same state come to. */
export type LouJoined =
  /** One request that holds both. */
  | { readonly how: "one"; readonly proposal: LouProposal }
  /** The later stands and the earlier is gone: one of them is no PATCH, so it sets the whole state. */
  | { readonly how: "later" }
  /** Both wait, each for its own press: they cannot be one request without saying something neither said. */
  | { readonly how: "both" };

const BOTH: LouJoined = { how: "both" };

/**
 * Two changes to one record, the earlier and the later, as what waits for the person.
 *
 * Only a PATCH sets some fields and leaves the rest, so only two of them can be one
 * request, and only where that one request does exactly what the two would have done in
 * turn:
 * - they reach the same (`LOU_REACH`);
 * - what the later change says about a field stands: its value, or that its row held
 *   nothing. Either takes the earlier change's value out, under every name the thing has
 *   (`LOU_ONE_THING`);
 * - a field both wrote is one the route writes whole. Two addresses are not one address;
 * - the route's schema takes the one request. Its press is told from what it now holds.
 */
export function louJoinProposals(earlier: LouProposal, later: LouProposal, role: MemberRole): LouJoined {
  if (!earlier.op.startsWith("PATCH ") || !later.op.startsWith("PATCH ")) return { how: "later" };
  const { body: before } = earlier;
  const { body } = later;
  if (earlier.op !== later.op || !isRecord(before) || !isRecord(body) || reachOf(earlier) !== reachOf(later)) return BOTH;
  const operation = louOperationsFor(role).find((one) => one.op === later.op);
  if (operation === undefined) return BOTH;
  if (Object.keys(body).some((field) => Object.hasOwn(before, field) && !isWhole(body[field]))) return BOTH;
  const said = [...Object.keys(body), ...later.leftOut];
  const gone = new Set(said.flatMap((field) => [field, ...groupsOf(later.op).filter((group) => group.includes(field)).flat()]));
  const kept = Object.fromEntries(Object.entries(before).filter(([field]) => !gone.has(field)));
  const checked = louCheckRequest(operation, { ...kept, ...body }, later.query);
  if (!checked.ok) return BOTH;
  return {
    how: "one",
    proposal: {
      op: later.op,
      ids: later.ids,
      body: checked.body,
      query: checked.query,
      press: checked.press,
      reaches: checked.reaches,
      leftOut: [...new Set([...earlier.leftOut.filter((field) => !gone.has(field)), ...later.leftOut])].toSorted(),
      more: earlier.more || later.more,
    },
  };
}

/** The operation a proposal is for, as it stands in the list today. */
export function louProposalOperation(proposal: Pick<LouProposal, "op">, role: MemberRole): LouOperation | undefined {
  return louOperationsFor(role).find((one) => one.op === proposal.op);
}
