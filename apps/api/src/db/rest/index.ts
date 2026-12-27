import {
  parseComparison,
  parseCount,
  parseField,
  parseLogic,
  parseOrder,
  parseSelect,
  RestError,
} from "./grammar";
import type { EmbedItem, SelectItem } from "./grammar";
import {
  Builder,
  chooseFunction,
  embeddedTable,
  MAX_ROWS,
  mayFunctionSave,
  name,
  primaryKey,
} from "./statement";
import type { FunctionShape, Read } from "./statement";

/**
 * Answers the requests supabase-js writes by asking Postgres directly.
 *
 * The server's queries are all written against supabase-js, which turns each
 * into an HTTP request for PostgREST. This reads the same request, runs one
 * statement for it, and gives the same answer, so a query reads the same
 * whichever one is behind it. scripts/compare-db-answers.mjs holds the two side
 * by side.
 *
 * One request is one statement, which Postgres runs whole or not at all.
 */

/** One row of text columns, or a Postgres error thrown with its SQLSTATE in `code`. */
export type RunStatement = (
  text: string,
  values: (string | null)[],
) => Promise<Record<string, string | null> | undefined>;

const PREFIX = "/rest/v1/";
const OBJECT = "application/vnd.pgrst.object+json";
/** Leads the error a write raises on purpose, to undo itself. */
const NOT_ONE = "PGRST116:";
/** One row was asked for. How many came back, or were written when that is not one. */
const UNLESS_ONE = `
  CASE WHEN count(*) = 1 AND (SELECT count(*) FROM written) = 1
         OR NOT EXISTS (SELECT FROM written)
       THEN coalesce(json_agg(answer), '[]')::text
       ELSE ('${NOT_ONE}' || CASE WHEN count(*) = 1 THEN (SELECT count(*) FROM written)
                                  ELSE count(*) END)::int::text END`;

interface Request {
  method: string;
  target: string;
  params: [string, string][];
  prefer: Set<string>;
  object: boolean;
  body: string | null;
}

function readRequest(url: URL, init: RequestInit): Request {
  const headers = new Headers(init.headers);
  const { body } = init;
  if (body !== null && body !== undefined && typeof body !== "string") {
    throw new RestError(400, "PGRST102", "only JSON text can be sent to the database");
  }
  return {
    method: init.method ?? "GET",
    target: decodeURIComponent(url.pathname.slice(PREFIX.length)),
    params: [...url.searchParams],
    prefer: new Set((headers.get("prefer") ?? "").split(",").map((part) => part.trim())),
    object: (headers.get("accept") ?? "").includes(OBJECT),
    body: body ?? null,
  };
}

function plan(
  builder: Builder,
  table: string | null,
  source: string,
  items: SelectItem[],
  as: string,
): Read {
  const embeds = new Map<EmbedItem, Read>();
  for (const item of items) {
    if (item.kind === "embed") {
      const inner = embeddedTable(table, item);
      embeds.set(
        item,
        plan(builder, inner, `public.${name(inner)}`, item.items, builder.alias(inner)),
      );
    }
  }
  return { source, table, as, items, where: [], order: [], limit: null, offset: 0, embeds };
}

/** Words in a request's address that are not a filter on a column. */
const NOT_FILTERS = new Set(["select", "columns", "on_conflict"]);

/** Hands each filter, order and limit to the table it names. */
function place(read: Read, params: [string, string][]): void {
  for (const [key, value] of params) {
    if (!NOT_FILTERS.has(key)) {
      let at = read;
      let rest = key;
      for (;;) {
        const dot = rest.indexOf(".");
        const next = dot === -1 ? undefined : embedNamed(at, rest.slice(0, dot));
        if (next === undefined) break;
        at = next;
        rest = rest.slice(dot + 1);
      }
      placeOne(at, rest, value);
    }
  }
}

function embedNamed(read: Read, called: string): Read | undefined {
  for (const [item, inner] of read.embeds) {
    if ((item.alias ?? item.target) === called) return inner;
  }
  for (const [item, inner] of read.embeds) if (item.target === called) return inner;
  return undefined;
}

function placeOne(read: Read, key: string, value: string): void {
  if (key === "order") read.order = parseOrder(value);
  else if (key === "limit") read.limit = parseCount(key, value);
  else if (key === "offset") read.offset = parseCount(key, value);
  else if (/^(?:not\.)?(?:and|or)$/u.test(key)) {
    read.where.push(parseLogic(key.endsWith("and") ? "and" : "or", key.startsWith("not."), value));
  } else {
    read.where.push(parseComparison(parseField(key), value));
  }
}

