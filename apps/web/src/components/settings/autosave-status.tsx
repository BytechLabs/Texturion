"use client";

import { useT } from "@/i18n/provider";
import type { AutosaveState } from "@/lib/hooks/use-debounced-autosave";
import { cn } from "@/lib/utils";

/** Whether what was typed went through. Its space is kept, so nothing moves. */
export function AutosaveStatus({ state }: { state: AutosaveState }) {
  const t = useT();
  return (
    <p
      aria-live="polite"
      className={cn(
        "min-h-3 min-w-16 shrink-0 text-right text-xs text-muted-foreground transition-opacity duration-150",
        state === "saving" || state === "saved" ? "opacity-100" : "opacity-0",
      )}
    >
      {state === "saving" && t("common.saving")}
      {state === "saved" && t("common.saved")}
    </p>
  );
}
