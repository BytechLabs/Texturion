#!/usr/bin/env node
/**
 * What Lou's database role can read, as a file the server can ship.
 *
 * The database decides this: `lou_reader` is granted tables and columns by
 * migrations (20270101100000 onwards), and one view, the on-call list, which
 * Lou reads like a table (20270102199000). Lou's query tool needs the same list
 * without asking the database, to tell the model what exists and to refuse a
 * name that is not on it before a query is written. So the list is generated
 * here from the real local database and kept in
 * `apps/api/src/ai/lou-readable.json`. Beside it goes `lou-follows.json`: which
 * of those columns hold the id of a row of another table Lou reads.
 *
 *   node scripts/lou-readable.mjs --write   regenerate from the local database
 *   node scripts/lou-readable.mjs --check   fail when the file is stale
 *
 * The end-to-end test `apps/api/e2e/lou-reader.e2e.ts` makes the same
 * comparison in CI, so a migration that changes what the role reads cannot
 * merge without this file following it. Reads only.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const CONTAINER = process.env.LOONEXT_SCHEMA_CONTAINER ?? "supabase_db_Loonext";
const OUT = "apps/api/src/ai/lou-readable.json";
const FOLLOWS_OUT = "apps/api/src/ai/lou-follows.json";

// One word per column for the model: enough to know how to filter on it.
const LOU_READABLE_QUERY = `
select coalesce(json_object_agg(t.relname, t.cols order by t.relname), '{}'::json)
from (
  select c.relname, json_object_agg(a.attname, case
      when ty.typtype = 'e' then 'one of ' || (
        select string_agg(e.enumlabel, '|' order by e.enumsortorder)
        from pg_enum e where e.enumtypid = ty.oid)
      when ty.typname in ('text', 'varchar', 'citext', 'bpchar') then 'text'
      when ty.typname = 'uuid' then 'id'
      when ty.typname in ('timestamptz', 'timestamp') then 'time'
      when ty.typname = 'date' then 'date'
      when ty.typname in ('time', 'timetz') then 'clock'
      when ty.typname in ('int2', 'int4', 'int8', 'numeric', 'float4', 'float8') then 'number'
      when ty.typname = 'bool' then 'yes/no'
      when ty.typname in ('json', 'jsonb') then 'json'
      when ty.typcategory = 'A' then 'list'
      else 'other'
    end order by a.attnum) as cols
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  join pg_type ty on ty.oid = a.atttypid
  where n.nspname = 'public'
    and c.relkind in ('r', 'v')
    and has_column_privilege('lou_reader', c.oid, a.attnum, 'SELECT')
  group by c.relname
) t;
`;

// A column held to a few values by a rule on it alone: `outcome = ANY (ARRAY['answered', ...])`.
// The model has to be told those values just as it is told an enum's, or it guesses at them.
const LOU_ALLOWED_QUERY = `
select coalesce(json_agg(json_build_object('table', c.relname, 'column', a.attname, 'rule', pg_get_constraintdef(k.oid))
  order by c.relname, a.attname, k.conname), '[]'::json)
from pg_constraint k
join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and k.conkey = array[a.attnum]
where n.nspname = 'public' and c.relkind = 'r' and k.contype = 'c'
  and has_column_privilege('lou_reader', c.oid, a.attnum, 'SELECT');
`;

// A column that holds the id of one row of another table Lou reads, by the database's own
// rule for it. A person's id leads to their name in profiles, the only place Lou reads one.
// The query tool follows these, so that the database pairs a task with its customer and the
// model never has to match two lists by itself.
// A view is a list made of one table's rows, and the database declares no link for a view.
// Its columns lead where the same columns of that table lead.
const LOU_LISTS_OF = { on_call_rota: "on_call_shifts" };

const LOU_FOLLOWS_QUERY = `
with lists(list, made_of) as (values ${Object.entries(LOU_LISTS_OF)
  .map(([list, table]) => `('${list}', '${table}')`)
  .join(", ")}),
read_as as (
  select c.oid as held_in, c.oid as read_in, c.relname as name
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  union all
  select t.oid, v.oid, v.relname
  from lists l
  join pg_class t on t.relnamespace = 'public'::regnamespace and t.relkind = 'r' and t.relname = l.made_of
  join pg_class v on v.relnamespace = 'public'::regnamespace and v.relkind = 'v' and v.relname = l.list
)
select coalesce(json_object_agg(t.name, t.links order by t.name), '{}'::json)
from (
  select r.name, json_object_agg(a.attname, l.target order by a.attnum) as links
  from pg_constraint k
  join read_as r on r.held_in = k.conrelid
  join pg_attribute a on a.attrelid = k.conrelid and k.conkey = array[a.attnum]
  join pg_attribute ra on ra.attrelid = r.read_in and ra.attname = a.attname and not ra.attisdropped
  join pg_class fc on fc.oid = k.confrelid
  join pg_namespace fn on fn.oid = fc.relnamespace
  join pg_attribute fa on fa.attrelid = fc.oid and k.confkey = array[fa.attnum]
  cross join lateral (
    select case
      when fn.nspname = 'auth' and fc.relname = 'users' and fa.attname = 'id'
        and has_column_privilege('lou_reader', 'public.profiles', 'user_id', 'SELECT') then 'profiles.user_id'
      when fn.nspname = 'public' and has_column_privilege('lou_reader', fc.oid, fa.attnum, 'SELECT')
        then fc.relname || '.' || fa.attname
    end as target
  ) l
  where k.contype = 'f'
    and a.attname <> 'company_id' and l.target is not null
    and (r.name, a.attname) <> ('profiles', 'user_id')
    and has_column_privilege('lou_reader', r.read_in, ra.attnum, 'SELECT')
  group by r.name
) t;
`;

const ONE_OF = /^CHECK (?:(\w+) IS NULL OR )?(\w+) = ANY ARRAY\[((?:'[\w -]+'::text(?:, )?)+)\]$/;

/** The values a rule allows, when the rule is "one of these" and nothing else. */
function allowed(column, rule) {
  const match = ONE_OF.exec(rule.replaceAll(/[()]/g, ""));
  if (match === null || match[2] !== column || (match[1] !== undefined && match[1] !== column)) return null;
  return [...match[3].matchAll(/'([\w -]+)'::text/g)].map((found) => found[1]);
}

