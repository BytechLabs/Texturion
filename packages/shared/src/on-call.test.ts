import { describe, expect, it } from "vitest";

import {
  ALERT_BANNER_COPY,
  alertTakenLine,
  nobodyOnCallKey,
  ON_CALL_COPY,
  ON_CALL_PRESETS,
  onCallLine,
  onCallRingsKey,
  onCallWindow,
  onCallWindowLine,
} from "./on-call";

import { EN as WEB_EN, FR_CA as WEB_FR } from "../../../apps/web/src/i18n/catalog";

/* #228 — this module names keys, so the assertions resolve them. */
function lookUp(table: unknown, key: string, lang: string): string {
  const [section, name] = key.split(".");
  const value = (table as Record<string, Record<string, string>>)[section]?.[name];
  if (typeof value !== "string") throw new TypeError(`no ${lang} for ${key}`);
  return value;
}

const say = (key: string): string => lookUp(WEB_EN, key, "English");
const sayFr = (key: string): string => lookUp(WEB_FR, key, "French");

/** Toronto in August: UTC-4, so a -240 minute offset. */
const TORONTO = -240;

/** Wednesday 2026-08-05, 14:00 local (18:00Z). */
const WEDNESDAY_AFTERNOON = new Date("2026-08-05T18:00:00Z");
/** Wednesday 2026-08-05, 21:00 local (01:00Z Thursday). */
const WEDNESDAY_LATE = new Date("2026-08-06T01:00:00Z");
/** Saturday 2026-08-08, 09:00 local. */
const SATURDAY_MORNING = new Date("2026-08-08T13:00:00Z");

/** The local wall clock a UTC instant lands on, for readable assertions. */
function local(iso: string): string {
  return new Date(new Date(iso).getTime() + TORONTO * 60_000)
    .toISOString()
    .slice(0, 16);
}

describe(onCallWindow, () => {
  it("OW-1: tonight is 6pm to 8am, in the crew's own clock", () => {
    const window = onCallWindow("tonight", WEDNESDAY_AFTERNOON, TORONTO);

    expect(local(window.starts_at)).toBe("2026-08-05T18:00");
    expect(local(window.ends_at)).toBe("2026-08-06T08:00");
  });

  it("OW-2: set after 6pm, it starts NOW rather than retroactively", () => {
    // A shift backdated to 6pm would claim responsibility for three hours
    // nobody was holding — including, potentially, a call that already came in
    // and woke the whole crew. The honest start is when somebody accepted it.
    const window = onCallWindow("tonight", WEDNESDAY_LATE, TORONTO);

    expect(local(window.starts_at)).toBe("2026-08-05T21:00");
    expect(local(window.ends_at)).toBe("2026-08-06T08:00");
  });

  it("OW-3: 'this weekend' set ON the weekend means THIS one", () => {
    // Booking eight days out would leave tonight uncovered by the very action
    // taken to cover it — the failure is silent and lands at 2am.
    const window = onCallWindow("weekend", SATURDAY_MORNING, TORONTO);

    // From now, like a late "tonight": the later start wins, so one dated back to Friday
    // would leave Saturday to whoever was put on call on Friday night.
    expect(window.starts_at).toBe(SATURDAY_MORNING.toISOString());
    expect(local(window.ends_at)).toBe("2026-08-10T08:00");
  });

  it("OW-4: midweek, 'this weekend' is the coming Friday", () => {
    const window = onCallWindow("weekend", WEDNESDAY_AFTERNOON, TORONTO);

    expect(local(window.starts_at)).toBe("2026-08-07T18:00");
    expect(local(window.ends_at)).toBe("2026-08-10T08:00");
  });

  it("OW-5: a week starts now and runs seven days", () => {
    const window = onCallWindow("week", WEDNESDAY_AFTERNOON, TORONTO);

    expect(window.starts_at).toBe(WEDNESDAY_AFTERNOON.toISOString());
    expect(new Date(window.ends_at).getTime()).toBe(
      WEDNESDAY_AFTERNOON.getTime() + 7 * 86_400_000,
    );
  });

  it("OW-6: every window ends after it starts, in every timezone we sell to", () => {
    // The API refuses a backwards window with a 422, so a preset that produced
    // one would be a button that never works — and only in one timezone, which
    // is how it would reach a customer.
    for (const offset of [-480, -420, -360, -300, -240, -210, -180]) {
      for (const preset of ["tonight", "weekend", "week"] as const) {
        for (const day of [3, 4, 5, 6, 7, 8, 9]) {
          const now = new Date(`2026-08-0${day}T13:00:00Z`);
          const window = onCallWindow(preset, now, offset);
          expect(
            new Date(window.ends_at).getTime(),
            `${preset} at offset ${offset} on the ${day}th`,
          ).toBeGreaterThan(new Date(window.starts_at).getTime());
        }
      }
    }
  });
});

