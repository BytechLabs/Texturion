"use client";

import { LAYOUT_PANEL_IDS } from "@loonext/shared";
import type { LayoutEntry, LayoutPanelId, PanelSize } from "@loonext/shared";
import { ChevronDown, GripVertical } from "lucide-react";
import { useRef, useState } from "react";

import { PANEL_LABEL_KEYS, PANEL_SIZE_KEYS } from "@/components/for-you/panel-catalogue";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/i18n/provider";
import { useHasTeammates } from "@/lib/api/team";
import { useIsXl } from "@/lib/use-is-xl";
import { cn } from "@/lib/utils";

/** How a panel shows, or that it doesn't. */
export type PanelShows = PanelSize | "hidden";

export interface Arranging {
  /** Puts a panel where another stands. */
  onMoveTo: (id: LayoutPanelId, target: LayoutPanelId) => void;
  onShow: (id: LayoutPanelId, shows: PanelShows) => void;
  onReset: () => void;
}

/**
 * #736: the page as one list, in its order. Each row is dragged to its place, and
 * says whether it is a line, stays open, or isn't there. Pressing those words
 * changes that, or moves the row without a drag. Beside the page on a computer, which changes as
 * they go.
 */
export function ArrangePage({
  open,
  onClose,
  entries,
  onMoveTo,
  onShow,
  onReset,
}: Arranging & {
  open: boolean;
  onClose: () => void;
  entries: readonly LayoutEntry[];
}) {
  const t = useT();
  // Only a computer has room for a panel to be wide in.
  const hasWidths = useIsXl();
  const list = useRef<HTMLUListElement>(null);
  const [dragged, setDragged] = useState<{ id: LayoutPanelId; to: number } | null>(null);
  const hasTeammates = useHasTeammates();
  // Every task of somebody who works alone is theirs.
  const isThere = (id: LayoutPanelId) => id !== "unassigned" || hasTeammates;
  const shown = new Map(entries.map(({ id, size }) => [id, size]));
  const ids = entries.map(({ id }) => id).filter((id) => isThere(id));
  const order = dragged
    ? ids.filter((id) => id !== dragged.id).toSpliced(dragged.to, 0, dragged.id)
    : ids;

  const drag = (id: LayoutPanelId, pointerY: number) => {
    const rows = [...(list.current?.children ?? [])];
    const to = rows.findIndex((row) => pointerY < row.getBoundingClientRect().bottom);
    if (to !== -1 && to < ids.length) setDragged({ id, to });
  };
  const drop = () => {
    if (dragged && ids[dragged.to] !== dragged.id) onMoveTo(dragged.id, ids[dragged.to]);
    setDragged(null);
  };

  const sizes: PanelSize[] = hasWidths ? ["line", "third", "two_thirds"] : ["line", "third"];
  // The widest choice here stands for any wider one that was saved, which it keeps.
  const widest = sizes.at(-1);
  const shownAs = (id: LayoutPanelId): PanelShows => shown.get(id) ?? "hidden";
  const options = (id: LayoutPanelId): { value: PanelShows; label: string }[] => [
    ...sizes.map((option) => {
      const saved = shown.get(id);
      return {
        value: option === widest && saved && !sizes.includes(saved) ? saved : option,
        label: t(PANEL_SIZE_KEYS[option]),
      };
    }),
    { value: "hidden", label: t("inbox.forYouSizeHidden") },
  ];
  const menu = (id: LayoutPanelId) => {
    const at = ids.indexOf(id);
    const choices = options(id);
    const howShown = choices.find(({ value }) => value === shownAs(id))?.label;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={[t("inbox.forYouHowItShows", { panel: t(PANEL_LABEL_KEYS[id]) }), howShown].join(", ")}
          className="-mr-2 flex min-h-11 shrink-0 items-center gap-1 rounded-app-ctrl px-2 text-[14px] text-app-muted outline-none hover:text-app-ink focus-visible:ring-2 focus-visible:ring-ring"
        >
          {howShown}
          <ChevronDown className="size-4" strokeWidth={1.75} aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={shownAs(id)} onValueChange={(value) => onShow(id, value as PanelShows)}>
            {choices.map(({ value, label }) => (
              <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {at !== -1 && ids.length > 1 && <DropdownMenuSeparator />}
          {at > 0 && (
            <DropdownMenuItem onSelect={() => onMoveTo(id, ids[at - 1])}>{t("inbox.forYouMoveUp")}</DropdownMenuItem>
          )}
          {at !== -1 && at < ids.length - 1 && (
            <DropdownMenuItem onSelect={() => onMoveTo(id, ids[at + 1])}>{t("inbox.forYouMoveDown")}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        className="app-scope w-full gap-0 overflow-y-auto border-app-line bg-app-paper p-0 sm:max-w-md"
        aria-describedby={undefined}
        // On the page itself, or the first row looks picked before anything is pressed.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
        }}
      >
        <SheetHeader className="px-4 pb-2 pt-4">
          <SheetTitle>{t("inbox.forYouEditLayout")}</SheetTitle>
        </SheetHeader>
        <ul ref={list} className="divide-y divide-app-line-soft">
          {order.map((id) => {
            const panel = t(PANEL_LABEL_KEYS[id]);
            return (
              <li
                key={id}
                className={cn("flex min-h-14 items-center gap-1 bg-app-paper pl-1 pr-4", dragged?.id === id && "relative bg-app-hover app-shadow-float")}
              >
                {/* Its menu moves it too, for anybody who can't drag. */}
                <span
                  aria-hidden
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setDragged({ id, to: ids.indexOf(id) });
                  }}
                  onPointerMove={(event) => dragged && drag(id, event.clientY)}
                  onPointerUp={drop}
                  onPointerCancel={() => setDragged(null)}
                  className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-app-muted active:cursor-grabbing"
                >
                  <GripVertical className="size-4" strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1 text-[14px] font-medium text-app-ink">{panel}</span>
                {menu(id)}
              </li>
            );
          })}
          {LAYOUT_PANEL_IDS.filter((id) => isThere(id) && !shown.has(id)).map((id) => (
            <li key={id} className="flex min-h-14 items-center gap-1 pl-13 pr-4">
              <span className="min-w-0 flex-1 text-[14px] text-app-muted">{t(PANEL_LABEL_KEYS[id])}</span>
              {menu(id)}
            </li>
          ))}
        </ul>
        <div className="space-y-3 border-t border-app-line-soft p-4">
          <p className="text-[13px] text-app-muted">{t("inbox.forYouEmptyPart")}</p>
          <Button variant="outline" size="sm" onClick={() => onReset()}>{t("inbox.forYouResetLayout")}</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
