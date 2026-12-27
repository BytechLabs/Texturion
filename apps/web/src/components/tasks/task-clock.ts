import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { timezoneTitle } from "@/lib/settings/timezone-options";

import { zoneSign } from "./task-when";

/** Now, on the business's clock. A task's times are on it, wherever this device is. */
export interface TaskClock {
  now: Date;
  /** Left out, it is the device's own, until the workspace has loaded. */
  timeZone?: string;
}

export function useTaskClock(now = new Date()): TaskClock {
  return { now, timeZone: useCompany().data?.timezone };
}

/** "Pacific Time", where the reader's own clock says something else. It stands where times are picked and planned (D266). */
export function useZoneElsewhere(): string | null {
  const t = useT();
  const { now, timeZone } = useTaskClock();
  return timeZone && zoneSign(now, t.locale, timeZone) !== null ? timezoneTitle(timeZone, t.locale) : null;
}
