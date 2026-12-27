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

/**
 * What a function made of `when 'name' then value` lines says, as an object.
 * The function is defined once in its migration, and its body is those lines
 * and nothing else: no sum, no "else", no second list.
 */
function casesOf(name: string): Record<string, string> {
  const sql = newestDefining(name);
  expect(sql.match(new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+public\s*\.\s*${name}\s*\(`, "gi"))).toHaveLength(1);
  const lines = bodyOf(sql, name)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  expect(lines.at(0)).toBe("select case p_limit_id");
  expect(lines.at(-1)).toBe("end");
  const cases: Record<string, string> = {};
  for (const line of lines.slice(1, -1)) {
    const match = /^when '([a-z0-9_]+)'\s+then (?:(\d+)|'([a-z_]+)')$/.exec(line);
    expect(match, line).not.toBeNull();
    if (!match) continue;
    expect(cases[match[1]], `${match[1]} is listed once`).toBeUndefined();
    cases[match[1]] = match[2] ?? match[3];
  }
  return cases;
}

/**
 * The database counts the limits by the day and by the hour itself, and works
 * out what each limit is (`app_limit_in_force`). So it holds the starting
 * values too, and which limits it counts for whom. These hold it to the file.
 */
describe("what the database counts by", () => {
  it("has the starting value of every limit, and no other", () => {
    const inFile = Object.fromEntries(APP_LIMITS.map((limit) => [limit.id, String(limit.starts_at)]));
    expect(casesOf("app_limit_starts_at")).toEqual(inFile);
  });

  it("has the lower number of the first 14 days where there is one", () => {
    const inFile = Object.fromEntries(
      APP_LIMITS.filter((limit) => limit.first_14_days !== undefined).map((limit) => [
        limit.id,
        String(limit.first_14_days),
      ]),
    );
    expect(Object.keys(inFile).length).toBeGreaterThan(0);
    expect(casesOf("app_limit_first_14_days")).toEqual(inFile);
  });

  // By the day or the hour, for an app, a workspace or a person, with a number a
  // row can change. New connections are counted from the connections themselves.
  const countedHere = APP_LIMITS.filter(
    (limit) =>
      limit.counted_in === "database" &&
      (limit.per === "day" || limit.per === "hour") &&
      (limit.counted_for === "app" || limit.counted_for === "company" || limit.counted_for === "person") &&
      limit.highest !== "fixed" &&
      limit.id !== "new_connections",
  );

  it("counts each of those limits over the time the file says", () => {
    expect(countedHere.length).toBeGreaterThan(5);
    expect(casesOf("app_limit_counted_per")).toEqual(
      Object.fromEntries(countedHere.map((limit) => [limit.id, limit.per])),
    );
  });

  it("counts each for whom the file says", () => {
    expect(casesOf("app_limit_counted_for")).toEqual(
      Object.fromEntries(countedHere.map((limit) => [limit.id, limit.counted_for])),
    );
  });
});
