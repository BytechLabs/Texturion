"use client";

import { Ban, MessageCircleOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useT } from "@/i18n/provider";

function SignBadge({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
      <Icon className="size-3" strokeWidth={2.25} aria-hidden />
      {label}
    </span>
  );
}

/** The one sign for a blocked number, wherever a call or a customer is shown. */
export function BlockedBadge() {
  const t = useT();
  return <SignBadge icon={Ban} label={t("blockedNumbers.blockedBadge")} />;
}

/** The one sign for a customer who doesn't want texts, wherever they are shown. */
export function OptedOutBadge() {
  const t = useT();
  return <SignBadge icon={MessageCircleOff} label={t("contacts.optedOut")} />;
}
