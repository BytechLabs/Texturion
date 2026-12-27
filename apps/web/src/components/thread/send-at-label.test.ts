import type { Locale } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import { sendAtLabel } from "./scheduled-strip";

/** #539: a waiting text says whose clock its time is on. Both zones are stated, so the machine's own never matters. */
const TORONTO = "America/Toronto";
const VANCOUVER = "America/Vancouver";
const NOW = new Date("2026-08-10T15:00:00Z");
/** 8 in the morning in Vancouver, 11 in Toronto, the day after. */
const AT = "2026-08-11T15:00:00Z";

const say = (theirs: string, { at = AT, reader = TORONTO, locale = "en", now = NOW }: { at?: string; reader?: string; locale?: Locale; now?: Date } = {}) =>
  sendAtLabel({ send_at: at, clock_timezone: theirs }, makeTranslate(locale), { now, readerZone: reader }).replaceAll("\u202F", " ").replaceAll("\u00A0", " ");

describe(sendAtLabel, () => {
  it("names both clocks when they differ, and the day once", () => {
    expect(say(VANCOUVER)).toBe("tomorrow 8 AM their time, 11 AM yours");
    expect(say(VANCOUVER, { locale: "fr-CA" })).toBe("demain 8 h à leur heure, 11 h à la vôtre");
  });

  it("says both days when it is already another day there", () => {
    expect(say(VANCOUVER, { at: "2026-08-12T05:00:00Z" })).toBe("tomorrow 10 PM their time, Wed 1 AM yours");
  });

  it("says one plain time when the clocks read the same", () => {
    expect(say(TORONTO)).toBe("tomorrow 11 AM");
    expect(say("America/New_York")).toBe("tomorrow 11 AM");
  });

  it("says the date once a weekday would be ambiguous", () => {
    expect(say(TORONTO, { at: "2026-09-21T15:00:00Z" })).toBe("Sep 21, 11 AM");
  });

  it("is right on both sides of a clock change, and in a half-hour zone", () => {
    expect(say("America/Phoenix", { at: "2026-01-15T17:00:00Z", now: new Date("2026-01-15T10:00:00Z") })).toBe("today 10 AM their time, 12 PM yours");
    expect(say("America/Phoenix", { at: "2026-07-15T17:00:00Z", now: new Date("2026-07-15T10:00:00Z") })).toBe("today 10 AM their time, 1 PM yours");
    expect(say("America/St_Johns")).toBe("tomorrow 12:30 PM their time, 11 AM yours");
  });

  it("stays quiet about a zone it doesn't know, and a time it can't read", () => {
    expect(say("Mars/Olympus_Mons")).toBe("tomorrow 11 AM");
    expect(say(TORONTO, { at: "not a date" })).toBe("Scheduled");
  });
});
