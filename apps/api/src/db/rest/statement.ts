import { parseList, RestError } from "./grammar";
import type { Comparison, Condition, EmbedItem, Field, Order, SelectItem } from "./grammar";
import shape from "./shape.generated.json";

/** The most rows one read answers with, the same as `max_rows` in supabase/config.toml. */
export const MAX_ROWS = 1000;

interface ForeignKey {
  name: string;
  table: string;
  columns: string[];
  target: string;
  targetColumns: string[];
  one: boolean;
}

export interface FunctionShape {
  args: [name: string, type: string, optional: boolean][];
  set: boolean;
  /** False for one Postgres knows only reads. */
  saves: boolean;
  returns: "void" | "value" | "row";
  table: string | null;
}

const foreignKeys: ForeignKey[] = shape.foreignKeys;
const primaryKeys = new Map<string, string[]>(Object.entries(shape.primaryKeys));
const functions = new Map(
  Object.entries(shape.functions as unknown as Record<string, FunctionShape[]>),
);

export function mayFunctionSave(called: string): boolean {
  return functions.get(called)?.some(({ saves }) => saves) ?? false;
}

/** Every name goes through here, so none can be read as anything but a name. */
export function name(text: string): string {
  if (text.includes("\0")) throw new RestError(400, "PGRST100", "a name cannot hold a null byte");
  return `"${text.replaceAll('"', '""')}"`;
}

/** The values of one statement. Text never carries one: it carries its number. */
export class Values {
  readonly list: string[] = [];

  add(value: string): string {
    this.list.push(value);
    return `$${this.list.length}`;
  }
}

/** One table being read, with the filters and paging the request gave it. */
export interface Read {
  /** What to select from: a table, a function's result, or the rows a write returned. */
  source: string;
  /** The table's own name, which is what foreign keys are looked up by. */
  table: string | null;
  as: string;
  items: SelectItem[];
  where: Condition[];
  order: Order[];
  limit: number | null;
  offset: number;
  embeds: Map<EmbedItem, Read>;
}

const COMPARE = new Map([
  ["eq", "="],
  ["neq", "<>"],
  ["gt", ">"],
  ["gte", ">="],
  ["lt", "<"],
  ["lte", "<="],
  ["like", "LIKE"],
  ["ilike", "ILIKE"],
  ["match", "~"],
  ["imatch", "~*"],
  ["isdistinct", "IS DISTINCT FROM"],
  ["cs", "@>"],
  ["cd", "<@"],
  ["ov", "&&"],
]);

const IS = new Set(["null", "not_null", "true", "false", "unknown"]);

