/**
 * The request grammar supabase-js writes: `select`, filters, `or`, `order` and
 * the headers. Only what the server's own calls use is understood, and anything
 * else is refused by name rather than guessed at.
 */

/** A refusal with the code, status and shape the client library expects. */
export class RestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: string | null;
  readonly hint: string | null;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { details?: string; hint?: string } = {},
  ) {
    super(message);
    this.name = "RestError";
    this.status = status;
    this.code = code;
    this.details = extra.details ?? null;
    this.hint = extra.hint ?? null;
  }
}

/** A column, with the path into it when it holds JSON. */
export interface Field {
  column: string;
  path: { arrow: "->" | "->>"; key: string }[];
}

export interface ColumnItem {
  kind: "column";
  field: Field;
  alias: string | null;
  cast: string | null;
}

export interface EmbedItem {
  kind: "embed";
  target: string;
  alias: string | null;
  hint: string | null;
  inner: boolean;
  items: SelectItem[];
}

export type SelectItem = ColumnItem | EmbedItem;

export interface Comparison {
  kind: "compare";
  field: Field;
  negated: boolean;
  operator: string;
  value: string;
}

export interface Logic {
  kind: "logic";
  negated: boolean;
  join: "and" | "or";
  conditions: Condition[];
}

export type Condition = Comparison | Logic;

export interface Order {
  field: Field;
  direction: ".asc" | ".desc" | null;
  nulls: ".nullsfirst" | ".nullslast" | null;
}

function unreadable(what: string, text: string): RestError {
  return new RestError(400, "PGRST100", `"failed to parse ${what} (${text})"`);
}

/** Reads one text from left to right. */
class Reader {
  private at = 0;
  private readonly text: string;
  private readonly what: string;

  constructor(text: string, what: string) {
    this.text = text;
    this.what = what;
  }

  fail(): RestError {
    return unreadable(this.what, this.text);
  }

  get done(): boolean {
    return this.at >= this.text.length;
  }

  peek(): string {
    return this.text.charAt(this.at);
  }

  take(token: string): boolean {
    if (!this.text.startsWith(token, this.at)) return false;
    this.at += token.length;
    return true;
  }

  expect(token: string): void {
    if (!this.take(token)) throw this.fail();
  }

  /** The first of these that comes next, if one does. */
  oneOf<T extends string>(tokens: T[]): T | null {
    return tokens.find((token) => this.take(token)) ?? null;
  }

  match(pattern: RegExp): string | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text);
    if (found === null) return null;
    this.at = pattern.lastIndex;
    return found[0];
  }

  rest(): string {
    const remaining = this.text.slice(this.at);
    this.at = this.text.length;
    return remaining;
  }

  /** A name, quoted when it holds a character with a meaning of its own. */
  name(): string {
    if (this.peek() === '"') return this.quoted();
    const name = this.match(/[\p{L}\p{N}_$ ]+/uy)?.trim();
    if (!name) throw this.fail();
    return name;
  }

  quoted(): string {
    this.expect('"');
    let value = "";
    for (;;) {
      if (this.done) throw this.fail();
      const char = this.peek();
      this.at += 1;
      if (char === '"') return value;
      if (char === "\\") {
        value += this.peek();
        this.at += 1;
      } else {
        value += char;
      }
    }
  }
}

function readField(reader: Reader): Field {
  const field: Field = { column: reader.name(), path: [] };
  for (;;) {
    const arrow = reader.oneOf(["->>", "->"]);
    if (arrow === null) return field;
    const key = reader.peek() === '"' ? reader.quoted() : reader.match(/-?[\p{L}\p{N}_$ ]+/uy);
    if (!key) throw reader.fail();
    field.path.push({ arrow, key });
  }
}

function readItems(reader: Reader): SelectItem[] {
  const items: SelectItem[] = [];
  if (reader.done || reader.peek() === ")") return items;
  do items.push(readItem(reader));
  while (reader.take(","));
  return items;
}

function readItem(reader: Reader): SelectItem {
  if (reader.take("*")) {
    return { kind: "column", field: { column: "*", path: [] }, alias: null, cast: null };
  }
  let field = readField(reader);
  let alias: string | null = null;
  // One colon names the item. Two are a cast.
  if (field.path.length === 0 && reader.match(/:(?!:)/y) !== null) {
    alias = field.column;
    field = readField(reader);
  }
  let hint: string | null = null;
  let inner = false;
  while (reader.take("!")) {
    const word = reader.name();
    if (word === "inner") inner = true;
    else if (word !== "left") hint = word;
  }
  if (reader.take("(")) {
    if (field.path.length > 0) throw reader.fail();
    const items = readItems(reader);
    reader.expect(")");
    return { kind: "embed", target: field.column, alias, hint, inner, items };
  }
  if (hint !== null || inner) throw reader.fail();
  const cast = reader.take("::") ? reader.match(/[a-z_ ]+/y) : null;
  return { kind: "column", field, alias, cast };
}

