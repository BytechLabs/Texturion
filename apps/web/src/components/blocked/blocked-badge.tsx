"use client";

import { Ban } from "lucide-react";

import { useT } from "@/i18n/provider";

/** The one sign for a blocked number, wherever a call or a customer is shown. */
export function BlockedBadge() {
  const t = useT();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
      <Ban className="size-3" strokeWidth={2.25} aria-hidden />
      {t("blockedNumbers.blockedBadge")}
    </span>
  );
}