function capRows(read: Read): void {
  read.limit = Math.min(read.limit ?? MAX_ROWS, MAX_ROWS);
  for (const inner of read.embeds.values()) capRows(inner);
}

/** The columns a write sets: the ones named, or the ones its first row has. */
function writtenColumns(request: Request): string[] {
  const named = request.params.find(([key]) => key === "columns")?.[1];
  if (named !== undefined) return named.split(",").map((column) => column.replaceAll('"', ""));
  const body: unknown = JSON.parse(request.body ?? "{}");
  const rows = (Array.isArray(body) ? body : [body]) as Record<string, unknown>[];
  const columns = Object.keys(rows[0] ?? {});
  const same = rows.every((row) => {
    const keys = Object.keys(row);
    return keys.length === columns.length && keys.every((key) => columns.includes(key));
  });
  if (!same) throw new RestError(400, "PGRST102", "All object keys must match");
  return columns;
}

function insertStatement(builder: Builder, request: Request): string {
  const table = `public.${name(request.target)}`;
  const columns = writtenColumns(request);
  if (columns.length === 0) {
    // Nothing to write, or one row of nothing but defaults.
    return Array.isArray(JSON.parse(request.body ?? "{}"))
      ? `SELECT * FROM ${table} WHERE false`
      : `INSERT INTO ${table} DEFAULT VALUES${onConflict(request, columns)} RETURNING *`;
  }
  const list = columns.map((column) => name(column)).join(", ");
  const body = request.body ?? "{}";
  const rows = body.trimStart().startsWith("[") ? body : `[${body}]`;
  const from = `json_populate_recordset(null::${table}, ${builder.values.add(rows)}::json)`;
  const into = `INSERT INTO ${table} (${list}) SELECT ${list} FROM ${from}`;
  return `${into}${onConflict(request, columns)} RETURNING *`;
}

function onConflict(request: Request, columns: string[]): string {
  const merge = request.prefer.has("resolution=merge-duplicates");
  if (!merge && !request.prefer.has("resolution=ignore-duplicates")) return "";
  const named = request.params.find(([key]) => key === "on_conflict")?.[1];
  const keys = named?.split(",") ?? primaryKey(request.target);
  if (keys.length === 0) return "";
  const target = ` ON CONFLICT (${keys.map((key) => name(key.trim())).join(", ")})`;
  if (!merge || columns.length === 0) return `${target} DO NOTHING`;
  const sets = columns.map((column) => `${name(column)} = EXCLUDED.${name(column)}`);
  return `${target} DO UPDATE SET ${sets.join(", ")}`;
}

/** An UPDATE or DELETE. Its filters choose the rows, so they leave the read. */
function changeStatement(builder: Builder, request: Request, read: Read): string {
  const table = `public.${name(request.target)}`;
  const as = name(read.as);
  // Without a filter it would reach every workspace.
  if (read.where.length === 0) {
    throw new RestError(400, "21000", `${request.method} requires a WHERE clause`);
  }
  if (request.method === "DELETE") {
    return `DELETE FROM ${table} AS ${as}${builder.where(read)} RETURNING ${as}.*`;
  }
  const columns = writtenColumns(request);
  if (columns.length === 0) return `SELECT * FROM ${table} WHERE false`;
  const values = name(builder.alias("written"));
  const body = `json_populate_record(null::${table}, ${builder.values.add(request.body ?? "{}")}::json)`;
  const sets = columns.map((column) => `${name(column)} = ${values}.${name(column)}`);
  return (
    `UPDATE ${table} AS ${as} SET ${sets.join(", ")} FROM ${body} AS ${values}` +
    `${builder.where(read)} RETURNING ${as}.*`
  );
}

const PAGE = `SELECT coalesce(json_agg(answer), '[]')::text AS body, count(*)::text AS page`;

