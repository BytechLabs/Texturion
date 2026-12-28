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
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { migrations, reasonOf } from "./plain-postgres/migrations.mjs";

const CONTAINER = "loonext_plain_pg";
const ADMIN = "administrator";
const IMAGE = "postgres:17@sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57";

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

try {
  docker(["rm", "-f", CONTAINER]);
} catch {
  // It wasn't there.
}
docker(["run", "-d", "--name", CONTAINER, "-e", `POSTGRES_USER=${ADMIN}`, "-e", "POSTGRES_DB=postgres",
  "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE]);
await waitUntilReady();

// The report_visibility suite is written with pgTAP, which managed servers offer and this image leaves out.
// The same for pgvector, which a managed server lets the database's owner switch on, and this image keeps for a superuser.
docker(["exec", CONTAINER, "sh", "-c",
  "apt-get update -qq && apt-get install -y -qq postgresql-17-pgtap postgresql-17-pgvector" +
    " && echo 'trusted = true' >> /usr/share/postgresql/17/extension/vector.control"]);

sql(ADMIN, "create role postgres login createrole bypassrls;");
sql(ADMIN, readFileSync(join(import.meta.dirname, "plain-postgres", "platform.sql"), "utf8"), "-1");
sql(ADMIN, "create extension pgtap with schema extensions;");

const all = migrations();
for (const { file, text, inOnePiece } of all) {
  try {
    sql("postgres", text, ...(inOnePiece ? ["-1"] : []));
  } catch (error) {
    console.error(`\n${file} does not run on plain Postgres:\n${reasonOf(error)}`);
    process.exit(1);
  }
}
console.log(`${all.length} migrations applied on plain Postgres, in the container ${CONTAINER}`);
