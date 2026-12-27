import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { APP_LIMITS, EDGE_STEPS_PER_MINUTE } from "./app-limits";

/**
 * The database holds the highest value of each limit as well (D275), in the
 * function `app_limit_highest`, so a row above it is refused whatever the server
 * does. This reads the newest migration that defines the function and holds it
 * to the data file: raising a highest value takes a change to both.
 */
const MIGRATIONS = join(import.meta.dirname, "..", "..", "..", "supabase", "migrations");

function newestDefining(name: string): string {
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).toSorted();
  for (const file of files.toReversed()) {
    const text = readFileSync(join(MIGRATIONS, file), "utf8");
    if (text.includes(`function public.${name}(`)) return text;
  }
  throw new Error(`no migration defines ${name}`);
}

/** The body of a function, between its dollar signs. */
function bodyOf(sql: string, name: string): string {
  const start = sql.indexOf(`function public.${name}(`);
  const opens = sql.indexOf("$$", start);
  const closes = sql.indexOf("$$", opens + 2);
  expect(start).toBeGreaterThan(-1);
  expect(closes).toBeGreaterThan(opens);
  return sql.slice(opens + 2, closes);
}

describe("the highest values the database holds", () => {
  it("are the ones in the data file, for every limit a row can set and no other", () => {
    const body = bodyOf(newestDefining("app_limit_highest"), "app_limit_highest");
    const inDatabase = Object.fromEntries(
      [...body.matchAll(/when\s+'([a-z0-9_]+)'\s+then\s+(\d+)/g)].map((match) => [match[1], Number(match[2])]),
    );
    const inFile = Object.fromEntries(
      APP_LIMITS.filter((limit) => limit.highest !== "fixed").map((limit) => [limit.id, limit.highest]),
    );
    expect(Object.keys(inFile).length).toBeGreaterThan(10);
    expect(inDatabase).toEqual(inFile);
    // Nothing else in the function: no "else", so a limit it does not name has no highest value.
    expect(body).not.toMatch(/\belse\b/i);
    expect(body.match(/\bwhen\b/gi)).toHaveLength(Object.keys(inFile).length);
  });

  it("know which limits are counted where the request arrives, and in which steps", () => {
    const sql = newestDefining("app_limit_counted_at_the_edge");
    const body = bodyOf(sql, "app_limit_counted_at_the_edge");
    const inDatabase = [...body.matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]).toSorted();
    const inFile = APP_LIMITS.filter((limit) => limit.counted_in === "edge" && limit.highest !== "fixed")
      .map((limit) => limit.id)
      .toSorted();
    expect(inFile.length).toBeGreaterThan(0);
    expect(inDatabase).toEqual(inFile);

    const steps = /app_limit_counted_at_the_edge\(new\.limit_id\) and new\.value not in \(([\d, ]+)\)/.exec(
      newestDefining("app_limit_rows_rules"),
    );
    expect(steps?.[1].split(",").map(Number)).toEqual([...EDGE_STEPS_PER_MINUTE]);
  });
});
