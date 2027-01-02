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
 * A live database runs the migrations in another order: a pull request that waited brings
 * an older number after newer ones are live. With `--live-order` the released migrations
 * run first and the new ones after them, and then it is built from zero as always. Both
 * have to end with the same schema.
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

/** The migrations that are live: the ones in the newest release of the server or the website. */
function released() {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const live = new Set();
  for (const part of ["api", "web"]) {
    const tags = git("ls-remote", "--refs", "--tags", "origin", `refs/tags/${part}-v*`).split("\n").filter(Boolean);
    const newest = tags
      .map((line) => line.split("\t")[1])
      .toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }))
      .at(-1);
    if (!newest) throw new Error(`No release of ${part} found`);
    git("fetch", "--quiet", "--depth", "1", "origin", newest);
    for (const path of git("ls-tree", "--name-only", "FETCH_HEAD", "supabase/migrations/").split("\n")) {
      live.add(path.split("/").at(-1));
    }
  }
  return live;
}

async function build(all) {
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

  for (const { file, text, inOnePiece } of all) {
    try {
      sql("postgres", text, ...(inOnePiece ? ["-1"] : []));
    } catch (error) {
      console.error(`\n${file} does not run on plain Postgres:\n${reasonOf(error)}`);
      process.exit(1);
    }
  }
}

/**
 * The schema as sorted lines, without the comments and the key pg_dump makes up each time.
 * Sorted, since a column that came later stands later in its table, and that changes nothing.
 */
const schema = () =>
  docker(["exec", CONTAINER, "pg_dump", "-U", ADMIN, "-d", "postgres", "--schema-only"])
    .split("\n")
    .filter((line) => line && !line.startsWith("--") && !/^\\(?:un)?restrict /.test(line))
    .map((line) => line.replace(/,$/, ""))
    .toSorted();

/** What `lines` holds and `others` doesn't, counted. */
function missingFrom(others, lines) {
  const left = new Map();
  for (const line of others) left.set(line, (left.get(line) ?? 0) + 1);
  return lines.filter((line) => {
    const count = left.get(line) ?? 0;
    left.set(line, count - 1);
    return count <= 0;
  });
}

const all = migrations();
let live = null;
if (process.argv.includes("--live-order")) {
  const files = released();
  const isLive = ({ file }) => files.has(file);
  const waiting = all.filter((migration) => !isLive(migration));
  // In the order of their numbers anyway, when every new one comes after every live one.
  const ordered = [...all.filter(isLive), ...waiting];
  if (ordered.some((migration, at) => migration !== all[at])) {
    console.log(`The live order: ${waiting.map(({ file }) => file).join(", ")} after the released ones`);
    await build(ordered);
    live = schema();
  }
}
await build(all);
if (live) {
  const zero = schema();
  const onlyZero = missingFrom(live, zero);
  const onlyLive = missingFrom(zero, live);
  if (onlyZero.length + onlyLive.length > 0) {
    console.error("\nA live database would end with another schema than one built from zero.");
    console.error(`Only from zero:\n${onlyZero.slice(0, 15).join("\n")}\n\nOnly in the live order:\n${onlyLive.slice(0, 15).join("\n")}`);
    process.exit(1);
  }
}
console.log(`${all.length} migrations applied on plain Postgres, in the container ${CONTAINER}`);
