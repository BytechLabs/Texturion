import type { SupabaseClient } from "@supabase/supabase-js";
import { Client, types } from "pg";

import { roleHasCapability } from "@loonext/shared";

import { resolveNumberAccess } from "../auth/number-access";
import type { MemberRole } from "../context";
import { databaseTrouble } from "../db-pressure";
import type { Env } from "../env";

/**
 * How Lou's lookups reach the database, and the only way they may.
 *
 * Every other read in this server skips row security, so the workspace is a
 * filter each query has to carry. Lou signs in to Postgres as `lou_reader`
 * (20270101100000_lou_reads_through_its_own_role) over a connection of its own:
 * read only, a listed set of tables and columns, and only the rows of the one
 * workspace named in the pass. A lookup that forgets the workspace still gets
 * one workspace back, and the role's own settings end a query after two seconds.
 *
 * The pass also names the phone numbers hidden from the person Lou is working
 * for (20270101110000_lou_reads_as_one_person), and the database leaves out
 * those numbers, their conversations and what hangs off them. So a lookup that
 * forgets who is asking still shows only what that person may see.
 *
 * The database checks the pass itself, against a key only it and this server
 * hold. Nothing here depends on who hosts the database.
 *
 * `companyId` comes from the member's sign-in (the membership the route
 * resolved). It must never come from a model, a tool argument or the request
 * body. The same goes for the text of a query: see {@link louSql}.
 */
export const LOU_READER_ROLE = "lou_reader";

/** How long one pass is good for. */
export const LOU_PASS_SECONDS = 90;

/**
 * How long one reader reads for. A reader belongs to one request: it holds what
 * was hidden from the person when the request began, so it is made again for
 * the next one and never kept for a chat. Shorter than a pass, so a reader
 * signs once.
 */
export const LOU_READER_SECONDS = 60;

/**
 * Tighter than the ten seconds the rest of the server allows, because the
 * database ends a lou_reader query at two. This only bounds the trip.
 */
export const LOU_READ_TIMEOUT_MS = 5000;

type Unavailable = "not_configured" | "database_busy" | "not_allowed";

/** Lou cannot read right now. The caller says so; nothing else is affected. */
export class LouUnavailableError extends Error {
  readonly reason: Unavailable;

  constructor(reason: Unavailable) {
    super(`Lou cannot read the database: ${reason}`);
    this.name = "LouUnavailableError";
    this.reason = reason;
  }
}

/**
 * A read the database refused or gave up on. `code` is Postgres's own five
 * characters (42501 not allowed, 57014 out of time), or "trip" when the answer
 * never came. The database's own error is not kept, here or as a cause: its
 * words can quote a row, and an error travels to logs and to a model.
 */
export class LouReadError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`Lou's read was refused: ${code}`);
    this.name = "LouReadError";
    this.code = code;
  }
}

