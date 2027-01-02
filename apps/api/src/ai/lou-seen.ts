/**
 * What the server reads for a card, as the person the card is for.
 *
 * A proposal names records by their ids, and a person reads names. So each record a
 * proposal names is read through that person's own reader: a record they may not open,
 * one in the Trash and one of another workspace come back as nothing, have no name, and
 * the proposal has no card. The record a PATCH changes is read the same way, for what it
 * holds now.
 *
 * A record is called by its name, and beside the name the server says which one it is: a
 * customer's number, a task's number, the line a conversation is on and when it began, a
 * call's time, who wrote a comment and when. That is said of every record, also of one
 * that stands alone on its card, and it is never part of the name: a name typed to look
 * like another record's still stands beside its own number.
 *
 * A record that is part of another, a comment on a task or a customer's number, is named
 * only as a part of the one its route names it under.
 */
import { LOU_CARD_NOT_YET, LOU_CARD_WORDS, LOU_SHOWN_WITH, louCardFields, louReadsAs } from "./lou-card";
import type { LouCalled, LouNames, LouSeen } from "./lou-card";
import { louShown } from "./lou-facts";
import type { LouShowing } from "./lou-facts";
import { louOperation } from "./lou-operations";
import { LOU_NEVER_ONESELF, LOU_ONCE_ONLY, LOU_ONE_THING, LOU_ONLY_WHILE, LOU_STILL_ON_THE_TEAM, louFieldTable, louHeldEntries, louPathTables } from "./lou-proposals";
import type { LouHeldPart, LouProposal, LouRuledOut } from "./lou-proposals";
import { LOU_READABLE } from "./lou-query";
import { louName, louSql } from "./lou-reader";
import type { LouQuery, LouReader, LouRow } from "./lou-reader";

const AT = { en: 0, fr: 1 } as const;

/** The longest a name made of somebody's own words gets, in characters. The words themselves are on the card in full where the change is about them. */
export const LOU_NAME_LENGTH = 80;

function own<T>(of: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(of, key) ? of[key] : undefined;
}

const words = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** Words on one line: a name or what says which record never breaks into a line of its own. */
const oneLine = (text: string): string => text.replaceAll(/\s+/gu, " ").trim();

/** Words cut to a name's length, on one line, between two characters as a person counts them: a picture with its colour is one. */
function clipped(text: string): string {
  const line = oneLine(text);
  const letters = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(line)].map((one) => one.segment);
  return letters.length <= LOU_NAME_LENGTH ? letters.join("") : `${letters.slice(0, LOU_NAME_LENGTH).join("").trimEnd()}…`;
}

/** A time as the database holds it, written so that every reader of it agrees. */
const time = (column: LouQuery): LouQuery => louSql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** What a customer is called: their name, their business, or else their number. */
const customer = (contact: LouQuery): LouQuery =>
  louSql`(select coalesce(nullif(btrim(c.name), ''), nullif(btrim(c.business_name), ''), c.phone_e164) from contacts as c where c.id = ${contact} limit 1)`;

/** The id of a conversation's customer. */
const customerOf = (conversation: LouQuery): LouQuery => louSql`(select v.contact_id from conversations as v where v.id = ${conversation} limit 1)`;

/** The customer of a conversation. */
const customerIn = (conversation: LouQuery): LouQuery => louSql`(select ${customer(louSql`v.contact_id`)} from conversations as v where v.id = ${conversation} limit 1)`;

/** Somebody of the crew, by the name the app shows. */
const member = (user: LouQuery): LouQuery => louSql`(select nullif(btrim(p.display_name), '') from profiles as p where p.user_id = ${user} limit 1)`;

interface Said {
  readonly showing: LouShowing;
  readonly at: 0 | 1;
}

/**
 * How a record of one table is called. `read` is what is selected of the row `r`, beside
 * its id. `which` says which one it is among others of its name, always and not only when
 * two stand on one card: a card about one record alone has to say which one too.
 */
interface Calling {
  readonly key: "id" | "user_id";
  readonly read: LouQuery;
  /**
   * The other records whose words `read` takes: a conversation is called by its customer, so a
   * change of that customer changes what the conversation is called. A list of their ids, as
   * JSON. Not there where everything read is the row's own.
   */
  readonly from?: LouQuery;
  /**
   * Whose name the record is called by, where that is somebody of the crew: their id. Two of
   * the crew who read alike cannot be told apart by it, and such a record has no name.
   */
  readonly crew?: LouQuery;
  readonly name: (row: LouRow, said: Said) => string | null;
  readonly which: (row: LouRow, said: Said) => string | null;
  /** The name is somebody's own words, cut short, where the record has words: what the server says of one that has none is the server's. */
  readonly quoted?: true;
}

const filled = (pattern: string, parts: Readonly<Record<string, string>>): string =>
  pattern.replaceAll(/\{([a-z]+)\}/g, (whole: string, part: string) => own(parts, part) ?? whole);

const plain = (row: LouRow): string | null => words(row.name);
const none = (): null => null;

/** A time of the row, as the person reads times. */
const at = (row: LouRow, said: Said): string | null => (words(row.at) === null ? null : louShown(row.at, said.showing));

/** What says which record it is, from its parts: the ones there are, in order. */
const listed = (...parts: readonly (string | null)[]): string | null => {
  const there = parts.filter((part): part is string => part !== null);
  return there.length === 0 ? null : there.join(", ");
};

