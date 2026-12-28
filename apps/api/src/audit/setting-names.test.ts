/**
 * The read of a setting's previous value once asked for columns the database
 * does not have. It failed on every save, so every row said "it was nothing
 * before", and nothing noticed.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { AUDITED_COMPANY_SETTINGS } from "../routes/companies";
import { SCHEMA_SNAPSHOT } from "../test/schema-columns";
import { NOTICE_MARKS, SETTING_DATES, SETTING_NAMES } from "./setting-names";

function columnsWritten(route: string): string[] {
  const source = readFileSync(new URL(`../routes/${route}`, import.meta.url), "utf8");
  return [...source.matchAll(/patch\.([a-z_0-9]+)\s*=/g)].map(([, column]) => column);
}

function unnamed(columns: readonly string[]): string[] {
  return columns.filter((column) => !(column in SETTING_NAMES) && !SETTING_DATES.has(column));
}

describe("the settings the audit log compares", () => {
  it("are all columns of a company", () => {
    const { columns } = SCHEMA_SNAPSHOT.tables.companies;
    expect(AUDITED_COMPANY_SETTINGS.filter((name) => !columns.includes(name))).toEqual([]);
  });

  it("include everything a company save writes", () => {
    const written = columnsWritten("companies.ts");
    expect(written.length).toBeGreaterThan(30);
    const missing = written.filter((name) => !AUDITED_COMPANY_SETTINGS.includes(name));
    expect(missing).toEqual([...NOTICE_MARKS]);
  });

  it("all have a name to show", () => {
    expect(unnamed(AUDITED_COMPANY_SETTINGS)).toEqual([]);
    expect(unnamed(columnsWritten("numbers.ts"))).toEqual([]);
  });
});