/** Whether a read failed because Lou stepped back, not because it went wrong. */
export function louSteppedBack(error: { message?: string } | null | undefined): boolean {
  return error?.message?.includes("Lou cannot read the database: database_busy") === true;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Both settings or nothing. With either missing Lou has no way to read, which
 * is the safe failure: there is no fallback to the server's own connection.
 */
export function louReaderConfigured(env: Env): boolean {
  return Boolean(env.LOU_PASS_SIGNING_KEY && env.LOU_DB);
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCodePoint(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function signingKeyBytes(raw: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]{43,}$/.test(raw)) {
    throw new TypeError("LOU_PASS_SIGNING_KEY must be base64url of at least 32 bytes");
  }
  const binary = atob(raw.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.codePointAt(index) ?? 0;
  }
  return bytes;
}

const signingKeys = new WeakMap<Env, Promise<CryptoKey>>();

function signingKey(env: Env): Promise<CryptoKey> {
  const cached = signingKeys.get(env);
  if (cached) return cached;
  if (!env.LOU_PASS_SIGNING_KEY) throw new LouUnavailableError("not_configured");
  const loaded = crypto.subtle.importKey(
    "raw",
    signingKeyBytes(env.LOU_PASS_SIGNING_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  signingKeys.set(env, loaded);
  return loaded;
}

/**
 * A pass for one workspace and one person's view of it: a few bytes signed in
 * memory, in the form `public.lou_pass()` checks. It is not a user and not a
 * database connection.
 *
 * `hiddenNumberIds` has no default on purpose. An empty list says "nothing is
 * hidden from this person", and whoever writes it has to mean it.
 */
export async function louPass(
  env: Env,
  companyId: string,
  hiddenNumberIds: readonly string[],
  nowMs = Date.now(),
): Promise<string> {
  if (!UUID.test(companyId)) throw new Error("louPass needs a workspace id");
  if (!hiddenNumberIds.every((id) => UUID.test(id))) {
    throw new Error("louPass needs phone number ids");
  }
  const key = await signingKey(env);
  const claims = {
    c: companyId,
    h: [...hiddenNumberIds],
    exp: Math.floor(nowMs / 1000) + LOU_PASS_SECONDS,
  };
  const encoder = new TextEncoder();
  const body = `v1.${base64url(encoder.encode(JSON.stringify(claims)))}`;
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return `${body}.${base64url(new Uint8Array(signature))}`;
}

const WRITTEN_HERE = Symbol("written by this server");

/** One select, with its values kept apart from its text. Only {@link louSql} makes one. */
export interface LouQuery {
  readonly [WRITTEN_HERE]: "query";
  readonly text: string;
  readonly values: readonly unknown[];
}

/** A table or column name that has been checked and quoted. */
export interface LouName {
  readonly [WRITTEN_HERE]: "name";
  readonly quoted: string;
}

/**
 * A table or column name for {@link louSql}. Anything but lower-case letters,
 * digits and underscores is refused, so a name can never carry SQL.
 */
export function louName(name: string): LouName {
  if (!NAME.test(name)) throw new Error("louName needs a plain table or column name");
  return { [WRITTEN_HERE]: "name", quoted: `"${name}"` };
}

function written(part: unknown): "query" | "name" | undefined {
  if (typeof part !== "object" || part === null) return undefined;
  return (part as Partial<LouQuery | LouName>)[WRITTEN_HERE];
}

/**
 * The only way to write a query for Lou's reader.
 *
 *     louSql`select title from ${louName("tasks")} where status = ${status}`
 *
 * Whatever is put between the pieces travels as a value, never as text, so
 * something a model or a customer wrote cannot become part of the query. The
 * two exceptions are a name from {@link louName} and another `louSql` piece.
 * The pieces themselves are written in this server's source.
 */
export function louSql(strings: TemplateStringsArray, ...parts: readonly unknown[]): LouQuery {
  let text = strings[0] ?? "";
  const values: unknown[] = [];
  for (const [index, part] of parts.entries()) {
    const kind = written(part);
    if (kind === "name") {
      text += (part as LouName).quoted;
    } else if (kind === "query") {
      // The inner piece's values are numbered after the ones already taken.
      const inner = part as LouQuery;
      const offset = values.length;
      text += inner.text.replaceAll(/\$(\d+)/g, (_, n: string) => `$${Number(n) + offset}`);
      values.push(...inner.values);
    } else {
      values.push(part);
      text += `$${values.length}`;
    }
    text += strings[index + 1] ?? "";
  }
  return { [WRITTEN_HERE]: "query", text, values };
}

export type LouRow = Record<string, unknown>;

/** What reads for one person: every call is one short transaction under their pass. */
export interface LouReader {
  read(query: LouQuery): Promise<LouRow[]>;
}

/** Runs one select under one pass. The driver lives behind this, and tests swap it. */
export type LouTransaction = (
  connectionString: string,
  pass: string,
  query: LouQuery,
) => Promise<LouRow[]>;

function sqlState(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "trip";
}

/**
 * The select as it travels: with the signature of its pass as one more value.
 *
 * Two workspaces can ask the same question with the same values, and the pass
 * that tells them apart is set in a statement of its own. Anything between the
 * server and the database that remembers answers by a statement's text and
 * values would see one question. With the pass's signature among the values
 * there is no such thing as the same statement for two workspaces, two people
 * or two minutes. Remembering answers is switched off for Lou's connection as
 * well. This is the half that does not depend on a setting.
 */
export function louScoped(query: LouQuery, pass: string): { text: string; values: unknown[] } {
  const scope = pass.slice(pass.lastIndexOf(".") + 1);
  const place = `$${query.values.length + 1}`;
  const head = /^\s*with\s+(?:recursive\s+)?/i.exec(query.text)?.[0];
  const text = head
    ? `${head}lou_scope(pass) as (select ${place}::text), ${query.text.slice(head.length)}`
    : `with lou_scope(pass) as (select ${place}::text) ${query.text}`;
  return { text, values: [...query.values, scope] };
}

/** The database's number for the type of a day with no time of day. */
const DAY_TYPE = types.builtins.DATE;

/**
 * How a value of each type is read. A day with no time stays the day as written,
 * `2027-03-15`. The driver would make it midnight on the server's clock, which is the
 * evening before in a workspace to the west of it: a wrong day, shown to a person.
 */
const LOU_TYPES = {
  getTypeParser: ((oid: Parameters<typeof types.getTypeParser>[0], format?: "text" | "binary") =>
    oid === DAY_TYPE ? (value: string) => value : types.getTypeParser(oid, format)) as typeof types.getTypeParser,
};

/**
 * One connection, one read-only transaction, one select, and the connection
 * goes back. The pass is set for that transaction alone, so it cannot reach
 * whoever is handed the pooled connection next.
 */
export const louTransaction: LouTransaction = async (connectionString, pass, query) => {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: LOU_READ_TIMEOUT_MS,
    query_timeout: LOU_READ_TIMEOUT_MS,
  });
  // A dropped socket is reported here as well as to the query that was waiting.
  client.on("error", () => {});
  try {
    await client.connect();
    await client.query("begin transaction read only");
    await client.query("select set_config('lou.pass', $1, true)", [pass]);
    const scoped = louScoped(query, pass);
    const result = await client.query<LouRow>({ text: scoped.text, values: scoped.values, types: LOU_TYPES });
    await client.query("commit");
    return result.rows;
  } catch (error) {
    throw new LouReadError(sqlState(error));
  } finally {
    // Ending also ends an open transaction. Not awaited: a socket that will
    // not close must not hold the answer back.
    client.end().catch(() => {});
  }
};

/**
 * A reader fenced to `companyId` and to what one person may see there. Made per
 * Lou request, never kept across workspaces, people or requests: it stops
 * reading after {@link LOU_READER_SECONDS}. Most callers want
 * {@link louReaderFor}, which works out what is hidden.
 */
export function louReader(
  env: Env,
  companyId: string,
  hiddenNumberIds: readonly string[],
  transaction: LouTransaction = louTransaction,
): LouReader {
  const database = env.LOU_DB;
  if (!database || !env.LOU_PASS_SIGNING_KEY) throw new LouUnavailableError("not_configured");
  if (!UUID.test(companyId)) throw new Error("louReader needs a workspace id");
  if (!hiddenNumberIds.every((id) => UUID.test(id))) {
    throw new Error("louReader needs phone number ids");
  }
  const hidden = [...hiddenNumberIds];
  const until = Date.now() + LOU_READER_SECONDS * 1000;

  let pass: Promise<string> | undefined;

  return {
    async read(query) {
      if (written(query) !== "query") throw new Error("Lou reads only what louSql wrote");
      // One select. The role can do nothing else, and this says so sooner.
      if (!/^\s*(select|with)\s/i.test(query.text) || query.text.includes(";")) {
        throw new Error("Lou reads with one select");
      }
      // Lou steps back first: a request that has seen the database struggle
      // stops Lou's reads before anything else.
      if (databaseTrouble()) throw new LouUnavailableError("database_busy");

      // What was hidden when this reader was made may have changed since.
      if (Date.now() >= until) throw new LouUnavailableError("not_allowed");

      pass ??= louPass(env, companyId, hidden);
      return transaction(database.connectionString, await pass, query);
    },
  };
}

/**
 * The reader for one member: what they may see, and nothing they may not.
 *
 * `db` is the server's own client, used once to ask the app's own rule which numbers
 * are hidden from this member (#106). A role that may not read conversations at all
 * gets no reader: Lou has nothing to tell somebody the inbox is closed to.
 */
export async function louReaderFor(
  env: Env,
  db: SupabaseClient,
  member: { companyId: string; userId: string; role: MemberRole },
  transaction: LouTransaction = louTransaction,
): Promise<LouReader> {
  if (!louReaderConfigured(env)) throw new LouUnavailableError("not_configured");
  if (!roleHasCapability(member.role, "conversations.read")) {
    throw new LouUnavailableError("not_allowed");
  }
  const access = await resolveNumberAccess(db, member);
  return louReader(env, member.companyId, access.hiddenNumberIds ?? [], transaction);
}
