/**
 * #720: the label every date is shown with, drawn from the shared rule.
 */
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import { formatAbsoluteDateTime, formatTimestamp, formatWallDays } from "./time";
import type { TimestampStyle } from "./time";

const NOW = new Date("2026-11-10T20:00:00Z"); // 3:00 PM in Toronto
const en = makeTranslate("en");
const fr = makeTranslate("fr-CA");
const label = (iso: string, style: TimestampStyle = "short", t = en) =>
  formatTimestamp(iso, { style, now: NOW, t, timeZone: "America/Toronto" });

describe("#720 formatTimestamp", () => {
  it("TS-1: the last hour counts minutes, then today is the clock time", () => {
    expect(label("2026-11-10T19:59:40Z")).toBe("now");
    expect(label("2026-11-10T19:48:00Z")).toBe("12m");
    expect(label("2026-11-10T13:42:00Z")).toBe("8:42 AM");
  });

  it("TS-1b: a clock never counts minutes, and is otherwise the long label", () => {
    expect(label("2026-11-10T19:59:40Z", "clock")).toBe("2:59 PM");
    expect(label("2026-11-10T19:48:00Z", "clock")).toBe("2:48 PM");
    expect(label("2026-11-09T20:42:00Z", "clock")).toBe("Yesterday 3:42 PM");
  });

  it("TS-1c: a time under a day heading leaves the day out", () => {
    expect(label("2026-11-10T19:48:00Z", "timeOnly")).toBe("2:48 PM");
    expect(label("2025-09-09T19:42:00Z", "timeOnly")).toBe("3:42 PM");
  });

  it("TS-1d: a planned time shows minutes only when there are some, and names the weekday", () => {
    expect(label("2026-11-10T22:00:00Z", "schedule")).toBe("5 PM");
    expect(label("2026-11-10T22:46:00Z", "schedule")).toBe("5:46 PM");
    expect(label("2026-11-11T13:00:00Z", "schedule")).toBe("Wed 8 AM");
    expect(label("2026-11-20T13:00:00Z", "schedule")).toBe("Nov 20, 8 AM");
    expect(label("2027-01-04T13:00:00Z", "schedule")).toBe("Jan 4, 8 AM");
    expect(label("2026-11-11T13:00:00Z", "schedule", fr)).toBe("mer. 8\u{A0}h");
  });

  it("TS-2: yesterday and tomorrow say so, with the time when there is room", () => {
    expect(label("2026-11-09T20:42:00Z")).toBe("Yesterday");
    expect(label("2026-11-09T20:42:00Z", "long")).toBe("Yesterday 3:42 PM");
    expect(label("2026-11-11T14:00:00Z", "long")).toBe("Tomorrow 9:00 AM");
  });

  it("TS-3: this week is the weekday, this year the date, older adds the year", () => {
    expect(label("2026-11-07T20:42:00Z")).toBe("Sat");
    expect(label("2026-11-07T20:42:00Z", "long")).toBe("Sat 3:42 PM");
    expect(label("2026-09-09T19:42:00Z")).toBe("Sep 9");
    expect(label("2026-09-09T19:42:00Z", "long")).toBe("Sep 9, 3:42 PM");
    expect(label("2025-09-09T19:42:00Z")).toBe("Sep 9, 2025");
  });

  it("TS-4: days are counted on the reader's clock", () => {
    // 11 PM last night in Toronto, 4 AM today in UTC.
    expect(label("2026-11-10T04:00:00Z")).toBe("Yesterday");
    expect(
      formatTimestamp("2026-11-10T04:00:00Z", { now: NOW, t: en, timeZone: "UTC" }),
    ).toBe("4:00 AM");
  });

  it("TS-5: French words come from the catalogue and the locale", () => {
    expect(label("2026-11-09T20:42:00Z", "short", fr)).toBe("Hier");
    expect(label("2026-11-10T19:59:40Z", "short", fr)).toBe("maintenant");
  });

  it("TS-5b: a French hour has no zero in front, beside a day or alone", () => {
    const at = (iso: string) => formatTimestamp(iso, { style: "long", now: NOW, t: fr, timeZone: "UTC" }).replaceAll("\u00A0", " ");
    expect(at("2026-11-12T08:05:00Z")).toBe("jeu. 8 h 05");
    expect(at("2026-11-12T10:00:00Z")).toBe("jeu. 10 h 00");
  });

  it("TS-6: a bad timestamp is blank", () => {
    expect(label("")).toBe("");
    expect(label("not a date")).toBe("");
  });

  it("TS-7: the exact time names the weekday and the zone", () => {
    expect(formatAbsoluteDateTime("2026-11-10T20:42:00Z", "America/Toronto", "en")).toBe(
      "Tue, Nov 10, 2026, 3:42 PM EST",
    );
  });
});

describe(formatWallDays, () => {
  it("says a week in one line, without the year when it runs into the next one", () => {
    const days = (first: string, last: string, locale: string) => formatWallDays(first, last, locale).replaceAll("\u2009", " ");
    expect(days("2026-12-21", "2026-12-27", "en")).toBe("Dec 21 – 27");
    expect(days("2026-12-28", "2027-01-03", "en")).toBe("Dec 28 – Jan 3");
    expect(days("2026-12-28", "2027-01-03", "fr-CA")).toBe("28 déc. – 3 janv.");
  });
});
