"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ActivityTimeline } from "@/components/activity/activity-timeline";
import { useT } from "@/i18n/provider";
import { reducedMotionScrollBehavior } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * What changed on a task, and the texts and calls about it, newest first. Few
 * people need it, so it is one closed row until somebody asks (D245).
 */
export function TaskLog({ taskId }: { taskId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  // The row is the last thing on the page, so what it opens would be below the edge.
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "nearest" });
  }, [open]);
  return (
    <section ref={ref} className="scroll-mb-5">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-2 rounded-app-ctrl px-2 text-left text-sm font-semibold text-app-ink transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex-1">{t("thread.whatHappened")}</span>
          <ChevronDown className={cn("size-4 shrink-0 text-app-muted-2 transition-transform duration-150", open && "rotate-180")} strokeWidth={1.75} aria-hidden />
        </button>
      </h2>
      {open && <ActivityTimeline recordType="task" recordId={taskId} compact hideHeading />}
    </section>
  );
}