export function parseSelect(text: string): SelectItem[] {
  const reader = new Reader(text.replaceAll(/\s+/gu, ""), "select parameter");
  const items = readItems(reader);
  if (!reader.done) throw reader.fail();
  return items;
}

const OPERATORS = new Set([
  "eq", "neq", "gt", "gte", "lt", "lte", "like", "ilike", "match", "imatch",
  "in", "is", "isdistinct", "cs", "cd", "ov",
]);

/** `not.eq.5` as it stands after `column=`: the value runs to the end. */
export function parseComparison(field: Field, text: string): Comparison {
  const negated = text.startsWith("not.");
  const rest = negated ? text.slice("not.".length) : text;
  const dot = rest.indexOf(".");
  const operator = dot === -1 ? rest : rest.slice(0, dot);
  if (dot === -1 || !OPERATORS.has(operator)) throw unreadable("filter", text);
  return { kind: "compare", field, negated, operator, value: rest.slice(dot + 1) };
}

export function parseField(text: string): Field {
  const reader = new Reader(text, "column");
  const field = readField(reader);
  if (!reader.done) throw reader.fail();
  return field;
}

/** `(a.eq.1,and(b.is.null,c.in.(1,2)))` as it stands after `or=`. */
export function parseLogic(join: "and" | "or", negated: boolean, text: string): Logic {
  const reader = new Reader(text, "logic tree");
  const logic: Logic = { kind: "logic", join, negated, conditions: readConditions(reader) };
  if (!reader.done) throw reader.fail();
  return logic;
}

function readConditions(reader: Reader): Condition[] {
  const conditions: Condition[] = [];
  reader.expect("(");
  do conditions.push(readCondition(reader));
  while (reader.take(","));
  reader.expect(")");
  return conditions;
}

function readCondition(reader: Reader): Condition {
  reader.match(/\s+/uy);
  const group = reader.match(/(?:not\.)?(?:and|or)(?=\()/y);
  if (group !== null) {
    return {
      kind: "logic",
      negated: group.startsWith("not."),
      join: group.endsWith("and") ? "and" : "or",
      conditions: readConditions(reader),
    };
  }
  const field = readField(reader);
  reader.expect(".");
  const negated = reader.take("not.");
  const operator = reader.match(/[a-z]+(?=\.)/y);
  if (operator === null || !OPERATORS.has(operator)) throw reader.fail();
  reader.expect(".");
  return { kind: "compare", field, negated, operator, value: readLogicValue(reader, operator) };
}

function readLogicValue(reader: Reader, operator: string): string {
  if (operator === "in") {
    const list = reader.match(/\((?:"(?:[^"\\]|\\.)*"|[^")])*\)/uy);
    if (list === null) throw reader.fail();
    return list;
  }
  if (reader.peek() === '"') return reader.quoted();
  if (reader.peek() === "{") {
    const array = reader.match(/\{(?:"(?:[^"\\]|\\.)*"|[^"}])*\}/uy);
    if (array === null) throw reader.fail();
    return array;
  }
  return reader.match(/[^,)]*/uy) ?? "";
}

/** The values of `in.(a,"b,c")`. */
export function parseList(text: string): string[] {
  if (!text.startsWith("(") || !text.endsWith(")")) throw unreadable("filter", `in.${text}`);
  const reader = new Reader(text.slice(1, -1), "filter");
  const values: string[] = [];
  if (reader.done) return values;
  do values.push(reader.peek() === '"' ? reader.quoted() : (reader.match(/[^,]*/uy) ?? ""));
  while (reader.take(","));
  if (!reader.done) throw reader.fail();
  return values;
}

export function parseOrder(text: string): Order[] {
  const reader = new Reader(text, "order");
  const orders: Order[] = [];
  do {
    const field = readField(reader);
    const direction = reader.oneOf([".asc", ".desc"]);
    const nulls = reader.oneOf([".nullsfirst", ".nullslast"]);
    orders.push({ field, direction, nulls });
  } while (reader.take(","));
  if (!reader.done) throw reader.fail();
  return orders;
}

export function parseCount(name: string, text: string): number {
  if (!/^\d+$/u.test(text)) throw unreadable(name, text);
  return Number(text);
}