function tableStatement(builder: Builder, request: Request): string {
  const items = parseSelect(request.params.find(([key]) => key === "select")?.[1] ?? "*");
  const read = plan(
    builder,
    request.target,
    `public.${name(request.target)}`,
    items,
    request.target,
  );
  place(read, request.params);
  if (request.method === "GET" || request.method === "HEAD") {
    capRows(read);
    const total = request.prefer.has("count=exact")
      ? `, (SELECT count(*) FROM (${builder.select(read, false)}) AS every)::text AS total`
      : "";
    return `${PAGE}${total} FROM (${builder.select(read)}) AS answer`;
  }
  const write =
    request.method === "POST"
      ? insertStatement(builder, request)
      : changeStatement(builder, request, read);
  if (!request.prefer.has("return=representation")) {
    return `WITH written AS (${write}) SELECT count(*)::text AS page FROM written`;
  }
  // The write has picked its rows. Only what filters an embed still applies.
  const returned = { ...read, source: "written", where: read.where.filter(needsEmbed(read)) };
  const body = request.object
    ? `SELECT ${UNLESS_ONE} AS body, count(*)::text AS page`
    : PAGE;
  return `WITH written AS (${write}) ${body} FROM (${builder.select(returned)}) AS answer`;
}

/** Whether a filter asks about an embed, which only the read has. */
function needsEmbed(read: Read): (condition: Read["where"][number]) => boolean {
  return (condition) =>
    condition.kind === "compare" && embedNamed(read, condition.field.column) !== undefined;
}

function functionStatement(
  builder: Builder,
  request: Request,
): { text: string; found: FunctionShape } {
  if (request.method !== "POST") {
    throw new RestError(405, "PGRST101", "Functions are only called with POST");
  }
  const called = request.target.slice("rpc/".length);
  const given: Record<string, unknown> = JSON.parse(request.body ?? "{}");
  const names = Object.keys(given);
  const found = chooseFunction(called, names);
  const types = new Map(found.args.map(([arg, type]) => [arg, type]));
  const callee = `public.${name(called)}`;
  let call = `${callee}()`;
  let args = "";
  if (names.length > 0) {
    const typed = names.map((arg) => `${name(arg)} ${types.get(arg)}`).join(", ");
    call = `${callee}(${names.map((arg) => `${name(arg)} := given.${name(arg)}`).join(", ")})`;
    args = `json_to_record(${builder.values.add(request.body ?? "{}")}::json) AS given(${typed})`;
  }
  if (found.returns === "void") {
    return { found, text: `SELECT ${call}::text AS done${args && ` FROM ${args}`}` };
  }
  const lateral = args && `${args}, LATERAL `;
  if (found.returns === "value") {
    const rows = `SELECT value FROM ${lateral}${call} AS result(value)`;
    const body = found.set ? "coalesce(json_agg(value), '[]')" : "(json_agg(value) -> 0)";
    const page = found.set ? ` LIMIT ${MAX_ROWS}` : "";
    return {
      found,
      text: `SELECT ${body}::text AS body, count(*)::text AS page FROM (${rows}${page}) AS answer`,
    };
  }
  const items = parseSelect(request.params.find(([key]) => key === "select")?.[1] ?? "*");
  const read = plan(builder, found.table, "result", items, called);
  place(read, request.params);
  capRows(read);
  const total = request.prefer.has("count=exact")
    ? `, (SELECT count(*) FROM (${builder.select(read, false)}) AS every)::text AS total`
    : "";
  const result = `WITH result AS (SELECT result.* FROM ${lateral}${call} AS result)`;
  return { found, text: `${result} ${PAGE}${total} FROM (${builder.select(read)}) AS answer` };
}

