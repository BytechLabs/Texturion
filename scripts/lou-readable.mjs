#!/usr/bin/env node
/**
 * What Lou's database role can read, as a file the server can ship.
 *
 * The database decides this: `lou_reader` is granted tables and columns by
 * migrations (20270101100000 onwards). Lou's query tool needs the same list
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
    and c.relkind = 'r'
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
const LOU_FOLLOWS_QUERY = `
select coalesce(json_object_agg(t.relname, t.links order by t.relname), '{}'::json)
from (
  select c.relname, json_object_agg(a.attname, l.target order by a.attnum) as links
  from pg_constraint k
  join pg_class c on c.oid = k.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and k.conkey = array[a.attnum]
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
  where n.nspname = 'public' and c.relkind = 'r' and k.contype = 'f'
    and a.attname <> 'company_id' and l.target is not null
    and (c.relname, a.attname) <> ('profiles', 'user_id')
    and has_column_privilege('lou_reader', c.oid, a.attnum, 'SELECT')
  group by c.relname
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