/** An array literal, with every value quoted so none can end it early. */
function arrayLiteral(values: string[]): string {
  const quoted = values.map(
    (value) => `"${value.replaceAll("\\", String.raw`\\`).replaceAll('"', String.raw`\"`)}"`,
  );
  return `{${quoted.join(",")}}`;
}

/** `conversations.is.null` asks whether the embed found anything. This is null when it didn't. */
function foundBy(read: Read, field: Field): string | undefined {
  if (field.path.length > 0) return undefined;
  for (const [item, inner] of read.embeds) {
    if ((item.alias ?? item.target) === field.column) {
      // Many rows arrive as one list, which is null when there were none.
      const { single } = relationship(read.table, item).toOne;
      return single ? name(inner.as) : `${name(inner.as)}.found`;
    }
  }
  return undefined;
}

/** Turns requests into statements. One per statement, because the values are numbered. */
export class Builder {
  readonly values = new Values();
  private aliases = 0;

  alias(prefix: string): string {
    this.aliases += 1;
    return `${prefix.slice(0, 40)}_${this.aliases}`;
  }

  private field(as: string, field: Field): string {
    if (field.path.length === 0) {
      return field.column === "*" ? `${name(as)}.*` : `${name(as)}.${name(field.column)}`;
    }
    const steps = field.path.map(({ arrow, key }) =>
      /^-?\d+$/u.test(key)
        ? `${arrow}${this.values.add(key)}::int`
        : `${arrow}${this.values.add(key)}::text`,
    );
    return `(to_jsonb(${name(as)}.${name(field.column)})${steps.join("")})`;
  }

  private compare(read: Read, condition: Comparison): string {
    const { field, negated, operator, value } = condition;
    const embed = foundBy(read, field);
    const text = this.comparison(
      embed ?? this.field(read.as, field),
      operator,
      value,
      embed !== undefined,
    );
    return negated ? `NOT ${text}` : text;
  }

  private comparison(left: string, operator: string, value: string, wholeRow: boolean): string {
    if (operator === "is") {
      const word = value.toLowerCase();
      if (!IS.has(word)) {
        throw new RestError(400, "PGRST100", `"failed to parse filter (is.${value})"`);
      }
      // A row whose columns are all null still counts as found.
      if (wholeRow) return `${left} IS ${word === "null" ? "NOT " : ""}DISTINCT FROM NULL`;
      return `${left} IS ${word.replace("_", " ").toUpperCase()}`;
    }
    if (operator === "in") {
      return `${left} = ANY (${this.values.add(arrayLiteral(parseList(value)))})`;
    }
    const symbol = COMPARE.get(operator);
    if (symbol === undefined) throw new RestError(400, "PGRST100", `unknown operator ${operator}`);
    const pattern = operator === "like" || operator === "ilike";
    return `${left} ${symbol} ${this.values.add(pattern ? value.replaceAll("*", "%") : value)}`;
  }

  condition(read: Read, condition: Condition): string {
    if (condition.kind === "compare") return this.compare(read, condition);
    const parts = condition.conditions.map((part) => this.condition(read, part));
    const text = `(${parts.join(condition.join === "and" ? " AND " : " OR ")})`;
    return condition.negated ? `NOT ${text}` : text;
  }

  /** What follows WHERE, or nothing. */
  where(read: Read, joined: string[] = []): string {
    const parts = [...joined, ...read.where.map((condition) => this.condition(read, condition))];
    return parts.length === 0 ? "" : ` WHERE ${parts.join(" AND ")}`;
  }

  private order(read: Read): string {
    if (read.order.length === 0) return "";
    const parts = read.order.map(({ field, direction, nulls }) =>
      [
        this.field(read.as, field),
        direction === null ? undefined : { ".asc": "ASC", ".desc": "DESC" }[direction],
        nulls === null
          ? undefined
          : { ".nullsfirst": "NULLS FIRST", ".nullslast": "NULLS LAST" }[nulls],
      ]
        .filter(Boolean)
        .join(" "),
    );
    return ` ORDER BY ${parts.join(", ")}`;
  }

  /** The columns and joins of a read, embeds and all. */
  private shapeOf(read: Read): { columns: string; joins: string } {
    const columns: string[] = [];
    const joins: string[] = [];
    for (const item of read.items) {
      if (item.kind === "embed") {
        const inner = read.embeds.get(item);
        if (inner === undefined) throw new Error("an embed was not planned");
        const { column, join } = this.embed(read, item, inner);
        joins.push(join);
        if (column !== null) columns.push(column);
      } else {
        const text = this.field(read.as, item.field);
        const last = item.field.path.findLast(({ key }) => !/^-?\d+$/u.test(key))?.key;
        const label =
          item.alias ?? (item.field.path.length > 0 ? (last ?? item.field.column) : null);
        const cast = item.cast === null ? text : `CAST(${text} AS ${name(item.cast)})`;
        const shown = label ?? (item.cast === null ? null : item.field.column);
        columns.push(shown === null ? cast : `${cast} AS ${name(shown)}`);
      }
    }
    // A row with no columns can't be told from no row at all.
    return { columns: columns.join(", ") || "true AS found", joins: joins.join("") };
  }

  /** The whole SELECT for a read. `limited` adds paging. */
  select(read: Read, limited = true, joined: string[] = []): string {
    const { columns, joins } = this.shapeOf(read);
    const from = `${read.source} AS ${name(read.as)}${joins}`;
    const page = limited ? `${this.order(read)}${paging(read)}` : "";
    return `SELECT ${columns} FROM ${from}${this.where(read, joined)}${page}`;
  }

  private embed(
    parent: Read,
    item: EmbedItem,
    read: Read,
  ): { column: string | null; join: string } {
    const { key, toOne } = relationship(parent.table, item);
    const [mine, theirs] =
      key.table === parent.table && toOne.fromParent
        ? [key.columns, key.targetColumns]
        : [key.targetColumns, key.columns];
    const joined = mine.map(
      (column, index) =>
        `${name(read.as)}.${name(theirs[index] ?? "")} = ${name(parent.as)}.${name(column)}`,
    );
    const label = name(item.alias ?? item.target);
    const lateral = name(read.as);
    const inner = this.select(read, true, joined);
    const kind = item.inner ? "INNER" : "LEFT";
    if (toOne.single) {
      return {
        column: item.items.length === 0 ? null : `row_to_json(${lateral}.*) AS ${label}`,
        join: ` ${kind} JOIN LATERAL (${inner}) AS ${lateral} ON TRUE`,
      };
    }
    const rows = name(this.alias("rows"));
    return {
      column: item.items.length === 0 ? null : `COALESCE(${lateral}.found, '[]') AS ${label}`,
      join:
        ` ${kind} JOIN LATERAL (SELECT json_agg(${rows}) AS found FROM (${inner}) AS ${rows})` +
        ` AS ${lateral} ON ${item.inner ? `${lateral}.found IS NOT NULL` : "TRUE"}`,
    };
  }
}

function paging(read: Read): string {
  const limit = read.limit === null ? "" : ` LIMIT ${read.limit}`;
  return read.offset === 0 ? limit : `${limit} OFFSET ${read.offset}`;
}

interface Relationship {
  key: ForeignKey;
  toOne: { single: boolean; fromParent: boolean };
}

/** The one foreign key between two tables that a request's words can mean. */
function relationship(parent: string | null, item: EmbedItem): Relationship {
  const { target, hint } = item;
  const found: Relationship[] = [];
  const hinted = (key: ForeignKey): boolean =>
    hint === null ||
    hint === key.name ||
    (key.columns.length === 1 && (hint === key.columns[0] || hint === key.targetColumns[0]));
  for (const key of foreignKeys) {
    const named = target === key.name || (key.columns.length === 1 && target === key.columns[0]);
    if (key.table === parent && (key.target === target || named) && hinted(key)) {
      found.push({ key, toOne: { single: true, fromParent: true } });
    }
    if (key.target === parent && (key.table === target || target === key.name) && hinted(key)) {
      found.push({ key, toOne: { single: key.one, fromParent: false } });
    }
  }
  const [only, ...others] = found;
  if (only === undefined) {
    throw new RestError(
      400,
      "PGRST200",
      `Could not find a relationship between '${parent}' and '${target}' in the schema cache`,
    );
  }
  if (others.length > 0) {
    throw new RestError(
      300,
      "PGRST201",
      `Could not embed because more than one relationship was found for '${parent}' and '${target}'`,
    );
  }
  return only;
}

/** The table an embed reads, worked out before its filters are placed. */
export function embeddedTable(parent: string | null, item: EmbedItem): string {
  const { key, toOne } = relationship(parent, item);
  return toOne.fromParent ? key.target : key.table;
}

export function primaryKey(table: string): string[] {
  return primaryKeys.get(table) ?? [];
}

/** The version of a function that takes exactly the arguments given. */
export function chooseFunction(called: string, given: string[]): FunctionShape {
  const signature = `public.${called}(${given.join(", ")})`;
  const fits = (functions.get(called) ?? []).filter(({ args }) => {
    const known = new Set(args.map(([arg]) => arg));
    return (
      given.every((arg) => known.has(arg)) &&
      args.every(([arg, , optional]) => optional || given.includes(arg))
    );
  });
  const [only, ...others] = fits;
  if (only === undefined) {
    throw new RestError(
      404,
      "PGRST202",
      `Could not find the function ${signature} in the schema cache`,
    );
  }
  if (others.length > 0) {
    throw new RestError(300, "PGRST203", `Could not choose the best candidate for ${signature}`);
  }
  return only;
}