function answer(
  status: number,
  body: string | null,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

/** The first row of a body that is a list of them. */
function onlyRow(body: string): string {
  return JSON.stringify((JSON.parse(body) as unknown[])[0]);
}

function notOneRow(rows: string): RestError {
  return new RestError(406, "PGRST116", "Cannot coerce the result to a single JSON object", {
    details: `The result contains ${rows} rows`,
  });
}

function rangeOf(request: Request, page: number, total: string | null | undefined): string {
  const offset = Number(request.params.find(([key]) => key === "offset")?.[1] ?? 0);
  const span = page === 0 ? "*" : `${offset}-${offset + page - 1}`;
  return `${span}/${total ?? "*"}`;
}

function answerTable(request: Request, row: Record<string, string | null>): Response {
  const page = Number(row.page ?? 0);
  const body = row.body ?? "[]";
  const reads = request.method === "GET" || request.method === "HEAD";
  if (!reads && !request.prefer.has("return=representation")) {
    const total = request.prefer.has("count=exact") ? String(page) : "*";
    return answer(request.method === "POST" ? 201 : 204, null, { "content-range": `*/${total}` });
  }
  if (request.object && page !== 1) throw notOneRow(String(page));
  const shown = request.object ? onlyRow(body) : body;
  const read = partial(page, row.total) ? 206 : 200;
  const status = request.method === "POST" ? 201 : read;
  return answer(status, request.method === "HEAD" ? null : shown, {
    "content-range": rangeOf(request, page, row.total),
  });
}

function partial(page: number, total: string | null | undefined): boolean {
  return total !== null && total !== undefined && page < Number(total);
}

function answerFunction(
  request: Request,
  found: FunctionShape,
  row: Record<string, string | null>,
): Response {
  if (found.returns === "void") return answer(204, null);
  const body = row.body ?? "null";
  const page = Number(row.page ?? 0);
  if (found.returns === "value" || (found.set && !request.object)) {
    return answer(200, body, { "content-range": rangeOf(request, page, row.total) });
  }
  if (page !== 1) throw notOneRow(String(page));
  return answer(200, onlyRow(body));
}

/** The status PostgREST gives a Postgres error, by its SQLSTATE. */
function statusOf(code: string): number {
  const exact = new Map([
    ["23503", 409],
    ["23505", 409],
    ["25006", 405],
    ["21000", 500],
    ["22023", 400],
    ["42501", 403],
    ["42883", 404],
    ["42P01", 404],
    ["42P17", 500],
    ["53400", 500],
    // Hyperdrive's own: it could not get through to the database.
    ["58000", 503],
    ["57P01", 503],
    ["P0001", 400],
    ["XX000", 500],
  ]).get(code);
  if (exact !== undefined) return exact;
  const classes = new Map([
    ["08", 503],
    ["09", 500],
    ["0L", 403],
    ["0P", 403],
    ["25", 500],
    ["28", 403],
    ["2D", 500],
    ["38", 500],
    ["39", 500],
    ["3B", 500],
    ["40", 500],
    ["53", 503],
    ["54", 500],
    ["55", 500],
    ["57", 500],
    ["58", 500],
    ["F0", 500],
    ["HV", 500],
    ["P0", 500],
    ["XX", 500],
  ]);
  return classes.get(code.slice(0, 2)) ?? 400;
}

interface PostgresError {
  code: string;
  message: string;
  detail?: string;
  hint?: string;
}

function isPostgresError(error: unknown): error is PostgresError {
  // A broken connection has a code too, such as EPIPE, but no severity.
  const { code, severity } = (error ?? {}) as { code?: unknown; severity?: unknown };
  return typeof code === "string" && /^[0-9A-Z]{5}$/u.test(code) && severity !== undefined;
}

function refuse(error: unknown): Response {
  if (isPostgresError(error)) {
    const { code, message, detail, hint } = error;
    const undone = new RegExp(`${NOT_ONE}(\\d+)`, "u").exec(message)?.[1];
    if (code === "22P02" && undone !== undefined) return refuse(notOneRow(undone));
    return answer(
      statusOf(code),
      JSON.stringify({ code, message, details: detail ?? null, hint: hint ?? null }),
    );
  }
  if (error instanceof RestError) {
    const { code, message, details, hint, status } = error;
    return answer(status, JSON.stringify({ code, message, details, hint }));
  }
  throw error;
}

export function isRestRequest(url: URL): boolean {
  return url.pathname.startsWith(PREFIX);
}

/** Every signed-in request asks this, and nobody watches the visit it may note down. */
const ASKED_EVERY_TIME = "rpc/api_authorize_request";

/** Whether a request can change something that people see change. */
export function maySave(url: URL, init: RequestInit): boolean {
  if (["GET", "HEAD"].includes(init.method ?? "GET")) return false;
  const target = decodeURIComponent(url.pathname.slice(PREFIX.length));
  if (target === ASKED_EVERY_TIME) return false;
  return !target.startsWith("rpc/") || mayFunctionSave(target.slice("rpc/".length));
}

/** Answer one request. Anything but a refusal from the database is thrown. */
export async function answerFromDatabase(
  url: URL,
  init: RequestInit,
  run: RunStatement,
): Promise<Response> {
  try {
    const request = readRequest(url, init);
    const builder = new Builder();
    if (request.target.startsWith("rpc/")) {
      const { text, found } = functionStatement(builder, request);
      return answerFunction(request, found, (await run(text, builder.values.list)) ?? {});
    }
    const text = tableStatement(builder, request);
    return answerTable(request, (await run(text, builder.values.list)) ?? {});
  } catch (error) {
    return refuse(error);
  }
}
