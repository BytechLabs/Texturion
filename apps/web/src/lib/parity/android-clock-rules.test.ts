/**
 * An Android phone that no longer gets system updates keeps old clock rules, so the app
 * carries the zones that stopped changing (D281). When a government stops, or starts
 * again, this fails as soon as Node has the new rules, before anybody is an hour late.
 */
import { NANP_TIMEZONES } from "@loonext/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ANDROID = join(
  import.meta.dirname,
  "../../../../android/app/src/main/kotlin/com/loonext/android/core/time/ClockRules.kt",
);

/** What the app says each zone stayed on, in hours. */
const stopped = new Map(
  [...readFileSync(ANDROID, "utf8").matchAll(/"([^"]+)" to ZoneOffset\.ofHours\((-?\d+)\)/gu)]
    .map(([, zone, hours]) => [zone, Number(hours)] as const),
);

function hoursFromUtc(zone: string, day: string): number {
  const at = new Date(`${day}T12:00:00Z`);
  const there = new Date(`${at.toLocaleString("sv-SE", { timeZone: zone }).replace(" ", "T")}Z`);
  return (there.getTime() - at.getTime()) / 3_600_000;
}

/** Whether the clock changed in 2019. The oldest phones we support have the rules of 2018. */
const changedThen = (zone: string) => hoursFromUtc(zone, "2019-01-15") !== hoursFromUtc(zone, "2019-07-15");

describe("the clock rules in the Android app", () => {
  it("hold every zone of a US or Canadian number that stopped changing", () => {
    expect(NANP_TIMEZONES.length).toBeGreaterThan(20);
    const missing = [...NANP_TIMEZONES].filter((zone) => {
      const hours = hoursFromUtc(zone, "2028-01-15");
      return changedThen(zone) && hours === hoursFromUtc(zone, "2028-07-15") && stopped.get(zone) !== hours;
    });
    expect(missing).toStrictEqual([]);
  });

  it("were what each of those clocks showed in the summer of 2026", () => {
    expect(stopped.size).toBeGreaterThan(3);
    for (const [zone, hours] of stopped) expect([zone, hoursFromUtc(zone, "2026-07-15")]).toStrictEqual([zone, hours]);
  });
});
