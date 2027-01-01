/**
 * What opsClient() in lib.mjs does, asked of Postgres itself. scripts/amazon/build.sh runs
 * a command beside the production database with this. As service_role, so what that role may
 * not do (rewriting audit_log) stays out of reach here too. The one exception is OWNERS below.
 */
import { execFileSync } from "node:child_process";

const NAME = /^[a-z_][a-z0-9_]*$/;
const COMPARES = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };

function name(text) {
  if (!NAME.test(text)) throw new Error(`${text} is not a plain name, and only those are asked for here`);
  return `"${text}"`;
}

/** Text as an SQL literal. Postgres gives it the type of the column or argument it meets. */
function literal(value) {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return `array[${value.map(literal).join(", ")}]`;
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  const escaped = text.replaceAll("\\", String.raw`\\`).replaceAll("'", "''");
  return `E'${escaped}'`;
}

/** One filter as PostgREST writes it: `eq.x`, `not.is.null`, `in.(a,b)`. */
function condition(column, filter) {
  if (filter.startsWith("not.")) return `not (${condition(column, filter.slice(4))})`;
  const dot = filter.indexOf(".");
  const [how, value] = [filter.slice(0, dot), filter.slice(dot + 1)];
  if (how === "is" && ["null", "true", "false"].includes(value)) return `${name(column)} is ${value}`;
  if (how === "in" && /^\(.+\)$/.test(value)) {
    return `${name(column)} in (${value.slice(1, -1).split(",").map(literal).join(", ")})`;
  }
  if (Object.hasOwn(COMPARES, how)) return `${name(column)} ${COMPARES[how]} ${literal(value)}`;
  throw new Error(`${column}=${filter} is a filter this can't ask`);
}

function conditions(filters) {
  const all = Object.entries(filters).map(([column, filter]) => condition(column, filter));
  return all.length === 0 ? "" : ` where ${all.join(" and ")}`;
}

function sorted(order) {
  if (order === undefined) return "";
  const parts = order.split(",").map((part) => {
    const [column, way = "asc"] = part.split(".");
    if (!["asc", "desc"].includes(way)) throw new Error(`${part} is an order this can't ask`);
    return `${name(column)} ${way}`;
  });
  return ` order by ${parts.join(", ")}`;
}

const page = (word, count) => (count === undefined ? "" : ` ${word} ${Math.trunc(Number(count))}`);
const columns = (row) => Object.keys(row).map(name).join(", ");
const required = (filters, what) => {
  if (Object.keys(filters ?? {}).length === 0) throw new Error(`refusing ${what} with no filter: it would reach every row`);
  return conditions(filters);
};

export const SQL = {
  select: (table, select, { order, limit, offset, ...filters } = {}) =>
    `select ${select === "*" ? "*" : select.split(",").map(name).join(", ")} from public.${name(table)}` +
    `${conditions(filters)}${sorted(order)}${page("limit", limit)}${page("offset", offset)}`,
  patch: (table, filters, row) =>
    `update public.${name(table)} set ${Object.entries(row)
      .map(([column, value]) => `${name(column)} = ${literal(value)}`)
      .join(", ")}${required(filters, "an update")} returning *`,
  insert: (table, row) =>
    `insert into public.${name(table)} (${columns(row)}) values (${Object.values(row).map(literal).join(", ")}) returning *`,
  remove: (table, filters) => `delete from public.${name(table)}${required(filters, "a delete")} returning *`,
  rpc: (fn, params = {}) =>
    `select * from public.${name(fn)}(${Object.entries(params)
      .map(([param, value]) => `${name(param)} => ${literal(value)}`)
      .join(", ")}) as answer`,
};

/**
 * The functions that are the owner's alone, where the server's role must not be enough:
 * putting back on a switch of ours for connected apps (D275). Everything else is asked as
 * service_role, and a name that is not here is never asked as the owner.
 */
export const OWNERS = Object.freeze(["app_switch_on", "support_staff_link", "support_staff_leaves", "support_portal_password"]);

function ask(sql, { asOwner = false } = {}) {
  const role = asOwner ? "" : "set role service_role;\n";
  const input = `${role}with asked as (${sql}) select coalesce(json_agg(asked), '[]') from asked;`;
  const out = execFileSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-1", "-f", "-"], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    maxBuffer: 1 << 26,
  });
  return JSON.parse(out);
}

export function databaseClient() {
  return {
    select: async (...asked) => ask(SQL.select(...asked)),
    patch: async (...asked) => ask(SQL.patch(...asked)),
    insert: async (...asked) => ask(SQL.insert(...asked)),
    remove: async (...asked) => ask(SQL.remove(...asked)),
    count: async (table, filters) => ask(SQL.select(table, "id", filters)).length,
    /** As PostgREST answers: a list where the function gives many, and a bare value where a row is one value. */
    rpc: async (fn, params) => {
      const [{ many }] = ask(`select proretset as many from pg_proc where oid = ${literal(`public.${fn}`)}::regproc`);
      const rows = ask(SQL.rpc(fn, params)).map((row) => (Object.hasOwn(row, "answer") ? row.answer : row));
      return many ? rows : (rows[0] ?? null);
    },
    /** One of OWNERS, asked as the database's owner. It answers with one value. */
    ownerRpc: async (fn, params) => {
      if (!OWNERS.includes(fn)) throw new Error(`${fn} is not asked as the database's owner`);
      const [row] = ask(SQL.rpc(fn, params), { asOwner: true });
      return row?.answer ?? null;
    },
  };
}
