import { useT } from "@/i18n/provider";
import type { AlertPause } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/format/time";

/** Whether the workspace has used up a day's alerts, by push, by email or both. */
export function isAlertsPaused(pause: AlertPause | undefined): pause is AlertPause {
  return pause !== undefined && (pause.push_paused || pause.email_paused);
}

/**
 * #343: why the alerts went quiet, said to everybody. The owner's email alone left
 * a crew thinking the business had a slow afternoon. With only the emails used up,
 * push still arrives, so it says emails.
 */
export function NotificationPauseNotice({ pause }: { pause: AlertPause }) {
  const t = useT();
  // The company's next midnight, so the time alone says which day.
  const when = formatTimestamp(pause.resets_at, { style: "timeOnly", t }).replaceAll(" ", "\u00A0");
  return (
    <div className="border-b border-border bg-amber-50 px-4 py-2.5 dark:bg-amber-950/30">
      <p className="text-[12.5px] text-amber-900 dark:text-amber-200">
        {t(pause.push_paused ? "misc.alertsPaused" : "misc.alertsPausedEmail", { when })}
      </p>
    </div>
  );
}