/** A name made with a customer in it: "Text to Avery Stone". Nothing where the customer has no name to give. */
function withWho(pattern: "textTo" | "quoteFor" | "paymentTo" | "callWith" | "timeOffFor" | "onCall"): Calling["name"] {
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

/** Somebody's own words as a name, or what the server says of a record that has none: a photo alone. */
function ownWords(empty: (row: LouRow) => "noWords" | "noWordsNote" | "noWordsComment"): Calling["name"] {
  return function named(row, said) {
    const body = words(row.name);
    return body === null ? LOU_CARD_WORDS.names[empty(row)][said.at] : clipped(body);
  };
}

/** The days of the row, first to last, as the person reads a day. One day is said once. */
function days(row: LouRow, said: Said): string | null {
  const [first, last] = [words(row.first), words(row.last)];
  if (first === null || last === null) return null;
  const shown = (day: string): string => louShown(day, said.showing);
  return first === last ? shown(first) : filled(LOU_CARD_WORDS.names.daysThrough[said.at], { first: shown(first), last: shown(last) });
}

/** The stretch of time of the row, from its start to its end, as the person reads times. */
function stretch(row: LouRow, said: Said): string | null {
  const [first, last] = [words(row.first), words(row.last)];
  if (first === null || last === null) return null;
  return filled(LOU_CARD_WORDS.names.timesThrough[said.at], { first: louShown(first, said.showing), last: louShown(last, said.showing) });
}

/**
 * When a shift runs, and the one number it is for where it is for one only. A shift for a
 * number the person cannot read has nothing that says which it is, so it has no name.
 */
function shift(row: LouRow, said: Said): string | null {
  const when = stretch(row, said);
  if (when === null || typeof row.one !== "boolean") return null;
  if (!row.one) return when;
  const line = words(row.line);
  return line === null ? null : listed(when, filled(LOU_CARD_WORDS.names.onlyFor[said.at], { line }));
}

/** Who wrote it and when. */
const byAndAt = (row: LouRow, said: Said): string | null => listed(words(row.by), at(row, said));
/** What it is for, cut short, and when it was made. */
const forAndAt = (row: LouRow, said: Said): string | null => listed(words(row.about) === null ? null : clipped(String(row.about)), at(row, said));

/** A role as the app calls it. */
const ROLES: Readonly<Record<string, readonly [string, string]>> = {
  owner: LOU_CARD_WORDS.names.roleOwner,
  admin: LOU_CARD_WORDS.names.roleAdmin,
  member: LOU_CARD_WORDS.names.roleMember,
  read_only: LOU_CARD_WORDS.names.roleReadOnly,
  bookkeeper: LOU_CARD_WORDS.names.roleBookkeeper,
};

/** What a file hangs on, and when it was added. */
function hangsOn(row: LouRow, said: Said): string | null {
  const task = words(row.task);
  const who = words(row.who);
  const { names } = LOU_CARD_WORDS;
  let on: string | null = null;
  if (task !== null) on = filled(names.onTask[said.at], { what: clipped(task) });
  else if (who !== null) on = filled(names.inConversation[said.at], { who });
  return listed(on, at(row, said));
}

/** What is read of somebody of the crew, for their name and for what says which of two of one name. */
const LOU_CREW_READ = louSql`r.display_name as name, (select m.role::text from company_members as m where m.user_id = r.user_id limit 1) as role, (select m.deactivated_at is not null from company_members as m where m.user_id = r.user_id limit 1) as gone`;

/** Their role, and that they are no longer on the crew where that is so. */
function crewWhich(row: LouRow, said: Said): string | null {
  return listed(own(ROLES, String(row.role))?.[said.at] ?? null, row.gone === true ? LOU_CARD_WORDS.names.leftCrew[said.at] : null);
}

/** Somebody of the crew as a card would say them: their name and what says which, the way a person reads both. */
function crewReadsAs(row: LouRow, said: Said): string | null {
  const name = louReadsAs(oneLine(plain(row) ?? ""));
  return name === "" ? null : `${name}\n${louReadsAs(oneLine(crewWhich(row, said) ?? ""))}`;
}

/**
 * The people of the crew that a card cannot tell from somebody else: another of the crew
 * reads the same, in their name and in what says which. Read as the person, in one read.
 * Each is there twice: by their own id, and by the id of their row on the team.
 */
export async function louUnclearCrew(reader: LouReader, showing: LouShowing): Promise<Set<string>> {
  const said: Said = { showing, at: AT[showing.locale] };
  const rows = await reader.read(
    louSql`select r.user_id::text as lou_id, (select m.id::text from company_members as m where m.user_id = r.user_id limit 1) as lou_row, ${LOU_CREW_READ} from ${louName("profiles")} as r`,
  );
  const reads = new Map<string, Set<string>>();
  const onTheTeam = new Map<string, string>();
  for (const row of rows) {
    const as = crewReadsAs(row, said);
    if (typeof row.lou_id !== "string" || as === null) continue;
    reads.set(as, (reads.get(as) ?? new Set<string>()).add(row.lou_id));
    if (typeof row.lou_row === "string") onTheTeam.set(row.lou_id, row.lou_row);
  }
  const unclear = new Set<string>();
  for (const alike of reads.values()) {
    if (alike.size <= 1) continue;
    for (const id of alike) {
      unclear.add(id);
      const theirs = onTheTeam.get(id);
      if (theirs !== undefined) unclear.add(theirs);
    }
  }
  return unclear;
}

/** The tables somebody of the crew is named in: as a person, and as their row on the team. */
const CREW_TABLES = ["profiles", "company_members"] as const;

/** The people of the crew these requests name themselves, in their path, body and query: by their own id, or by their row on the team. */
export function louCrewNamed(proposals: readonly LouProposal[]): Set<string> {
  const people = new Set<string>();
  for (const proposal of proposals) {
    const named = namedBy(proposal, null);
    for (const table of CREW_TABLES) for (const id of named.get(table) ?? []) people.add(id);
  }
  return people;
}

/**
 * Whether any of these is for somebody who is off the team, where the app refuses it once
 * they are: the first found, or null. Read as the person, once for each person named.
 * Whoever cannot be read cannot be told from somebody who has left.
 */
export async function louOffTheTeam(proposals: readonly LouProposal[], reader: LouReader): Promise<LouNotToThemFound<"unreadable" | "already_left"> | null> {
  const read = new Map<string, boolean | null>();
  for (const proposal of proposals) {
    const field = own(LOU_STILL_ON_THE_TEAM, proposal.op);
    if (field === undefined) continue;
    const who: unknown = isRecord(proposal.body) ? proposal.body[field] : undefined;
    if (typeof who !== "string") return { why: "unreadable", proposal, who: null };
    if (!read.has(who)) {
      const rows = await reader.read(louSql`select (r.deactivated_at is not null) as lou_left from ${louName("company_members")} as r where r.user_id = ${who}::uuid limit 1`);
      const left = rows[0]?.lou_left;
      read.set(who, typeof left === "boolean" ? left : null);
    }
    const left = read.get(who) ?? null;
    if (left === null) return { why: "unreadable", proposal, who };
    if (left) return { why: "already_left", proposal, who };
  }
  return null;
}

/**
 * The people of the crew behind the records these requests name: whose time off it is.
 * Such a record is called by that person, so where they read like another of the crew the
 * card could not say whose it is. Read as the person, one read for each such table, and
 * nothing is read where no request names such a record.
 */
export async function louCrewBehind(proposals: readonly LouProposal[], reader: LouReader): Promise<Set<string>> {
  const people = new Set<string>();
  const named = gathered(proposals.map((proposal) => namedBy(proposal, null)));
  for (const [table, ids] of named) {
    const calling = own(LOU_CALLED, table);
    if (calling?.crew === undefined || ids.size === 0) continue;
    const rows = await reader.read(louSql`select ${calling.crew}::text as lou_crew from ${louName(table)} as r where r.${louName(calling.key)} = any(${[...ids]}::uuid[])`);
    for (const row of rows) if (typeof row.lou_crew === "string") people.add(row.lou_crew);
  }
  return people;
}

/**
 * Every table a proposal can name a record of. The test beside this file fails when an
 * operation that is offered names a table that is not here.
 */
export const LOU_CALLED: Readonly<Record<string, Calling>> = {
  attachments: {
    key: "id",
    read: louSql`r.file_name as name, ${time(louSql`r.created_at`)} as at, ${customerIn(louSql`r.conversation_id`)} as who, (case r.owner_type when 'task' then (select t.title from tasks as t where t.id = r.owner_id limit 1) when 'task_comment' then (select t.title from task_comments as k join tasks as t on t.id = k.task_id where k.id = r.owner_id limit 1) end) as task`,
    from: louSql`jsonb_build_array(${customerOf(louSql`r.conversation_id`)}, (case r.owner_type when 'task' then r.owner_id when 'task_comment' then (select k.task_id from task_comments as k where k.id = r.owner_id limit 1) end))`,
    name: plain,
    which: hangsOn,
  },
  calls: {
    key: "id",
    read: louSql`coalesce(${customer(louSql`r.contact_id`)}, nullif(btrim(r.caller_name), ''), r.caller_e164) as who, ${time(louSql`coalesce(r.started_at, r.created_at)`)} as at`,
    from: louSql`jsonb_build_array(r.contact_id)`,
    name: withWho("callWith"),
    which: at,
  },
  // A row on the team is called as the person whose it is.
  company_members: {
    key: "id",
    read: louSql`${member(louSql`r.user_id`)} as name, r.role::text as role, (r.deactivated_at is not null) as gone`,
    from: louSql`jsonb_build_array(r.user_id)`,
    name: plain,
    which: crewWhich,
  },
  contact_addresses: { key: "id", read: louSql`r.address as name`, name: plain, which: none },
  contact_phones: { key: "id", read: louSql`r.phone_e164 as name`, name: plain, which: none },
  contacts: {
    key: "id",
    read: louSql`coalesce(nullif(btrim(r.name), ''), nullif(btrim(r.business_name), ''), r.phone_e164) as name, r.phone_e164 as number`,
    name: plain,
    which: (row) => words(row.number),
  },
  // A conversation is called by its customer, and told from their others by the line it is on and when it began.
  conversations: {
    key: "id",
    read: louSql`${customer(louSql`r.contact_id`)} as name, (select coalesce(nullif(btrim(n.label), ''), n.number_e164) from phone_numbers as n where n.id = r.phone_number_id limit 1) as line, ${time(louSql`r.created_at`)} as at`,
    from: louSql`jsonb_build_array(r.contact_id, r.phone_number_id)`,
    name: plain,
    which: (row, said) => listed(words(row.line), at(row, said)),
  },
  lead_sources: { key: "id", read: louSql`r.name as name`, name: plain, which: none },
  // Time off is called by whose it is, and its days say which.
  member_time_off: {
    key: "id",
    read: louSql`${member(louSql`r.user_id`)} as who, r.starts_on::text as first, r.ends_on::text as last`,
    from: louSql`jsonb_build_array(r.user_id)`,
    crew: louSql`r.user_id`,
    // Whose it is alone does not say which of their times off it is: without its days it has no name.
    name: (row, said) => (days(row, said) === null ? null : withWho("timeOffFor")(row, said)),
    which: days,
  },
  messages: {
    key: "id",
    read: louSql`r.body as name, r.direction as direction, ${time(louSql`r.created_at`)} as at, (case when r.direction = 'inbound' then ${customerIn(louSql`r.conversation_id`)} else ${member(louSql`r.sent_by_user_id`)} end) as by`,
    from: louSql`jsonb_build_array((case when r.direction = 'inbound' then ${customerOf(louSql`r.conversation_id`)} else r.sent_by_user_id end))`,
    name: ownWords((row) => (row.direction === "note" ? "noWordsNote" : "noWords")),
    which: byAndAt,
    quoted: true,
  },
  // A shift is called by who is on call, and when it runs says which.
  on_call_shifts: {
    key: "id",
    read: louSql`${member(louSql`r.user_id`)} as who, ${time(louSql`r.starts_at`)} as first, ${time(louSql`r.ends_at`)} as last, (r.phone_number_id is not null) as one, (select coalesce(nullif(btrim(n.label), ''), n.number_e164) from phone_numbers as n where n.id = r.phone_number_id limit 1) as line`,
    from: louSql`jsonb_build_array(r.user_id, r.phone_number_id)`,
    crew: louSql`r.user_id`,
    // Who is on call alone does not say which of their shifts it is: without its times it has no name.
    name: (row, said) => (shift(row, said) === null ? null : withWho("onCall")(row, said)),
    which: shift,
  },
  payment_requests: {
    key: "id",
    read: louSql`${customer(louSql`r.contact_id`)} as who, r.amount_cents::float8 as amount, r.currency as currency, r.description as about, ${time(louSql`r.created_at`)} as at`,
    from: louSql`jsonb_build_array(r.contact_id)`,
    name: withWho("paymentTo"),
    which: forAndAt,
  },
  // A line is called by its label, and then its number says which.
  phone_numbers: {
    key: "id",
    read: louSql`coalesce(nullif(btrim(r.label), ''), r.number_e164) as name, (case when nullif(btrim(r.label), '') is not null then r.number_e164 end) as number`,
    name: plain,
    which: (row) => words(row.number),
  },
  // Somebody of the crew is called by their name. Their role, and that they have left, say which of two of one name.
  profiles: {
    key: "user_id",
    read: LOU_CREW_READ,
    name: plain,
    which: crewWhich,
  },
  quotes: {
    key: "id",
    read: louSql`${customer(louSql`r.contact_id`)} as who, r.amount_cents::float8 as amount, r.currency as currency, r.description as about, ${time(louSql`r.created_at`)} as at`,
    from: louSql`jsonb_build_array(r.contact_id)`,
    name: withWho("quoteFor"),
    which: forAndAt,
  },
  scheduled_messages: {
    key: "id",
    read: louSql`${customerIn(louSql`r.conversation_id`)} as who, ${time(louSql`r.send_at`)} as at`,
    from: louSql`jsonb_build_array(${customerOf(louSql`r.conversation_id`)})`,
    name: withWho("textTo"),
    which: at,
  },
  tags: { key: "id", read: louSql`r.name as name`, name: plain, which: none },
  task_comments: {
    key: "id",
    read: louSql`r.body as name, ${time(louSql`r.created_at`)} as at, ${member(louSql`r.author_user_id`)} as by`,
    from: louSql`jsonb_build_array(r.author_user_id)`,
    name: ownWords(() => "noWordsComment"),
    which: byAndAt,
    quoted: true,
  },
  tasks: {
    key: "id",
    read: louSql`r.title as name, r.number as number`,
    name: plain,
    which: (row) => (typeof row.number === "number" ? `#${row.number}` : null),
  },
  templates: { key: "id", read: louSql`r.name as name`, name: plain, which: none },
};

/**
 * A record that is part of another: a customer's number, their address, a comment on a
 * task. Its route names both, and it is named only as a part of the one the route names
 * with it. By the column that says whose it is.
 */
export const LOU_PART_OF: Readonly<Record<string, { readonly of: string; readonly by: string }>> = {
  contact_addresses: { of: "contacts", by: "contact_id" },
  contact_phones: { of: "contacts", by: "contact_id" },
  task_comments: { of: "tasks", by: "task_id" },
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

/** A time with every digit the database holds. Two texts in one second are two times. */
const exact = (column: LouQuery): LouQuery => louSql`coalesce(to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')`;

/** On the conversation `r`: the newest call, how many calls hold a voicemail, and when a text of the crew's last failed. */
const BESIDE_TEXTS: LouQuery = louSql`(${exact(louSql`(select max(k.created_at) from calls as k where k.conversation_id = r.id)`)} || ' ' || (select count(*) from calls as k where k.conversation_id = r.id and k.voicemail_seconds is not null)::text || ' ' || ${exact(louSql`r.last_outbound_failed_at`)})`;

/**
 * What has come in on the conversation `r`: its newest text or note, whoever wrote it,
 * and the calls, voicemails and failed texts. Read as the person, so what they may not
 * open is not counted.
 */
const CAME_IN: LouQuery = louSql`(${exact(louSql`(select max(m.created_at) from messages as m where m.conversation_id = r.id)`)} || ' ' || ${BESIDE_TEXTS})`;

/**
 * The same with only the texts and notes that the person pressing did not write: a
 * customer's, a colleague's, and what went out by itself. What a set of theirs wrote is
 * left out. With nobody named, everything counts.
 */
const fromOthers = (by: string | null): LouQuery =>
  by === null
    ? CAME_IN
    : louSql`(${exact(louSql`(select max(m.created_at) from messages as m where m.conversation_id = r.id and m.sent_by_user_id is distinct from ${by}::uuid)`)} || ' ' || ${BESIDE_TEXTS})`;

/** A press that takes in more than the card showed: which records, and what is read of each. */
export interface LouTakesIn {
  readonly table: string;
  /** Where the request names the records: one in its path, or a list in its body. */
  readonly param?: string;
  readonly list?: string;
  /** Only where the request sets this field of its body to this value. */
  readonly only?: { readonly field: string; readonly is: unknown };
  readonly read: LouQuery;
  /**
   * The part of it that no change the person's own press makes can move: what a customer,
   * a colleague, a caller or the carrier did. A set that wrote a note in the conversation
   * itself moves `read`, and is still stopped by this. Given who is pressing.
   */
  readonly outside: (by: string | null) => LouQuery;
}

/**
 * What a press takes in beyond the record it names, read into the card's mark and shown
 * nowhere. Marking a conversation as read covers every text in it at the moment of the
 * press, and says that a text which failed was seen. Moving it to the Trash or to spam
 * takes along whatever is in it by then. So what had come in when the card was made is
 * part of what the person was shown: a text, a call or a failure after the card moves the
 * mark, and the press finds the card changed and does nothing.
 */
export const LOU_TAKES_IN: Readonly<Record<string, LouTakesIn>> = {
  "POST /v1/conversations/:id/read": { table: "conversations", param: "id", read: CAME_IN, outside: fromOthers },
  "DELETE /v1/conversations/:id": { table: "conversations", param: "id", read: CAME_IN, outside: fromOthers },
  "POST /v1/conversations/delete": { table: "conversations", list: "ids", read: CAME_IN, outside: fromOthers },
  "PATCH /v1/conversations/:id": { table: "conversations", param: "id", only: { field: "is_spam", is: true }, read: CAME_IN, outside: fromOthers },
};

/** The records of which a proposal's press takes in more than its card showed, and how they are read. None for most. */
function takenIn(proposal: LouProposal): { readonly takes: LouTakesIn; readonly ids: readonly string[] } | null {
  const takes = own(LOU_TAKES_IN, proposal.op);
  if (takes === undefined) return null;
  const body: Record<string, unknown> = typeof proposal.body === "object" && proposal.body !== null ? (proposal.body as Record<string, unknown>) : {};
  if (takes.only !== undefined && body[takes.only.field] !== takes.only.is) return null;
  const inBody = takes.list === undefined ? [] : body[takes.list];
  const one = takes.param === undefined ? undefined : proposal.ids[takes.param];
  const ids = [...(one === undefined ? [] : [one]), ...(Array.isArray(inBody) ? inBody.filter((id): id is string => typeof id === "string") : [])];
  return { takes, ids };
}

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

/** Each part a proposal's path names, with the id of the record the path names it under. */
function partsOf(proposal: LouProposal): Map<string, string> {
  const whose = new Map<string, string>();
  const path = louPathTables(proposal.op);
  for (const [index, one] of path.entries()) {
    const under = path[index - 1];
    const part = one.table === null ? undefined : own(LOU_PART_OF, one.table);
    const id = proposal.ids[one.name];
    const parent = under === undefined ? undefined : proposal.ids[under.name];
    if (part === undefined || under === undefined || under.table !== part.of || id === undefined || parent === undefined) continue;
    whose.set(`${one.table} ${id}`, parent);
  }
  return whose;
}

/**
 * The entry of a list that a proposal's path names: an item of a task's checklist. It is no
 * row, so it is read in the list its record holds. Null where the path names none.
 */
function entryNamed(proposal: LouProposal): { readonly part: LouHeldPart; readonly holder: string; readonly id: string } | null {
  for (const one of louPathTables(proposal.op)) {
    const holder = one.held === null ? undefined : proposal.ids[one.held.under];
    const id = proposal.ids[one.name];
    if (one.held !== null && holder !== undefined && id !== undefined) return { part: one.held, holder, id };
  }
  return null;
}

/** Each set of ids with those of every other proposal, so that a table is read once. */
function gathered(all: readonly Map<string, Set<string>>[]): Map<string, Set<string>> {
  const whole = new Map<string, Set<string>>();
  for (const one of all) {
    for (const [table, ids] of one) whole.set(table, new Set([...(whole.get(table) ?? []), ...ids]));
  }
  return whole;
}

/** What was read for one card, with a mark of all of it. */
export interface LouSaw extends LouSeen {
  /**
   * A mark of everything the card was made from: what was read of each record it names, and
   * what the record it changes held. Read again later, the mark is the same exactly when all
   * of that is. It is made of what the database holds, so it is the same in either language,
   * and it says nothing of what it was made from.
   */
  readonly mark: string;
  /**
   * The id of every record whose words went into the card: the ones the request names, and the
   * ones those are called by, such as the customer of a conversation. For the server alone, to
   * tell whether a change it made itself is what moved the mark.
   */
  readonly from: ReadonlySet<string>;
  /**
   * For a press that takes in more than its card showed: what had come in from anybody but
   * the person pressing on each record it takes in, null for one that could not be read.
   * Null for every other press. For the server alone, to tell a set's own note from what
   * a customer or a colleague wrote.
   */
  readonly outside: readonly (string | null)[] | null;
  /**
   * For a change to one entry of a list a record holds: all that entry holds, with nothing
   * for an entry that is not there. Null for every other change. For the server alone, to
   * tell whether the entry is still what it was when a press began.
   */
  readonly part: { readonly entry: Readonly<Record<string, unknown>> | null } | null;
}

/**
 * A value as one text, whatever order its fields were read in. Only what the database hands
 * over as text, a number, yes or no, nothing, a list or a plain record. Anything else, a time
 * as an object for one, has no text of its own that tells two of them apart, so no mark is
 * made of it and nothing is written down.
 */
export function louStable(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((one) => louStable(one)).join(",")}]`;
  const made: unknown = typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (made !== Object.prototype && made !== null) throw new TypeError("lou: no mark can be made of this");
  const record = value as Record<string, unknown>;
  const fields = Object.keys(record).toSorted();
  return `{${fields.map((field) => `${JSON.stringify(field)}:${louStable(record[field])}`).join(",")}}`;
}

async function markOf(read: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(louStable(read)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface LouSeeing {
  readonly reader: LouReader;
  readonly showing: LouShowing;
  /** The workspace's currency, for an amount whose record names none. */
  readonly currency: string | null;
  /** Who is pressing, where somebody is. What they wrote themselves is not something that came in from others. */
  readonly by?: string;
}

/** Why a change that is only ever done to somebody else is not done to the one it names. */
export type LouNotToThem =
  /** Whose row it is could not be read, so they cannot be told from the person asking. */
  | "unreadable"
  /** It is the person asking or pressing. */
  | "ones_own"
  /** They have left already: it is not done twice. */
  | "already_left"
  /** It is never done to them, as the app itself refuses. */
  | "stays"
  /** It names that same person again for what cannot be theirs. */
  | "same_person"
  /** They hold it already for the whole of that time: a second one would add nothing. */
  | "holds_already";

/** What was found of a change that is not to be done to the one it names: why, which request, and the record that names them. */
export interface LouNotToThemFound<Why extends LouNotToThem = LouNotToThem> {
  readonly why: Why;
  readonly proposal: LouProposal;
  /** The record a card would call them by: their row on the team, or the person. Null where the request names none. */
  readonly who: string | null;
}

/**
 * Whether any of these is not to be done to the one it names, where it is only ever done
 * to somebody else: the first found, or null. Read as the person, one read for each such
 * change, before it is proposed and again before a press sends anything.
 */
export async function louNotToThem(proposals: readonly LouProposal[], reader: LouReader, by: string): Promise<LouNotToThemFound | null> {
  for (const proposal of proposals) {
    const never = own(LOU_NEVER_ONESELF, proposal.op);
    if (never === undefined) continue;
    const id = proposal.ids[never.param];
    const found = (why: LouNotToThem): LouNotToThemFound => ({ why, proposal, who: id ?? null });
    if (id === undefined) return found("unreadable");
    const rows = await reader.read(
      louSql`select r.${louName(never.user)}::text as lou_whose, (r.${louName(never.left)} is not null) as lou_left, r.${louName(never.stays.column)}::text as lou_stays from ${louName(never.table)} as r where r.id = ${id}::uuid limit 1`,
    );
    const [row] = rows;
    const whose = row?.lou_whose;
    if (row === undefined || typeof whose !== "string" || typeof row.lou_left !== "boolean" || typeof row.lou_stays !== "string") return found("unreadable");
    if (whose.toLowerCase() === by.toLowerCase()) return found("ones_own");
    if (row.lou_left) return found("already_left");
    if (row.lou_stays === never.stays.is) return found("stays");
    const held = { ...(isRecord(proposal.body) ? proposal.body : {}), ...(isRecord(proposal.query) ? proposal.query : {}) };
    const also = never.notAlso === undefined ? undefined : held[never.notAlso];
    if (typeof also === "string" && also.toLowerCase() === whose.toLowerCase()) return found("same_person");
  }
  return null;
}

/** What was found of a change that its record, as it stands, rules out: why, which request, and the record. */
export interface LouRuledOutFound {
  readonly why: LouRuledOut;
  readonly proposal: LouProposal;
  /** The record a card would call it by. Null where the request names none. */
  readonly what: string | null;
}

/**
 * Whether the record of any of these, as it stands, rules the change out or would make
 * something else of it than its card says: the first found, or null. Read as the person,
 * one read for each such change, before it is proposed and again before a press sends
 * anything. A record that cannot be read whole is not one the change is known to fit.
 */
export async function louRuledOut(proposals: readonly LouProposal[], reader: LouReader): Promise<LouRuledOutFound | null> {
  for (const proposal of proposals) {
    const only = own(LOU_ONLY_WHILE, proposal.op);
    if (only === undefined) continue;
    const id = proposal.ids[only.param];
    const found = (why: LouRuledOut): LouRuledOutFound => ({ why, proposal, what: id ?? null });
    if (id === undefined) return found("unclear_state");
    let list = louSql`r.id::text as lou_id`;
    for (const column of only.reads) list = louSql`${list}, r.${louName(column)}::text as ${louName(`lou_${column}`)}`;
    const [row] = await reader.read(louSql`select ${list} from ${louName(only.table)} as r where r.id = ${id}::uuid limit 1`);
    if (row === undefined) return found("unclear_state");
    const held: Record<string, string | null> = {};
    for (const column of only.reads) {
      const value = Object.hasOwn(row, `lou_${column}`) ? row[`lou_${column}`] : undefined;
      if (value !== null && typeof value !== "string") return found("unclear_state");
      held[column] = value;
    }
    const why = only.rules(held);
    if (why !== null) return found(why);
    if (only.twins !== undefined) {
      let same = louSql`o.id <> r.id`;
      // A time is told apart as a card shows it, to the minute: the app starts a shift at the second its button was pressed.
      for (const column of only.twins) {
        const [theirs, its] = [louSql`o.${louName(column)}`, louSql`r.${louName(column)}`];
        const timed = own(own(LOU_READABLE, only.table) ?? {}, column) === "time";
        same = timed ? louSql`${same} and ${toTheMinute(theirs)} is not distinct from ${toTheMinute(its)}` : louSql`${same} and ${theirs} is not distinct from ${its}`;
      }
      const [twin] = await reader.read(louSql`select exists (select 1 from ${louName(only.table)} as o where ${same}) as lou_twin from ${louName(only.table)} as r where r.id = ${id}::uuid limit 1`);
      // Gone since it was read a moment ago, or an answer that is neither yes nor no: not known to stand alone.
      if (typeof twin?.lou_twin !== "boolean") return found("unclear_state");
      if (twin.lou_twin) return found("there_twice");
    }
  }
  return null;
}

/** A time as every card shows one: its seconds left off. */
function toTheMinute(moment: LouQuery): LouQuery {
  return louSql`date_trunc('minute', ${moment})`;
}

/** A time written whole, as a route takes one. Anything else is not compared as a time. */
const WHOLE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u;

/**
 * Whether any of these gives somebody a stretch of time they hold already, from before its
 * start until after its end, told to the minute as a card shows it: the first found, or null. Read as the person, one read for each
 * such change, before it is proposed and again before a press sends anything. What cannot be
 * read is not known to be new.
 */
export async function louHeldAlready(proposals: readonly LouProposal[], reader: LouReader): Promise<LouNotToThemFound<"unreadable" | "holds_already"> | null> {
  for (const proposal of proposals) {
    const once = own(LOU_ONCE_ONLY, proposal.op);
    if (once === undefined) continue;
    const body = isRecord(proposal.body) ? proposal.body : {};
    const [who, first, last] = [body[once.who], body[once.first], body[once.last]];
    if (typeof who !== "string") return { why: "unreadable", proposal, who: null };
    if (typeof first !== "string" || typeof last !== "string" || !WHOLE_TIME.test(first) || !WHOLE_TIME.test(last)) return { why: "unreadable", proposal, who };
    const [row] = await reader.read(
      louSql`select exists (select 1 from ${louName(once.table)} as r where r.${louName(once.who)} = ${who}::uuid and r.${louName(once.all)} is null and ${toTheMinute(louSql`r.${louName(once.first)}`)} <= ${toTheMinute(louSql`${first}::timestamptz`)} and ${toTheMinute(louSql`r.${louName(once.last)}`)} >= ${toTheMinute(louSql`${last}::timestamptz`)}) as lou_holds`,
    );
    if (typeof row?.lou_holds !== "boolean") return { why: "unreadable", proposal, who };
    if (row.lou_holds) return { why: "holds_already", proposal, who };
  }
  return null;
}

/**
 * What the server read for each proposal's card, in the order given. Every read is the
 * person's own, so whatever they may not open is missing here and the card is not made.
 */
export async function louSee(proposals: readonly LouProposal[], seeing: LouSeeing): Promise<LouSaw[]> {
  const { reader, showing } = seeing;
  const said: Said = { showing, at: AT[showing.locale] };

  // What each changed record holds now, one read a table.
  const changes = proposals.map((proposal) => (LOU_CARD_NOT_YET.includes(proposal.op) ? null : changed(proposal)));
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

  // What a press would take in beyond its record, one read a table. Nothing read, for a record that is gone or
  // closed to this person, is not the same as a record with nothing in it.
  const taking = new Map<string, { ids: Set<string>; read: LouQuery; outside: LouQuery }>();
  for (const proposal of proposals) {
    const takes = takenIn(proposal);
    if (takes === null) continue;
    const of = taking.get(takes.takes.table) ?? { ids: new Set<string>(), read: takes.takes.read, outside: takes.takes.outside(seeing.by ?? null) };
    for (const id of takes.ids) of.ids.add(id);
    taking.set(takes.takes.table, of);
  }
  const taken = new Map<string, unknown>();
  const outside = new Map<string, string>();
  for (const [table, { ids, read: what, outside: theirs }] of taking) {
    if (ids.size === 0) continue;
    const rows = await reader.read(louSql`select r.id::text as lou_id, ${what} as lou_takes, ${theirs} as lou_outside from ${louName(table)} as r where r.id = any(${[...ids]}::uuid[])`);
    for (const row of rows) {
      if (typeof row.lou_id !== "string") continue;
      taken.set(`${table} ${row.lou_id}`, { at: row.lou_takes ?? null });
      if (typeof row.lou_outside === "string") outside.set(`${table} ${row.lou_id}`, row.lou_outside);
    }
  }

  // What every record named is called, one read a table.
  const named = proposals.map((proposal, index) => (LOU_CARD_NOT_YET.includes(proposal.op) ? new Map<string, Set<string>>() : namedBy(proposal, befores[index] ?? null)));
  const called = new Map<string, { called: LouCalled; part: string | null }>();
  const read = new Map<string, LouRow>();
  for (const [table, ids] of gathered(named)) {
    const calling = own(LOU_CALLED, table);
    if (calling === undefined) continue;
    const part = own(LOU_PART_OF, table);
    const whose = part === undefined ? louSql`null::text` : louSql`r.${louName(part.by)}::text`;
    const others = calling.from === undefined ? calling.read : louSql`${calling.read}, ${calling.from} as lou_from`;
    const columns = calling.crew === undefined ? others : louSql`${others}, ${calling.crew}::text as lou_crew`;
    const rows = await reader.read(
      louSql`select r.${louName(calling.key)}::text as lou_id, ${whose} as lou_part, ${columns} from ${louName(table)} as r where r.${louName(calling.key)} = any(${[...ids]}::uuid[])`,
    );
    for (const row of rows) {
      if (typeof row.lou_id === "string") read.set(`${table} ${row.lou_id}`, row);
      const name = oneLine(calling.name(row, said) ?? "");
      if (typeof row.lou_id !== "string" || name === "") continue;
      const which = oneLine(calling.which(row, said) ?? "");
      called.set(`${table} ${row.lou_id}`, {
        called: { name, which: which === "" ? null : which, quoted: calling.quoted === true && words(row.name) !== null },
        part: typeof row.lou_part === "string" ? row.lou_part : null,
      });
    }
  }

  // The list each entry named is in, as the person reads it now, one read a list.
  const entries = proposals.map((proposal) => (LOU_CARD_NOT_YET.includes(proposal.op) ? null : entryNamed(proposal)));
  const lists = new Map<string, unknown>();
  const listsWanted = new Map<string, { part: LouHeldPart; holders: Set<string> }>();
  for (const entry of entries) {
    if (entry === null) continue;
    const key = `${entry.part.table} ${entry.part.column}`;
    const of = listsWanted.get(key) ?? { part: entry.part, holders: new Set<string>() };
    of.holders.add(entry.holder);
    listsWanted.set(key, of);
  }
  for (const [key, { part, holders }] of listsWanted) {
    const rows = await reader.read(
      louSql`select r.id::text as lou_id, to_jsonb(r.${louName(part.column)})::text as lou_held from ${louName(part.table)} as r where r.id = any(${[...holders]}::uuid[])`,
    );
    for (const row of rows) {
      if (typeof row.lou_id !== "string" || typeof row.lou_held !== "string") continue;
      try {
        lists.set(`${key} ${row.lou_id}`, JSON.parse(row.lou_held) as unknown);
      } catch {
        // A list that cannot be read holds no entry to name.
      }
    }
  }

  // Somebody of the crew that reads like another has no name here: the card could not say which of them is meant.
  // The same for a record that is called by somebody of the crew.
  const byCrew = [...read].filter(([, row]) => typeof row.lou_crew === "string");
  if (byCrew.length > 0 || CREW_TABLES.some((table) => (gathered(named).get(table)?.size ?? 0) > 0)) {
    const unclear = await louUnclearCrew(reader, showing);
    for (const id of unclear) for (const table of CREW_TABLES) called.delete(`${table} ${id}`);
    for (const [key, row] of byCrew) if (unclear.has(String(row.lou_crew))) called.delete(key);
  }

  const seen = proposals.map(async (proposal, index): Promise<LouSaw> => {
    const names = new Map<string, LouCalled>();
    const from = new Set<string>();
    const whose = partsOf(proposal);
    // Each record named and what was read of it, in one order whatever order they were named in.
    const rows: [string, LouRow | null][] = [];
    for (const [table, ids] of named[index] ?? []) {
      for (const id of ids) {
        const row = read.get(`${table} ${id}`) ?? null;
        rows.push([`${table} ${id}`, row]);
        from.add(id.toLowerCase());
        for (const other of Array.isArray(row?.lou_from) ? row.lou_from : []) if (typeof other === "string") from.add(other.toLowerCase());
        const one = called.get(`${table} ${id}`);
        if (one === undefined) continue;
        // A part is named only as a part of the record its route names it under: a comment of another task has no name here.
        if (Object.hasOwn(LOU_PART_OF, table) && (one.part === null || one.part !== whose.get(`${table} ${id}`))) continue;
        names.set(id, one.called);
      }
    }
    // An entry is called by its own words as the list holds them, and all it holds is in the mark: ticked, reworded
    // or gone, the card is no longer what is there. Only a proposal that names one has this in its mark.
    const entry = entries[index] ?? null;
    let part: { part?: Readonly<Record<string, unknown>> | null } = {};
    if (entry !== null) {
      const held = louHeldEntries(lists.get(`${entry.part.table} ${entry.part.column} ${entry.holder}`), entry.part)?.filter((one) => one.id === entry.id) ?? [];
      const [found] = held.length === 1 ? held : [];
      const name = oneLine(found?.words ?? "");
      if (name !== "") names.set(entry.id, { name, which: null, quoted: true });
      part = { part: found?.entry ?? null };
    }
    const lookup: LouNames = { get: (id) => names.get(id) };
    const before = befores[index] ?? null;
    rows.sort(([one], [other]) => (one < other ? -1 : 1));
    // Only a press that takes something in has it in its mark: every other mark is made of what it was made of before.
    const takes = takenIn(proposal);
    const took = takes === null ? {} : { takes: takes.ids.map((id) => taken.get(`${takes.takes.table} ${id}`) ?? null) };
    const cameIn = takes === null ? null : takes.ids.map((id) => outside.get(`${takes.takes.table} ${id}`) ?? null);
    return { names: lookup, before, currency: seeing.currency, mark: await markOf({ op: proposal.op, ids: proposal.ids, rows, before, currency: seeing.currency, ...took, ...part }), from, outside: cameIn, part: entry === null ? null : { entry: part.part ?? null } };
  });
  return Promise.all(seen);
}
