"use client";

import { Copy } from "lucide-react";
import type { MouseEvent } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { formatPhone } from "@/lib/format/phone";
import { cn } from "@/lib/utils";

export const phoneCopyOnHover = "[@media(hover:hover)]:opacity-0 group-hover/phone:opacity-100 group-focus-within/phone:opacity-100";

export function useCopyPhoneNumber() {
  const t = useT();
  return async (number: string) => {
    try {
      await navigator.clipboard.writeText(number);
      toast.success(t("thread.numberCopied"));
    } catch {
      toast.error(t("thread.copyFailed"));
    }
  };
}

export function CopyablePhoneNumber({
  number,
  label = formatPhone(number),
  iconOnly = false,
  inRow = false,
  className,
}: {
  number: string;
  label?: string;
  iconOnly?: boolean;
  /**
   * In a list, where a sign on every row is clutter. With a mouse the sign shows on the row being
   * pointed at (a row with `iconOnly` needs `group/phone`); on a touch screen a tap opens the row,
   * and the number can be copied there.
   */
  inRow?: boolean;
  className?: string;
}) {
  const t = useT();
  const copyLabel = t("recordMenu.copyNumber");
  const copyPhoneNumber = useCopyPhoneNumber();

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    await copyPhoneNumber(number);
  }

  return (
    <button
      type="button"
      className={cn(
        "group/phone tap-target inline-flex select-all items-center gap-1.5 rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        inRow && (iconOnly
          ? cn("hidden [@media(hover:hover)]:inline-flex", phoneCopyOnHover)
          : "[@media(hover:none)]:pointer-events-none"),
        className,
      )}
      aria-label={`${copyLabel}: ${label}`}
      title={copyLabel}
      onClick={(event) => { void copy(event); }}
    >
      {!iconOnly && label}
      <Copy className={cn("size-3.5 shrink-0", !iconOnly && phoneCopyOnHover, inRow && !iconOnly && "[@media(hover:none)]:hidden")} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
