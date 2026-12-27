#!/usr/bin/env node
/**
 * Write what the server has to know about the database to talk to it directly:
 * primary keys, foreign keys, and how each function is called.
 *
 *   node scripts/plain-postgres.mjs
 *   node scripts/generate-db-shape.mjs           # write it
 *   node scripts/generate-db-shape.mjs --check   # fail if it is out of date
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CONTAINER = process.env.PLAIN_PG_CONTAINER ?? "loonext_plain_pg";
const OUTPUT = join(import.meta.dirname, "..", "apps", "api", "src", "db", "rest", "shape.generated.json");

const QUERY = `
with keys as (
  select c.conrelid::regclass::text as rel,
         c.confrelid::regclass::text as target,
         c.conname, c.contype,
         (select json_agg(a.attname order by k.ord)
            from unnest(c.conkey) with ordinality k(num, ord)
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.num) as cols,
         (select json_agg(a.attname order by k.ord)
            from unnest(c.confkey) with ordinality k(num, ord)
            join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.num) as target_cols,
         exists (select 1 from pg_index i
                  where i.indrelid = c.conrelid and i.indisunique and i.indpred is null
                    and i.indnkeyatts = cardinality(c.conkey)
                    and (select array_agg(x order by x) from unnest(i.indkey::int2[]) x)
                      = (select array_agg(x order by x) from unnest(c.conkey) x)) as one
    from pg_constraint c
   where c.connamespace = 'public'::regnamespace and c.contype in ('p', 'f')
     and (c.contype = 'p' or c.confrelid in
           (select oid from pg_class where relnamespace = 'public'::regnamespace))
), view_columns as (
  -- A view's column stands for the table column it reads, when both have one name.
  select distinct v.oid::regclass::text as view, d.refobjid::regclass::text as rel, a.attname as col
    from pg_class v
    join pg_rewrite w on w.ev_class = v.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = w.oid
                    and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and d.refobjid <> v.oid
    join pg_attribute t on t.attrelid = d.refobjid and t.attnum = d.refobjsubid
    join pg_attribute a on a.attrelid = v.oid and a.attname = t.attname
   where v.relkind = 'v' and v.relnamespace = 'public'::regnamespace
), foreign_keys as (
  select rel, target, conname, cols, target_cols, one from keys where contype = 'f'
  union all
  select c.view, k.target, k.conname, k.cols, k.target_cols, k.one
    from keys k join (select view, rel, json_agg(col) as cols from view_columns group by 1, 2) c on c.rel = k.rel
   where k.contype = 'f' and k.cols::jsonb <@ c.cols::jsonb
  union all
  select k.rel, c.view, k.conname, k.cols, k.target_cols, k.one
    from keys k join (select view, rel, json_agg(col) as cols from view_columns group by 1, 2) c on c.rel = k.target
   where k.contype = 'f' and k.target_cols::jsonb <@ c.cols::jsonb
), functions as (
  select p.proname,
         json_build_object(
           'args', (select coalesce(json_agg(json_build_array(
                      p.proargnames[a.ord],
                      format_type(a.type, null),
                      a.ord > p.pronargs - p.pronargdefaults) order by a.ord), '[]')
                      from unnest(p.proargtypes::oid[]) with ordinality a(type, ord)),
           'set', p.proretset,
           'saves', p.provolatile = 'v',
           'returns', case
              when p.prorettype = 'void'::regtype then 'void'
              when t.typtype = 'c' or p.proargmodes && '{t,b,o}'::"char"[] then 'row'
              else 'value' end,
           'table', case when r.relkind in ('r', 'v') then r.relname end) as shape
    from pg_proc p
    join pg_type t on t.oid = p.prorettype
    left join pg_class r on r.oid = t.typrelid
   where p.pronamespace = 'public'::regnamespace
     and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('service_role', p.oid, 'execute')
)
select json_build_object(
  'primaryKeys', (select json_object_agg(rel, cols order by rel) from keys where contype = 'p'),
  'foreignKeys', (select json_agg(json_build_object('name', conname, 'table', rel, 'columns', cols,
      'target', target, 'targetColumns', target_cols, 'one', one) order by rel, conname, target)
      from foreign_keys),
  'functions', (select json_object_agg(proname, shapes order by proname) from (
      select proname, json_agg(shape order by shape::text) as shapes from functions group by proname) f)
);`;

const answer = JSON.parse(
  execFileSync("docker", ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    input: QUERY,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  }),
);

/** One line for each key and each function, so a change to one shows as one line. */
function lines(value) {
  if (Array.isArray(value)) return `[\n${value.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`;
  return `{\n${Object.entries(value)
    .map(([key, item]) => `    ${JSON.stringify(key)}: ${JSON.stringify(item)}`)
    .join(",\n")}\n  }`;
}

const text = `{\n${Object.entries(answer)
  .map(([key, value]) => `  ${JSON.stringify(key)}: ${lines(value)}`)
  .join(",\n")}\n}\n`;

if (process.argv.includes("--check")) {
  if (readFileSync(OUTPUT, "utf8") !== text) {
    console.error("::error::The database changed. Run node scripts/plain-postgres.mjs, then node scripts/generate-db-shape.mjs.");
    process.exit(1);
  }
  console.log("The server's copy of the database's shape is up to date.");
} else {
  writeFileSync(OUTPUT, text);
  console.log(`Wrote ${OUTPUT}`);
}
