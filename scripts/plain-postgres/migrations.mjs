/**
 * The migrations as plain Postgres runs them, in order. Shared by the check
 * (scripts/plain-postgres.mjs) and the real database (scripts/amazon/migrate.mjs).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(import.meta.dirname, "..", "..", "supabase", "migrations");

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

function textOf(file) {
  const text = readFileSync(join(MIGRATIONS, file), "utf8");
  if (file === REMOVES_PG_NET) return `${text}\ndrop schema net cascade; drop schema vault cascade;\n`;
  if (file !== USES_PG_NET) return text;
  if (!PG_NET_EXTENSION.test(text)) throw new Error(`${file} no longer creates pg_net the way this expects`);
  return text.replace(PG_NET_EXTENSION, () => PG_NET_STAND_IN);
}

/** An index built concurrently can't run inside a transaction. Everything else does, whole or not at all. */
const inOnePiece = (text) => !/^[^-\n]*\bindex concurrently\b/im.test(text);

export function migrations() {
  return readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .map((file) => {
      const text = textOf(file);
      return { file, text, inOnePiece: inOnePiece(text) };
    });
}

/** The lines of a psql failure that say what went wrong. DETAIL can quote a row, so it stays out. */
export const reasonOf = (error) =>
  String(error.stderr ?? error)
    .split("\n")
    .filter((line) => /^(?:psql:\S*? )?(?:ERROR|FATAL|HINT|CONTEXT):/.test(line))
    .join("\n");
