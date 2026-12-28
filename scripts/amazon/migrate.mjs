#!/usr/bin/env node
/**
 * Bring the production database up to this commit's migrations. Runs inside the
 * build project of docs/deploy/amazon-database.yaml, where PGHOST and the owner's
 * token are set (scripts/amazon/migrate.buildspec.yml).
 *
 * The first run also makes what the migrations expect to find.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { migrations, reasonOf } from "../plain-postgres/migrations.mjs";

function psql(input, ...flags) {
  return execFileSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", ...flags, "-f", "-"], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 1 << 26,
  });
}

function run(what, text, ...flags) {
  try {
    psql(text, ...flags);
  } catch (error) {
    console.error(`${what} failed:\n${reasonOf(error)}`);
    process.exit(1);
  }
}

if (psql("select to_regclass('migrations.applied') is null;").trim() === "t") {
  const platform = readFileSync(join(import.meta.dirname, "..", "plain-postgres", "platform.sql"), "utf8");
  const ledger = `create schema migrations;
    create table migrations.applied (file text primary key, applied_at timestamptz not null default now());`;
  run("Making the database's groundwork", `${platform}\n${ledger}`, "-1");
}

// From here on the owner signs in with tokens only, and the first password is dead.
run(
  "Moving the owner to tokens",
  `do $$ begin
     if not pg_has_role('postgres', 'rds_iam', 'member') then grant rds_iam to postgres; end if;
   end $$;`,
);

// With the text, an older copy of the database can catch up to this one without the repository.
run("Making room for the texts", "alter table migrations.applied add column if not exists text text;");

const quoted = (value) => `'${value.replaceAll("'", "''")}'`;
const all = migrations();
const withoutText = new Set(psql("select file from migrations.applied where text is null;").split("\n"));
const missing = all.filter(({ file }) => withoutText.has(file));
if (missing.length > 0) {
  const texts = missing.map(({ file, text }) =>
    `update migrations.applied set text = ${quoted(text)} where file = ${quoted(file)};`);
  run("Saving the texts of earlier migrations", texts.join("\n"), "-1");
}

const applied = new Set(psql("select file from migrations.applied;").split("\n"));
const waiting = all.filter(({ file }) => !applied.has(file));
for (const { file, text, inOnePiece } of waiting) {
  const record = `insert into migrations.applied (file, text) values (${quoted(file)}, ${quoted(text)});`;
  run(file, `${text}\n;${record}`, ...(inOnePiece ? ["-1"] : []));
  console.log(file);
}
console.log(waiting.length === 0 ? "Nothing to apply" : `${waiting.length} migrations applied`);
