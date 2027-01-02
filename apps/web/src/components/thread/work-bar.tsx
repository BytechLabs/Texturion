"use client";

import { CalendarClock, ChevronRight, TriangleAlert } from "lucide-react";

import { LEAD_TONES } from "@/components/thread/lead-tone";
import { NextStep } from "@/components/thread/next-step";
import type { LeadLine } from "@/components/thread/use-work";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * The line under a customer's name (D245). It says the one thing that needs
 * somebody now, with the one button for it, in a colour that says which kind it
 * is, and slides in when that changes. With nothing pressing it says quietly
 * what comes next, and with nothing open it isn't there. Its words open the
 * customer's page, as the name over it does. A long button, as in French, goes
 * under them rather than cutting them short.
 */
export function WorkBar({ lead, onOpen }: { lead: LeadLine | null; onOpen: () => void }) {
  const t = useT();
  if (!lead) return null;
  // The customer was told another time than the one it has, which is then never cut off.
  const isOutdated = lead.told === "outdated";
  const Sign = isOutdated ? TriangleAlert : CalendarClock;
  return (
    <div
      className={cn(
        "relative flex min-h-12 shrink-0 flex-wrap items-center gap-2 px-4 py-2 transition-colors",
        // A black text scrolling under a black line would look like one shape.
        lead.tone === "plain" ? "border-b border-app-line" : "border-b-4 border-app-thread",
        LEAD_TONES[lead.tone],
      )}
    >
      <button
        type="button"
        aria-label={t("thread.openWorkAria", { line: [lead.title, lead.detail].filter(Boolean).join(", ") })}
        onClick={onOpen}
        className="absolute inset-0 transition-colors hover:bg-app-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      {/* Somebody is going there: "Today 9 AM" and "Due today 9 AM" are told apart before they are read. */}
      {lead.visit && <Sign className="pointer-events-none relative size-5 shrink-0" strokeWidth={2} aria-hidden />}
      <span key={lead.id} className="app-motion-message-in pointer-events-none min-w-0 flex-1 basis-52" role="status">
        <span className={cn("break-words pr-4.5 tabular-nums leading-snug", lead.told ? "block" : "line-clamp-2", lead.quiet ? "text-[14px]" : "text-[15px] font-semibold")}>
          {lead.title}
          {/* Beside the words, as it is beside the name, so it isn't taken for more of the button.
              It takes no room of its own, so it never drops to a line by itself. */}
          <ChevronRight className="-mr-4.5 ml-0.5 inline size-4 align-[-3px] opacity-70" strokeWidth={1.75} aria-hidden />
        </span>
        {lead.detail && (
          <span className={cn("text-[13px]", !lead.warns && "opacity-80", isOutdated ? "block" : "block truncate")}>
            {lead.warns && <TriangleAlert className="mr-1 inline size-3.5 align-[-2px] text-warning" strokeWidth={2} aria-hidden />}
            {lead.detail}
          </span>
        )}
      </span>
      {lead.action && (
        <span className="relative shrink-0">
          <NextStep {...lead.action} tone={lead.tone} />
        </span>
      )}
    </div>
  );
}
