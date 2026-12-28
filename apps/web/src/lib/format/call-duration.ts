type DurationUnit = "hours" | "minutes" | "seconds";

const unitAbbreviation: Record<DurationUnit, string> = {
  hours: "hr",
  minutes: "min",
  seconds: "sec",
};

/**
 * "58 sec" / "4 min" / "3 hr 3 min": how long an answered call lasted, never how long it rang.
 *
 * Seconds only under a minute (D285): whether somebody talked at all shows, and the
 * rest is a figure nobody uses. "4m 32s" also stood beside "12m", which means twelve
 * minutes ago. Always rounded down, so it agrees with the clock the call showed.
 *
 * Its own module because `call.ts` imports `@/i18n/provider`. A server
 * component importing `call.ts` makes the provider a client reference, and
 * Next ships it, with the whole two-language app catalogue, to that page. The
 * marketing thread demos need only this function.
 */
export function formatCallDuration(
  seconds: number,
  formatUnit: (unit: DurationUnit, count: number) => string =
    (unit, count) => `${count} ${unitAbbreviation[unit]}`,
): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  if (hours > 0) {
    const shownHours = formatUnit("hours", hours);
    return minutes === 0 ? shownHours : `${shownHours} ${formatUnit("minutes", minutes)}`;
  }
  return minutes === 0 ? formatUnit("seconds", whole) : formatUnit("minutes", minutes);
}
