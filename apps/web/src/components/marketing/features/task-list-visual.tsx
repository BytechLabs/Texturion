/**
 * The /features/tasks product picture: the app's one list, grouped by day.
 *
 * Each row keeps the customer's own words under it, because that link is what
 * the page is about (D64). It is product content, so every colour is an app
 * token and it belongs inside <PanelFrame>.
 */

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { tasksCopy } from '@/i18n/marketing/tasks';
import type { TasksCopy } from '@/i18n/marketing/tasks';
import { Check, MessageSquare, Phone } from "lucide-react";

import { cn } from "@/lib/utils";

interface Row {
  title: string;
  /** What the customer said. */
  source: string;
  from: "text" | "call";
  owner: string;
  address?: string;
  done?: boolean;
}

interface Group {
  heading: string;
  rows: Row[];
}

const groups = (copy: TasksCopy): Group[] => [
  {
    heading: copy.listToday,
    rows: [{
      title: copy.listRowHeater,
      source: copy.listSourceHeater,
      from: "text",
      owner: "DK",
      address: copy.listAddressHeater,
    }],
  },
  {
    heading: copy.listTuesday,
    rows: [{ title: copy.listRowQuote, source: copy.listSourceQuote, from: "call", owner: "PR" }],
  },
  {
    heading: copy.listDone,
    rows: [{ title: copy.listRowDrain, source: copy.listSourceDrain, from: "text", owner: "MO", done: true }],
  },
];

function TaskRow({ row }: { row: Row }) {
  const SourceIcon = row.from === "call" ? Phone : MessageSquare;
  return (
    <div className="flex items-start gap-2.5">
      <span
        aria-hidden
        className={cn(
          "mt-px flex size-4 shrink-0 items-center justify-center rounded-full border",
          row.done ? "border-app-ink bg-app-ink text-app-paper" : "border-app-muted-2",
        )}
      >
        {row.done && <Check className="size-2.5" strokeWidth={3} />}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-[12.5px] font-semibold leading-[1.35] text-app-ink",
            row.done && "text-app-muted line-through",
          )}
        >
          {row.title}
        </p>
        {row.address && (
          <p className="mt-0.5 text-[11px] leading-[1.45] text-app-muted">{row.address}</p>
        )}
        <p className="mt-0.5 flex items-start gap-1 text-[11px] leading-[1.45] text-app-muted">
          <SourceIcon className="mt-0.5 size-2.5 shrink-0" strokeWidth={2} aria-hidden />
          <span className="line-clamp-1">&ldquo;{row.source}&rdquo;</span>
        </p>
      </div>
      <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-app-tint text-[9px] font-medium text-app-olive-deep">
        {row.owner}
      </span>
    </div>
  );
}

export function TaskListVisual({
  className,
  locale = "en",
}: {
  className?: string;
  locale?: MarketingLocale;
}) {
  return (
    <div className={cn("space-y-4 p-4 sm:p-5", className)}>
      {groups(tasksCopy(locale)).map((group) => (
        <div key={group.heading}>
          <p className="mb-2 text-[12.5px] font-semibold text-app-ink">{group.heading}</p>
          {group.rows.map((row) => (
            <TaskRow key={row.title} row={row} />
          ))}
        </div>
      ))}
    </div>
  );
}