function ask(query) {
  return JSON.parse(
    execFileSync("docker", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-At", "-c", query], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}

function generate() {
  const tables = ask(LOU_READABLE_QUERY);
  for (const { table, column, rule } of ask(LOU_ALLOWED_QUERY)) {
    const values = allowed(column, rule);
    if (values !== null && tables[table]?.[column] === "text") tables[table][column] = `one of ${values.join("|")}`;
  }
  return lined(tables);
}

/** One table per line, so a migration shows up as a small diff. */
function lined(tables) {
  const lines = Object.entries(tables).map(
    ([name, columns]) => `  ${JSON.stringify(name)}: ${JSON.stringify(columns)}`,
  );
  return `{\n${lines.join(",\n")}\n}\n`;
}

/** @type {{ file: string, made: () => string }[]} */
const FILES = [
  { file: OUT, made: generate },
  { file: FOLLOWS_OUT, made: () => lined(ask(LOU_FOLLOWS_QUERY)) },
];

const mode = process.argv.at(2);
if (mode === "--write") {
  for (const { file, made } of FILES) {
    writeFileSync(file, made());
    console.log(`wrote ${file}`);
  }
} else if (mode === "--check") {
  for (const { file, made } of FILES) {
    if (readFileSync(file, "utf8") !== made()) {
      console.error(`${file} is stale: what lou_reader may read in the local database differs from it.`);
      console.error("Run: node scripts/lou-readable.mjs --write   (then commit the result)");
      process.exit(1);
    }
    console.log(`${file} agrees with the local database.`);
  }
} else {
  console.error("Usage: node scripts/lou-readable.mjs --write | --check");
  process.exit(2);
}
