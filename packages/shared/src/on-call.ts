/**
 * #244 — the words and the windows for "who is holding the phone tonight".
 *
 * PRESETS, NOT A DATETIME BUILDER. The decision a contractor is actually making
 * is "Dana has tonight" or "I have the weekend" — not a pair of ISO instants.
 * Asking for start and end datetimes turns a five-second choice into a form,
 * and a form in a van does not get filled in. The same argument #237 made about
 * reminder offsets, for the same reason.
 *
 * Every window is computed in the WORKSPACE's timezone, server-side arithmetic
 * notwithstanding: "tonight" is 6pm where the crew is, not where the phone
 * happens to be roaming.
 */

import type { AfterHoursCalls } from "./number-identity";
import type { SayKey } from "./support";

export type OnCallPreset = "tonight" | "weekend" | "week";

export interface OnCallWindow {
  starts_at: string;
  ends_at: string;
}

/** The choices, in the order a crew thinks of them. */
export const ON_CALL_PRESETS: {
  key: OnCallPreset;
  label: string;
}[] = [
  { key: "tonight", label: "domain.onCallPresetTonight" },
  { key: "weekend", label: "domain.onCallPresetWeekend" },
  { key: "week", label: "domain.onCallPresetWeek" },
];

/** When the evening shift starts and ends, in workspace-local hours. */
export const ON_CALL_EVENING_START_HOUR = 18;
export const ON_CALL_MORNING_END_HOUR = 8;

/**
 * Turn a preset into an actual window.
 *
 * `now` and the returned instants are UTC; `offsetMinutes` is the workspace's
 * offset from UTC at that moment, which the caller resolves. Passing the offset
 * rather than a timezone name keeps this pure and testable in three languages —
 * the hand-ports on Android and iOS do not have to agree about a tz database,
 * only about arithmetic.
 */
export function onCallWindow(
  preset: OnCallPreset,
  now: Date,
  offsetMinutes: number,
): OnCallWindow {
  const local = new Date(now.getTime() + offsetMinutes * 60_000);
  const startOfLocalDay = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  const toUtc = (localMs: number) =>
    new Date(localMs - offsetMinutes * 60_000).toISOString();

  if (preset === "week") {
    return {
      starts_at: now.toISOString(),
      ends_at: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
    };
  }

  if (preset === "weekend") {
    // From the coming Friday evening. If it is ALREADY the weekend, the answer
    // is this one rather than the next — somebody setting a weekend rota on a
    // Saturday morning means today, and booking it eight days out would leave
    // tonight uncovered by the very action taken to cover it.
    const weekday = new Date(startOfLocalDay).getUTCDay(); // 0 = Sunday
    const daysToFriday = weekday === 6 || weekday === 0 ? -(weekday === 6 ? 1 : 2) : 5 - weekday;
    const friday = startOfLocalDay + daysToFriday * 86_400_000;
    return {
      // Begun already, it starts now: backdated, it would lie under a shift put down since.
      starts_at: toUtc(Math.max(local.getTime(), friday + ON_CALL_EVENING_START_HOUR * 3_600_000)),
      ends_at: toUtc(friday + 3 * 86_400_000 + ON_CALL_MORNING_END_HOUR * 3_600_000),
    };
  }

  // Tonight. Past 6pm already, it starts NOW rather than retroactively — a
  // shift that began three hours ago would claim responsibility for a call
  // nobody was holding, and the honest start is the moment somebody accepted
  // it.
  const eveningStart = startOfLocalDay + ON_CALL_EVENING_START_HOUR * 3_600_000;
  const localNow = local.getTime();
  const start = localNow > eveningStart ? localNow : eveningStart;
  return {
    starts_at: toUtc(start),
    ends_at: toUtc(startOfLocalDay + 86_400_000 + ON_CALL_MORNING_END_HOUR * 3_600_000),
  };
}

/**
 * When a choice starts and ends, under its name. "Friday 6 PM" on a Saturday is a day that
 * has passed or one a week away, so the line says the times of this very window.
 */
export function onCallWindowLine(
  window: OnCallWindow,
  now: Date,
  time: (iso: string) => string,
  say: SayKey,
): string {
  const end = time(window.ends_at);
  return new Date(window.starts_at) <= now
    ? say("domain.onCallUntilTime").replace("{end}", end)
    : say("domain.onCallFromTo").replace("{start}", time(window.starts_at)).replace("{end}", end);
}

/**
 * What the card says, in one place. With nobody on call it says
 * {@link nobodyOnCallKey}.
 */
export const ON_CALL_COPY = {
  heading: "settingsMore.onCallTitle",
  /** Somebody is, and this is only ever shown with their name in front. */
  until: "domain.onCallUntil",
  /** A member looking at a card they cannot change. */
  read_only: "domain.onCallReadOnly",
} as const;

/**
 * What happens to a call after hours while nobody is on call. Having no rota is
 * the default, so the line says what it means under the workspace's own setting.
 * With no hours set there is no "after hours" to talk about, and where everyone is rung
 * either way, nobody being on call changes nothing about it.
 */
export function nobodyOnCallKey(input: {
  isAlone: boolean;
  hasHours: boolean;
  afterHoursCalls: AfterHoursCalls;
}): string {
  const goesToVoicemail = input.hasHours && input.afterHoursCalls === "voicemail";
  if (input.isAlone) {
    return goesToVoicemail ? "domain.onCallAloneVoicemail" : "domain.onCallAlone";
  }
  if (!input.hasHours || input.afterHoursCalls === "ring_everyone") return "domain.onCallNobody";
  return goesToVoicemail ? "domain.onCallNobodyVoicemail" : "domain.onCallNobodyRings";
}

/**
 * What being on call changes about a call after hours, said where somebody is
 * chosen. Both other settings ring only the person on call.
 */
export function onCallRingsKey(input: {
  hasHours: boolean;
  afterHoursCalls: AfterHoursCalls;
}): string {
  if (!input.hasHours) return "domain.onCallNoHours";
  return input.afterHoursCalls === "ring_everyone"
    ? "domain.onCallRingsEveryone"
    : "domain.onCallRingsOnlyThem";
}

/** "Dana is on call until 8 AM", assembled in one place, not three. */
export function onCallLine(name: string, until: string, say: SayKey): string {
  return say("domain.onCallLine").replace("{name}", name).replace("{until}", until);
}

/**
 * #244 — the strip on a thread nobody has claimed yet.
 *
 * THE POINT IS THE NAME. "When everyone is notified, no one is accountable" —
 * so the banner exists to turn "somebody should call these people" into
 * "I have this", visible to everybody else who opens the thread.
 *
 * It shows on ANY route into the thread, not just the notification's deep
 * link, because the person best placed to claim it is often not the one who
 * was paged.
 */
export const ALERT_BANNER_COPY = {
  /** Unclaimed. Says what is owed, not what happened. */
  waiting: "domain.onCallBannerWaiting",
  /** The action. First person, because that is what tapping it means. */
  claim: "domain.onCallBannerClaim",
  /** Claimed by somebody else — the sentence that stops a second callback. */
  taken: "domain.onCallBannerTaken",
  /** Claimed by you. Confirms it stuck, and that the others were told. */
  yours: "domain.onCallBannerYours",
} as const;

/** "Sam has this" — one place, so three clients cannot word it differently. */
export function alertTakenLine(name: string, say: SayKey): string {
  return say("domain.onCallTakenLine").replace("{name}", name);
}
