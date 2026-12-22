import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/** The mark on a card or row you choose one of: an empty ring, filled with a check once chosen. */
export function SelectDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-muted-foreground",
      )}
    >
      {on ? <Check className="size-3" strokeWidth={3} /> : null}
    </span>
  );
}

/** The outline and tint of a card you choose one of, to go with its `SelectDot`. */
export function choiceSurface(on: boolean): string {
  return on
    ? "border-primary bg-accent/40 ring-1 ring-primary"
    : "border-border hover:border-muted-foreground";
}
