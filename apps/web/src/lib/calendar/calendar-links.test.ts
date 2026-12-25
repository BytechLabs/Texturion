import { describe, expect, it } from "vitest";

import { calendarAddLinks } from "./calendar-links";

const FEED = "https://api.example.com/calendar/shown-once/schedule.ics";
const WEBCAL = "webcal://api.example.com/calendar/shown-once/schedule.ics";
const GOOGLE = `https://www.google.com/calendar/render?cid=${encodeURIComponent(WEBCAL)}`;

describe("where a calendar link can be added", () => {
  it.each([
    ["Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0", { google: GOOGLE, apple: null }],
    ["a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605", { google: GOOGLE, apple: WEBCAL }],
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", { google: null, apple: WEBCAL }],
    ["an Android phone", "Mozilla/5.0 (Linux; Android 16; Pixel 9)", { google: null, apple: null }],
  ])("offers what works on %s", (_name, userAgent, links) => {
    expect(calendarAddLinks(FEED, userAgent)).toEqual(links);
  });
});
