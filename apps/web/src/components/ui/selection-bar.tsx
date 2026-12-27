"use client";

import { Loader2, MoreHorizontal, X } from "lucide-react";
import { useEffect } from "react";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RecordMenuItems } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import { visibleActions } from "@/lib/record-actions/types";
import type { RecordAction } from "@/lib/record-actions/types";
import { cn } from "@/lib/utils";

/** The tint of a picked row, on every list. The tick beside it says the same. */
export const PICKED_ROW_CLASS = "bg-app-hover hover:bg-app-hover";

/** Tells the page while a list shows its bar, so the header's buttons can step aside. */
export function useReportPicking(picking: boolean, onPickingChange?: (picking: boolean) => void) {
  useEffect(() => {
    onPickingChange?.(picking);
    return () => onPickingChange?.(false);
  }, [picking, onPickingChange]);
}

/** For the header menu that starts picking: its own button is gone by now, so the bar takes the focus. */
export function focusSelectionBar(event: Event) {
  const leave = document.querySelector<HTMLElement>("[data-slot=selection-bar] button");
  if (!leave) return;
  event.preventDefault();
  leave.focus();
}

/** What people do most with the picked rows: one press, or one menu to choose from. */
export type SelectionMainAction = {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
} & ({ onPress: () => void } | { choices: ReactNode });

/**
 * What can be done to the picked rows of a list: leave, how many, one main action,
 * and a menu with the rest. There is no slot for a second button, so the bar is
 * always one row. It lies over the foot of the list, so picking the first row moves
 * nothing.
 *
 * Put it before the list, in the same flex column: `order-last` draws it at the
 * foot, and the keyboard still reaches it without going through every row.
 */
export function SelectionBar({
  count,
  onLeave,
  main,
  actions = [],
  pending = false,
  className,
}: {
  /** Null when the number isn't known, for everything a filter matches. */
  count: number | null;
  onLeave: () => void;
  main?: SelectionMainAction;
  /** The rest, behind the ⋯ button. */
  actions?: readonly RecordAction[];
  pending?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <div
      data-slot="selection-bar"
      className={cn(
        "sticky bottom-2 z-20 order-last flex items-center gap-1 rounded-lg border bg-popover p-1.5 shadow-lg",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("inbox.bulkClearSelectionAria")}
        disabled={pending}
        onClick={onLeave}
      >
        <X className="size-4" strokeWidth={1.75} aria-hidden />
      </Button>
      <span aria-live="polite" className="min-w-0 flex-1 truncate text-sm font-medium tabular-nums">
        {count === null ? t("inbox.bulkSelectedAllMatching") : t("inbox.bulkSelectedCount", { count })}
      </span>
      {main && <MainAction main={main} pending={pending} />}
      {visibleActions(actions).length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t("thread.moreActions")} disabled={pending}>
              <MoreHorizontal strokeWidth={1.75} aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <RecordMenuItems actions={actions} variant="dropdown" />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function MainAction({ main, pending }: { main: SelectionMainAction; pending: boolean }) {
  const button = (props: ComponentProps<typeof Button>) => (
    <Button size="sm" disabled={pending || main.disabled} {...props}>
      {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : main.icon}
      {main.label}
    </Button>
  );
  if ("onPress" in main) return button({ onClick: main.onPress });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{button({})}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
        {main.choices}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
