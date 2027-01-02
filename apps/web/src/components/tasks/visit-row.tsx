"use client";

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

const WORDS = "min-w-0 flex-1 py-2.5 pr-3";

/** A visit in a list that is about to be saved. The tick takes it along or leaves it out, and pressing the rest changes it. */
export function VisitRow({ id, title, isOn = true, onToggle, onOpen, children }: {
  id: string;
  /** What the tick is for. */
  title: string;
  /** Off, nothing happens to it. */
  isOn?: boolean;
  /** Left out where there is nothing to choose between. */
  onToggle?: (isOn: boolean) => void;
  /** Left out for one that this list can't change. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  const tick = `tick-${id}`;
  return (
    <li className={cn(
      "flex items-stretch rounded-md text-app-ink transition-colors",
      isOn ? "bg-app-tint hover:has-[>button:hover]:bg-app-tint-line" : "bg-app-inset hover:has-[>button:hover]:bg-app-hover",
    )}>
      {onToggle && (
        <label htmlFor={tick} className="flex cursor-pointer items-start py-3 pr-3 pl-3.5">
          <Checkbox id={tick} checked={isOn} aria-label={title} onCheckedChange={(checked) => onToggle(checked === true)} />
        </label>
      )}
      {onOpen ? (
        <button type="button" id={`visit-${id}`} onClick={onOpen}
          className={cn(WORDS, "flex items-center gap-2 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", !onToggle && "pl-3")}>
          <span className="min-w-0 flex-1">{children}</span>
          <ChevronRight className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
        </button>
      ) : <div className={cn(WORDS, !onToggle && "pl-3")}>{children}</div>}
    </li>
  );
}

/** Back from changing a visit, the list stands where it was left, with that visit in view. */
export function showVisit(event: Event, id: string | undefined) {
  const visit = id === undefined ? null : document.querySelector<HTMLElement>(`#visit-${CSS.escape(id)}`);
  if (!visit) return;
  event.preventDefault();
  visit.focus({ preventScroll: true });
  visit.scrollIntoView({ block: "center" });
}
