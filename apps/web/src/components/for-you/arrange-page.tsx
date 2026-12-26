"use client";

import { LAYOUT_PANEL_IDS } from "@loonext/shared";
import type { LayoutEntry, LayoutPanelId, PanelSize } from "@loonext/shared";
import { GripVertical } from "lucide-react";
import { useRef, useState } from "react";

import { PANEL_LABEL_KEYS, PANEL_SIZE_KEYS } from "@/components/for-you/panel-catalogue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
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
 * #736: the page as one list, in its order. Each row is dragged to its place,
 * or moved from what pressing its handle opens, and says whether it is a line,
 * stays open, or isn't there. Beside the page on a computer, which changes as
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
  const [menuOf, setMenuOf] = useState<LayoutPanelId | null>(null);
  const shown = new Map(entries.map(({ id, size }) => [id, size]));
  const ids = entries.map(({ id }) => id);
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
    else if (dragged && ids.length > 1) setMenuOf(dragged.id);
    setDragged(null);
  };

  const sizes: PanelSize[] = hasWidths ? ["line", "third", "two_thirds"] : ["line", "third"];
  // The widest choice here stands for any wider one that was saved, which it keeps.
  const widest = sizes.at(-1);
  const options = (size: PanelSize | undefined) => [
    ...sizes.map((option) => ({
      value: option === widest && size && !sizes.includes(size) ? size : option,
      label: t(PANEL_SIZE_KEYS[option]),
    })),
    { value: "hidden", label: t("inbox.forYouSizeHidden") },
  ];
  const picker = (id: LayoutPanelId) => (
    <SimpleSelect
      size="sm"
      // One on every row, so it is the words and their arrow alone.
      className="-mr-3 w-auto shrink-0 border-transparent bg-transparent text-app-muted shadow-none"
      ariaLabel={t("inbox.forYouHowItShows", { panel: t(PANEL_LABEL_KEYS[id]) })}
      value={shown.get(id) ?? "hidden"}
      onValueChange={(value) => onShow(id, value as PanelShows)}
      options={options(shown.get(id))}
    />
  );

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="app-scope w-full gap-0 overflow-y-auto border-app-line bg-app-paper p-0 sm:max-w-md" aria-describedby={undefined}>
        <SheetHeader className="px-4 pb-2 pt-4">
          <SheetTitle>{t("inbox.forYouEditLayout")}</SheetTitle>
        </SheetHeader>
        <ul ref={list} className="divide-y divide-app-line-soft">
          {order.map((id) => {
            const panel = t(PANEL_LABEL_KEYS[id]);
            return (
              <li
                key={id}
                className={cn("flex min-h-14 items-center gap-1 bg-app-paper pl-1 pr-4", menuOf === id && "bg-app-hover", dragged?.id === id && "relative bg-app-hover app-shadow-float")}
              >
                <DropdownMenu open={menuOf === id} onOpenChange={(isOpen) => setMenuOf(isOpen ? id : null)}>
                  <DropdownMenuTrigger
                    aria-label={t("inbox.forYouMovePanel", { panel })}
                    onPointerDown={(event) => {
                      // Its menu waits for the finger to lift, in case it is dragged.
                      event.preventDefault();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      setDragged({ id, to: ids.indexOf(id) });
                    }}
                    onPointerMove={(event) => dragged && drag(id, event.clientY)}
                    onPointerUp={drop}
                    onPointerCancel={() => setDragged(null)}
                    onKeyDown={(event) => {
                      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
                      const target = step && ids[ids.indexOf(id) + step];
                      if (!target) return;
                      event.preventDefault();
                      onMoveTo(id, target);
                      // Its row has moved, which takes the focus off it.
                      const handle = event.currentTarget;
                      requestAnimationFrame(() => handle.focus());
                    }}
                    className="grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-app-ctrl text-app-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
                  >
                    <GripVertical className="size-4" strokeWidth={1.75} aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {id !== ids[0] && <DropdownMenuItem onSelect={() => onMoveTo(id, ids[ids.indexOf(id) - 1])}>{t("inbox.forYouMoveUp")}</DropdownMenuItem>}
                    {id !== ids.at(-1) && <DropdownMenuItem onSelect={() => onMoveTo(id, ids[ids.indexOf(id) + 1])}>{t("inbox.forYouMoveDown")}</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
                <span className="min-w-0 flex-1 text-[14px] font-medium text-app-ink">{panel}</span>
                {picker(id)}
              </li>
            );
          })}
          {LAYOUT_PANEL_IDS.filter((id) => !shown.has(id)).map((id) => (
            <li key={id} className="flex min-h-14 items-center gap-1 pl-13 pr-4">
              <span className="min-w-0 flex-1 text-[14px] text-app-muted">{t(PANEL_LABEL_KEYS[id])}</span>
              {picker(id)}
            </li>
          ))}
        </ul>
        <div className="border-t border-app-line-soft p-4">
          <Button variant="outline" size="sm" onClick={() => onReset()}>{t("inbox.forYouResetLayout")}</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
