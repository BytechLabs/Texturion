"use client";

import { nextMorning, SCHEDULED_PRESET_HOUR } from "@loonext/shared";
import { Moon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import type { DestinationClock } from "@/lib/api/types";
import { formatCompactWallHour } from "@/lib/format/time";

const LINES = {
  contact: "thread.theirTimeSet",
  area_code: "thread.theirTimeAreaCode",
  company: "thread.theirTimeUnknown",
} as const satisfies Record<DestinationClock["source"], MessageKey>;

/**
 * #225 — "9:42pm their time", above the composer, and only when it matters.
 *
 * A reply inside a thread the customer started is reply-exempt and we do not
 * block it: a trade owner texting their own customer back at 9:15pm is their
 * call, and refusing would be us overriding a judgement that is theirs to
 * make. But they should know they are doing it. Most people have no idea what
 * time it is in a 613 area code, and finding out from an annoyed customer is
 * the expensive way.
 *
 * SHOWN ONLY WHEN IT IS ACTUALLY QUIET THERE, and only once there is something
 * to send. A clock that sits on screen all day is furniture, and furniture is
 * not read. This appears when the answer would change what somebody does, and
 * is absent the rest of the time.
 *
 * #539: an area code is a guess that can be wrong, because a mobile keeps its
 * code when its owner moves. So the line says when it is guessing and links to
 * the contact, where the guess is corrected.
 *
 * Beside it, one press sends the text in their morning instead.
 */
export function TheirTime({
  clock,
  contactId,
  onSendAt,
}: {
  clock: DestinationClock | null;
  /** The contact to correct, or null for somebody who can't edit contacts. */
  contactId: string | null;
  /** Sends what is written at that time. Undefined while it can't be sent. */
  onSendAt?: (sendAtIso: string) => void;
}) {
  const t = useT();
  if (!clock?.quiet) return null;

  return (
    <div className="flex items-center gap-3 px-1 pb-2">
      <p className="flex min-w-0 flex-1 items-start gap-1.5 text-[13px] text-app-ink">
        <Moon
          className="mt-0.5 size-3.5 shrink-0"
          strokeWidth={1.75}
          aria-hidden
        />
        <span>
          {t(LINES[clock.source], { time: formatCompactWallHour(clock.local_hour, t.locale) })}
          {clock.source !== "contact" && contactId !== null && (
            <>
              {" "}
              <Link href={`/contacts/${contactId}?edit=timezone`} className="tap-target underline underline-offset-2">
                {t("thread.setTheirTimezone")}
              </Link>
            </>
          )}
        </span>
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0"
        disabled={!onSendAt}
        onClick={() => onSendAt?.(nextMorning(new Date(), clock.timezone).toISOString())}
      >
        {t("thread.sendAtTime", { time: formatCompactWallHour(SCHEDULED_PRESET_HOUR, t.locale) })}
      </Button>
    </div>
  );
}
