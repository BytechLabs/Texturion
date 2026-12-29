import { Voicemail } from "lucide-react";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { threadDemoCopy } from '@/i18n/marketing/thread-demo';
import type { ThreadDemoCopy } from '@/i18n/marketing/thread-demo';
import { formatCallDuration } from "@/lib/format/call-duration";
import { cn } from "@/lib/utils";

/** Status pill, the app's real tint grammar (inbox/status-pill.tsx): New =
 *  petrol tint, Open = sky, Waiting = amber, Closed = plain secondary. */
const PILL_STYLES = {
  new: "bg-primary/10 text-teal-800 dark:bg-primary/15 dark:text-primary",
  open: "bg-info/10 text-sky-700 dark:bg-info/15 dark:text-info",
  waiting: "bg-warning/10 text-amber-800 dark:bg-warning/15 dark:text-warning",
  closed: "bg-secondary text-stone-600 dark:text-muted-foreground",
} as const;

const pillLabels = (copy: ThreadDemoCopy) =>
  ({
    new: copy.statusNew,
    open: copy.statusOpen,
    waiting: copy.statusWaiting,
    closed: copy.statusClosed,
  }) as const;

export function DemoStatusPill({
  status,
  className,
  locale = "en",
}: {
  status: keyof typeof PILL_STYLES;
  className?: string;
  locale?: MarketingLocale;
}) {
  const labels = pillLabels(threadDemoCopy(locale));
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4",
        PILL_STYLES[status],
        className,
      )}
    >
      {labels[status]}
    </span>
  );
}

/** The trade examples show a transcript only, so this is a duration, not a play button. */
export function VoicemailPill({ seconds, copy }: { seconds: number; copy: ThreadDemoCopy }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-app-ink">
      <Voicemail className="size-4" strokeWidth={1.75} aria-hidden />
      {copy.voicemail} ({formatCallDuration(seconds)})
    </span>
  );
}
