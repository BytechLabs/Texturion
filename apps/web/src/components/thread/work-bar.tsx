"use client";

import { CalendarClock, ChevronDown } from "lucide-react";

import { LEAD_TONES } from "@/components/thread/lead-tone";
import { NextStep } from "@/components/thread/use-money";
import type { LeadLine } from "@/components/thread/use-work";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * The line under a customer's name (D241). It says the one thing that needs
 * somebody now, with the one button for it, in a colour that says which kind it
 * is, and slides in when that changes. With nothing pressing it says quietly
 * what comes next, and with nothing open it isn't there. Pressing it anywhere
 * else opens everything behind it.
 */
export function WorkBar({ lead, onOpen }: { lead: LeadLine | null; onOpen: () => void }) {
  const t = useT();
  if (!lead) return null;
  return (
    <div
      className={cn(
        "relative flex min-h-12 shrink-0 items-center gap-2 border-b border-app-line px-4 py-2 transition-colors",
        LEAD_TONES[lead.tone],
      )}
    >
      <button
        type="button"
        aria-label={t("thread.openWorkAria", { line: [lead.title, lead.detail].filter(Boolean).join(", ") })}
        onClick={onOpen}
        className="absolute inset-0 transition-colors hover:bg-app-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <span key={lead.id} className="app-motion-message-in pointer-events-none min-w-0 flex-1" role="status">
        <span className={cn("line-clamp-2 break-words tabular-nums leading-snug", lead.quiet ? "text-[14px]" : "text-[15px] font-semibold")}>
          {lead.title}
        </span>
        {lead.detail && (
          <span className="block truncate text-[13px] opacity-80">
            {lead.visit && <CalendarClock className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={2} aria-hidden />}
            {lead.detail}
          </span>
        )}
      </span>
      {lead.action && (
        <span className="relative shrink-0">
          <NextStep {...lead.action} tone={lead.tone} />
        </span>
      )}
      <ChevronDown className="pointer-events-none size-4 shrink-0 opacity-70" strokeWidth={1.75} aria-hidden />
    </div>
  );
}
