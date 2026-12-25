"use client";

import { ChevronDown } from "lucide-react";

import { PAID_BY_HAND } from "@loonext/shared";
import type { PaidByHand } from "@loonext/shared";

import { PAID_BY_KEYS } from "@/components/thread/payment-line";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";

/** "Paid", and the ways somebody hands over money. */
export function MarkPaidMenu({
  about,
  label,
  variant = "outline",
  disabled,
  onPick,
}: {
  /** What the button is about, said to a screen reader. Not needed with a `label`. */
  about?: { amount: string; description: string };
  /** What the button says when it isn't "Paid". */
  label?: string;
  variant?: "default" | "outline";
  disabled?: boolean;
  onPick: (paidBy: PaidByHand) => void;
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={variant}
          size="sm"
          disabled={disabled}
          aria-label={about && t("payments.markPaidAria", about)}
        >
          {label ?? t("payments.markPaid")}
          <ChevronDown strokeWidth={1.75} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {PAID_BY_HAND.map((way) => (
          <DropdownMenuItem key={way} onSelect={() => onPick(way)}>
            {t(PAID_BY_KEYS[way])}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
