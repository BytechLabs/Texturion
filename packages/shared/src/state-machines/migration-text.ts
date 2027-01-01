import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The migrations as text, for tests that hold the SQL to a definition.
 *
 * Ask for a function or a trigger by its name, never for a file: the first
 * files were folded into `*_baseline.sql` and more will follow (D341). The
 * baseline is written by pg_dump, so keywords are in capitals there.
 *
 * Test support only, like db-vocabulary.ts: it touches the filesystem.
 */

const MIGRATIONS = join(import.meta.dirname, "..", "..", "..", "..", "supabase", "migrations");

let cached: string | null = null;

/** Every migration, oldest first. */
export function migrationText(): string {
  cached ??= readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .toSorted()
    .map((name) => readFileSync(join(MIGRATIONS, name), "utf8"))
    .join("\n");
  return cached;
}

/** The newest definition of a public function, to the end of its body. "" when there is none. */
export function newestFunction(name: string): string {
  const all = migrationText();
  const start = [
    ...all.matchAll(new RegExp(String.raw`create (?:or replace )?function public\.${name}\(`, "gi")),
  ].at(-1)?.index;
  if (start === undefined) return "";
  const quote = /\bas\s+(\$\w*\$)/i.exec(all.slice(start));
  if (!quote) throw new Error(`${name} has no body between dollar signs`);
  const body = start + quote.index + quote[0].length;
  return all.slice(start, all.indexOf(quote[1], body));
}