describe(onCallWindowLine, () => {
  const line = (preset: "tonight" | "weekend" | "week", now: Date) =>
    onCallWindowLine(onCallWindow(preset, now, TORONTO), now, (iso) => local(iso).slice(5), say);

  it("says both ends of a choice that is still to come", () => {
    expect(line("tonight", WEDNESDAY_AFTERNOON)).toBe("08-05T18:00 to 08-06T08:00");
    expect(line("weekend", WEDNESDAY_AFTERNOON)).toBe("08-07T18:00 to 08-10T08:00");
  });

  it("says only the end of one that starts now", () => {
    expect(line("tonight", WEDNESDAY_LATE)).toBe("Until 08-06T08:00");
    expect(line("weekend", SATURDAY_MORNING)).toBe("Until 08-10T08:00");
    expect(line("week", WEDNESDAY_AFTERNOON)).toBe("Until 08-12T14:00");
  });
});

describe("#228 the on-call copy reads in both languages", () => {
  it("resolves every preset, every line and every banner state", () => {
    const keys = [
      ...ON_CALL_PRESETS.map((preset) => preset.label),
      "domain.onCallFromTo",
      "domain.onCallUntilTime",
      ...Object.values(ON_CALL_COPY),
      ...Object.values(ALERT_BANNER_COPY),
    ];
    for (const key of keys) {
      expect(say(key).length, key).toBeGreaterThan(0);
      expect(sayFr(key).length, key).toBeGreaterThan(0);
      expect(sayFr(key), `${key} is not translated`).not.toBe(say(key));
    }
    expect(keys.length).toBeGreaterThan(11);
  });

  it("gives each preset its own label", () => {
    // Three presets sharing a label would satisfy every assertion above while
    // making the picker unusable.
    const labels = ON_CALL_PRESETS.map((preset) => say(preset.label));
    expect(new Set(labels).size).toBe(ON_CALL_PRESETS.length);
  });

  it("assembles both lines from a template rather than by concatenation", () => {
    // The reason these are template keys: a name and a clause joined with a
    // space is English word order written as code. Asserting the NAME survives
    // and the sentence differs by language is what proves the template is doing
    // the joining rather than the function.
    expect(onCallLine("Dana", "8:00 AM", say)).toContain("Dana");
    expect(onCallLine("Dana", "8:00 AM", say)).toContain("8:00 AM");
    expect(onCallLine("Dana", "8:00 AM", sayFr)).toContain("Dana");
    expect(onCallLine("Dana", "8:00 AM", sayFr)).not.toBe(
      onCallLine("Dana", "8:00 AM", say),
    );

    expect(alertTakenLine("Sam", say)).toContain("Sam");
    expect(alertTakenLine("Sam", sayFr)).toContain("Sam");
    expect(alertTakenLine("Sam", sayFr)).not.toBe(alertTakenLine("Sam", say));
  });

  it("says what an after-hours call does while nobody is on call", () => {
    const line = (input: Partial<Parameters<typeof nobodyOnCallKey>[0]>) =>
      nobodyOnCallKey({
        isAlone: false,
        hasHours: true,
        afterHoursCalls: "on_call_only",
        ...input,
      });
    expect(say(line({}))).toMatch(/ring everyone/);
    // Everyone is rung either way, so that isn't what nobody being on call changes.
    expect(say(line({ afterHoursCalls: "ring_everyone" }))).toBe("Nobody is on call.");
    expect(say(line({ afterHoursCalls: "voicemail" }))).toMatch(/go to voicemail/);
    expect(say(line({ isAlone: true }))).toMatch(/every call comes to you/);
    expect(say(line({ isAlone: true, afterHoursCalls: "voicemail" }))).toMatch(/go to voicemail/);
    // Without hours nothing is after hours, whatever the setting says.
    expect(say(line({ hasHours: false, afterHoursCalls: "voicemail" }))).toBe("Nobody is on call.");
  });

  it("says who an after-hours call rings while somebody is on call", () => {
    const key = (afterHoursCalls: "ring_everyone" | "on_call_only" | "voicemail", hasHours = true) =>
      onCallRingsKey({ hasHours, afterHoursCalls });
    expect(say(key("ring_everyone"))).toMatch(/calls ring everyone/);
    expect(say(key("on_call_only"))).toMatch(/ring only them/);
    expect(key("voicemail")).toBe(key("on_call_only"));
    expect(say(key("voicemail", false))).toMatch(/until your business hours are set/);
    for (const name of [key("ring_everyone"), key("voicemail"), key("voicemail", false)]) {
      expect(sayFr(name)).not.toBe(say(name));
    }
  });
});
