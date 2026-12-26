"use client";

import { DASHBOARD_PANEL_IDS } from "@loonext/shared";
import type { DashboardPanelId, LayoutPanelId } from "@loonext/shared";
import { Check, LayoutGrid, Plus, RotateCcw, SlidersHorizontal, X } from "lucide-react";

import { PANEL_LABEL_KEYS, PANEL_NOTE_KEYS } from "@/components/for-you/panel-catalogue";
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

/** Arranging is on: the one filled button, where it was turned on. */
export function DoneArranging({ onDone }: { onDone: () => void }) {
  const t = useT();
  return (
    <Button size="sm" onClick={() => onDone()}>
      <Check className="size-4" strokeWidth={1.75} aria-hidden />
      {t("inbox.forYouDoneEditing")}
    </Button>
  );
}

/** #540's hidden set is still honoured for the five panels the phones can put away. */
export function isHideablePanel(id: LayoutPanelId): id is DashboardPanelId {
  return (DASHBOARD_PANEL_IDS as readonly string[]).includes(id);
}

/** #736: what arranging the page offers beyond each panel's own controls. */
export function LayoutToolbar({
  addable,
  onAdd,
  onReset,
}: {
  addable: readonly LayoutPanelId[];
  onAdd: (id: LayoutPanelId) => void;
  onReset: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-app-card border border-dashed border-app-line bg-app-inset px-4 py-3">
      <p className="mr-auto min-w-0 text-[13px] text-app-muted">{t("inbox.forYouEditingHint")}</p>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm">
            <Plus className="size-4" strokeWidth={1.75} aria-hidden />
            {t("inbox.forYouAddPanel")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          {addable.length === 0 ? (
            <DropdownMenuItem disabled>{t("inbox.forYouAddPanelNone")}</DropdownMenuItem>
          ) : (
            addable.map((id) => (
              <DropdownMenuItem key={id} onSelect={() => onAdd(id)} className="flex-col items-start gap-0.5">
                <span className="text-[13px] font-medium text-app-ink">{t(PANEL_LABEL_KEYS[id])}</span>
                <span className="text-[12px] text-app-muted">{t(PANEL_NOTE_KEYS[id])}</span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="sm" onClick={onReset}>
        <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden />
        {t("inbox.forYouResetLayout")}
      </Button>
    </div>
  );
}
