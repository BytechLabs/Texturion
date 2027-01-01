/**
 * The migrations as plain Postgres runs them, in order. Shared by the check
 * (scripts/plain-postgres.mjs) and the real database (scripts/amazon/migrate.mjs).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(import.meta.dirname, "..", "..", "supabase", "migrations");

/** What the first 634 migrations built, in one file, and the last of those. */
const BASELINE = "20261231235000_baseline.sql";
const LAST_IN_BASELINE = "20261231235000_a_used_link_says_what_became_of_it.sql";

/** An index built concurrently can't run inside a transaction. Everything else does, whole or not at all. */
const inOnePiece = (text) => !/^[^-\n]*\bindex concurrently\b/im.test(text);

export function migrations() {
  return readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .map((file) => {
      const text = readFileSync(join(MIGRATIONS, file), "utf8");
      return { file, text, inOnePiece: inOnePiece(text) };
    });
}

/** The migrations a database still needs, given the ones it ran. One that ran the first 634 has what the baseline holds. */
export function waitingAfter(applied) {
  if (applied.has(LAST_IN_BASELINE) || applied.has(BASELINE)) {
    return migrations().filter(({ file }) => file !== BASELINE && !applied.has(file));
  }
  if (applied.size > 0) throw new Error(`This database stopped before ${LAST_IN_BASELINE}, so the baseline can't bring it up to date`);
  return migrations();
}

/** The lines of a psql failure that say what went wrong. DETAIL can quote a row, so it stays out. */
export const reasonOf = (error) =>
  String(error.stderr ?? error)
    .split("\n")
    .filter((line) => /^(?:psql:\S*? )?(?:ERROR|FATAL|HINT|CONTEXT):/.test(line))
    .join("\n");
