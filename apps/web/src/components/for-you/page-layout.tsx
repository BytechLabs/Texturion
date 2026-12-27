"use client";

import { DASHBOARD_PANEL_IDS } from "@loonext/shared";
import type { DashboardPanelId, LayoutPanelId } from "@loonext/shared";
import { LayoutGrid, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuChoiceItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";

/** One of the company's numbers, or every one of them for null. */
export interface LineOption {
  id: string | null;
  label: string;
}

/**
 * What the page shows: which number's work, with more than one, and how the
 * rest of it is arranged. Behind one button, because most people never change
 * either.
 */
export function PageOptions({
  lines,
  line,
  onLine,
  onArrange,
}: {
  /** Empty with a single number. */
  lines: readonly LineOption[];
  line: LineOption | undefined;
  onLine: (id: string | null) => void;
  /** Absent until there is a page to arrange. */
  onArrange: (() => void) | undefined;
}) {
  const t = useT();
  if (lines.length === 0) {
    return onArrange && (
      <Button variant="ghost" size="icon" aria-label={t("inbox.forYouEditLayout")} title={t("inbox.forYouEditLayout")} onClick={() => onArrange()}>
        <LayoutGrid className="size-4" strokeWidth={1.75} aria-hidden />
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("inbox.forYouPageOptions")} title={t("inbox.forYouPageOptions")}>
          <SlidersHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-[calc(100vw-2rem)]">
        <DropdownMenuRadioGroup value={line?.id ?? ""} onValueChange={(id) => onLine(id === "" ? null : id)}>
          {lines.map(({ id, label }) => (
            <DropdownMenuChoiceItem key={id} value={id ?? ""}>{label}</DropdownMenuChoiceItem>
          ))}
        </DropdownMenuRadioGroup>
        {onArrange && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onArrange()}>
              <LayoutGrid className="size-4" strokeWidth={1.75} aria-hidden />
              {t("inbox.forYouEditLayout")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Says the page is showing one number's work, and takes that off again. */
export function OnlyThisLine({ label, onClear }: { label: string; onClear: () => void }) {
  const t = useT();
  return (
    <Button variant="secondary" size="sm" className="max-w-full" aria-label={t("inbox.forYouShowAllNumbers", { number: label })} onClick={() => onClear()}>
      <span className="truncate">{label}</span>
      <X className="size-4" strokeWidth={1.75} aria-hidden />
    </Button>
  );
}

/** #540's hidden set is still honoured for the five panels the phones can put away. */
export function isHideablePanel(id: LayoutPanelId): id is DashboardPanelId {
  return (DASHBOARD_PANEL_IDS as readonly string[]).includes(id);
}
