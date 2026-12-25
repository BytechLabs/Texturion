import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * What can be done to the picked rows of a list. It lies over the foot of the
 * list, so picking the first row moves nothing.
 *
 * Put it before the list, in the same flex column: `order-last` draws it at the
 * foot, and the keyboard still reaches it without going through every row.
 */
export function SelectionBar({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      data-slot="selection-bar"
      // The number of picked rows is said only here.
      aria-live="polite"
      className={cn(
        "sticky bottom-2 z-20 order-last flex flex-wrap items-center gap-2 rounded-lg border bg-popover px-3 py-2 shadow-lg",
        className,
      )}
    >
      {children}
    </div>
  );
}
