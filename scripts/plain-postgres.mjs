#!/usr/bin/env node
/**
 * Build the database from zero on plain Postgres, with nothing from Supabase.
 *
 * Every migration runs as `postgres`, which owns the database and is not a
 * superuser, so what passes here can run on any managed Postgres 17. The SQL
 * suites then run against the result:
 *
 *   node scripts/plain-postgres.mjs
 *   node scripts/db-test-all.mjs --container loonext_plain_pg
 *   docker rm -f loonext_plain_pg
 *
 * scripts/plain-postgres/platform.sql is what has to exist before the first
 * migration.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = join(import.meta.dirname, "..");
const MIGRATIONS = join(ROOT, "supabase", "migrations");
const CONTAINER = "loonext_plain_pg";
const ADMIN = "administrator";
const IMAGE = "postgres:17@sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57";

/** One released migration sends HTTP through pg_net. A later one removes it, and so does this. */
const USES_PG_NET = "20261111420000_every_state_transition_is_recorded.sql";
const REMOVES_PG_NET = "20261120123000_state_transitions_wait_in_an_outbox.sql";
const PG_NET_EXTENSION = /^create extension if not exists pg_net with schema extensions;$/m;
const PG_NET_STAND_IN = `
create schema net;
create function net.http_post(url text, body jsonb default null, params jsonb default null,
  headers jsonb default null, timeout_milliseconds int default 1000)
returns bigint language sql as 'select 1::bigint';
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);`;

const docker = (args, input) =>
  execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 26 });

function sql(user, text, ...flags) {
  return docker(
    ["exec", "-i", CONTAINER, "psql", "-U", user, "-d", "postgres", "-q", "-v", "ON_ERROR_STOP=1", ...flags, "-f", "-"],
    text,
  );
}

async function waitUntilReady() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      // Over TCP: the image's own setup server listens on the socket only.
      docker(["exec", CONTAINER, "pg_isready", "-h", "127.0.0.1", "-U", ADMIN]);
      return;
    } catch {
      await sleep(1000);
    }
  }
  throw new Error("Postgres did not start within a minute");
}

function migrationText(file) {
  const text = readFileSync(join(MIGRATIONS, file), "utf8");
  if (file !== USES_PG_NET) return text;
  if (!PG_NET_EXTENSION.test(text)) throw new Error(`${file} no longer creates pg_net the way this script expects`);
  return text.replace(PG_NET_EXTENSION, () => PG_NET_STAND_IN);
}

/** An index built concurrently can't run inside a transaction. Everything else does, whole or not at all. */
const needsNoTransaction = (text) => /^[^-\n]*\bindex concurrently\b/im.test(text);

try {
  docker(["rm", "-f", CONTAINER]);
} catch {
  // It wasn't there.
}
docker(["run", "-d", "--name", CONTAINER, "-e", `POSTGRES_USER=${ADMIN}`, "-e", "POSTGRES_DB=postgres",
  "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE]);
await waitUntilReady();

// The report_visibility suite is written with pgTAP, which managed servers offer and this image leaves out.
docker(["exec", CONTAINER, "sh", "-c", "apt-get update -qq && apt-get install -y -qq postgresql-17-pgtap"]);

sql(ADMIN, "create role postgres login createrole bypassrls;");
sql(ADMIN, readFileSync(join(import.meta.dirname, "plain-postgres", "platform.sql"), "utf8"), "-1");
sql(ADMIN, "create extension pgtap with schema extensions;");

const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).toSorted();
for (const file of files) {
  const text = migrationText(file);
  try {
    sql("postgres", text, ...(needsNoTransaction(text) ? [] : ["-1"]));
    if (file === REMOVES_PG_NET) sql("postgres", "drop schema net cascade; drop schema vault cascade;");
  } catch (error) {
    const reason = String(error.stderr ?? error).split("\n").filter((line) => /ERROR|DETAIL|HINT|CONTEXT/.test(line));
    console.error(`\n${file} does not run on plain Postgres:\n${reason.join("\n")}`);
    process.exit(1);
  }
}
console.log(`${files.length} migrations applied on plain Postgres, in the container ${CONTAINER}`);
