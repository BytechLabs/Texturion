"use client";

import { formatViewCount } from '@loonext/shared';
import type { SavedViewFilters, SavedViewSurface } from '@loonext/shared';
import { Check, ChevronDown, Pencil, Star, Trash2, Users } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useCreateSavedView, useDeleteSavedView, useSavedViewCounts, useSavedViews, useSetDefaultSavedView, useUpdateSavedView } from '@/lib/api/saved-views';
import type { SavedView } from '@/lib/api/saved-views';
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

/**
 * What a list shows, as its title: the list's own queues, then the saved views, then
 * "Save these filters" when the ones on screen aren't saved yet. Renaming, sharing,
 * deleting and opening one by default live in Manage views, which is there once
 * there is a view.
 */
export function ListShownPicker<Queue extends string>({
  surface,
  name,
  queues,
  queue,
  onQueue,
  disabled = false,
  isCurrent,
  onApply,
  currentFilters,
  suggestName,
  hasFilters,
  saveDescription,
  shareNote,
}: {
  surface: SavedViewSurface;
  /** What is being chosen, for a screen reader. */
  name: string;
  queues: readonly { id: Queue; label: string }[];
  queue: Queue;
  /** `leavesView` when a saved view was on, whose filters then go with it. */
  onQueue: (queue: Queue, leavesView: boolean) => void;
  disabled?: boolean;
  /** Whether a saved view's filters are what is on screen. */
  isCurrent: (filters: SavedViewFilters) => boolean;
  onApply: (filters: SavedViewFilters) => void;
  /** The filters on screen, as a view stores them. */
  currentFilters: () => SavedViewFilters;
  /** A name describing the filters on screen, so the save field is never empty. */
  suggestName: () => string;
  /** Something is filtered, so there is something to save. */
  hasFilters: boolean;
  saveDescription: string;
  shareNote: string;
}) {
  const t = useT();
  const { role } = useActiveCompany();
  const views = useSavedViews(surface);
  const rows = useMemo(() => views.data?.data ?? [], [views.data]);
  const [menuOpen, setMenuOpen] = useState(false);
  // The counts sit inside a closed menu, so they are read only while it is pointed at, focused or open.
  const [reaching, setReaching] = useState(false);
  const counts = useSavedViewCounts(
    surface,
    rows.map((view) => view.id),
    rows.length > 0 && (menuOpen || reaching),
  );
  const [saving, setSaving] = useState(false);
  const [managing, setManaging] = useState(false);
  const canShare = role === "owner" || role === "admin";

  const current = rows.find((view) => isCurrent(view.filters));
  const label = current?.name ?? queues.find((entry) => entry.id === queue)?.label;
  const canSave = hasFilters && !current;

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={`${name}: ${label}`}
            className="-ml-1.5 flex min-h-9 min-w-0 items-center gap-1.5 rounded-app-ctrl px-1.5 text-xl font-semibold tracking-tight text-app-ink transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-app-muted data-[state=open]:bg-app-hover"
            onPointerEnter={() => setReaching(true)}
            onPointerLeave={() => setReaching(false)}
            onFocus={() => setReaching(true)}
            onBlur={() => setReaching(false)}
          >
            <span className="truncate">{label}</span>
            <ChevronDown className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {queues.map((entry) => (
            <Choice key={entry.id} chosen={!current && entry.id === queue} onSelect={() => onQueue(entry.id, current !== undefined)}>
              {entry.label}
            </Choice>
          ))}
          {rows.length > 0 && <DropdownMenuSeparator />}
          {rows.map((view) => {
            const count = counts.data?.counts[view.id];
            return (
              <Choice key={view.id} chosen={current?.id === view.id} onSelect={() => onApply(view.filters)}>
                {view.name}
                {count !== undefined && count > 0 && (
                  <span className="ml-2 tabular-nums text-xs text-muted-foreground">{formatViewCount(count)}</span>
                )}
              </Choice>
            );
          })}
          {(canSave || rows.length > 0) && <DropdownMenuSeparator />}
          {canSave && (
            <DropdownMenuItem onSelect={() => setSaving(true)}>{t("inbox.viewsSaveCurrent")}</DropdownMenuItem>
          )}
          {rows.length > 0 && (
            <DropdownMenuItem onSelect={() => setManaging(true)}>{t("inbox.viewsManage")}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <SaveViewDialog
        open={saving}
        onOpenChange={setSaving}
        surface={surface}
        filters={currentFilters}
        suggestName={suggestName}
        canShare={canShare}
        description={saveDescription}
        shareNote={shareNote}
      />
      <ManageViewsDialog
        open={managing}
        onOpenChange={setManaging}
        surface={surface}
        views={rows}
        defaultId={views.data?.defaults[surface] ?? null}
        canShare={canShare}
      />
    </>
  );
}

function Choice({ chosen, onSelect, children }: { chosen: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <DropdownMenuItem role="menuitemradio" aria-checked={chosen} onSelect={onSelect}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {chosen && <Check className="size-4 text-primary" strokeWidth={1.75} aria-hidden />}
    </DropdownMenuItem>
  );
}

function SaveViewDialog({
  open,
  onOpenChange,
  surface,
  filters,
  suggestName,
  canShare,
  description,
  shareNote,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  surface: SavedViewSurface;
  filters: () => SavedViewFilters;
  suggestName: () => string;
  canShare: boolean;
  description: string;
  shareNote: string;
}) {
  const t = useT();
  const create = useCreateSavedView();
  const shareId = useId();
  const shareLabelId = `${shareId}-label`;
  const shareNoteId = `${shareId}-note`;
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastOpen, setLastOpen] = useState(false);

  // Smart Defaults: recomputed each time it opens, so the suggested name
  // describes what is on screen now.
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setName(suggestName());
      setShared(false);
      setError(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("inbox.viewsSave")}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="saved-view-name">{t("inbox.viewNameLabel")}</Label>
            <Input
              id="saved-view-name"
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- The save or rename command opens this field.
              autoFocus
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("inbox.viewNamePlaceholder")}
            />
          </div>
          {canShare && (
            <label
              htmlFor={shareId}
              aria-labelledby={shareLabelId}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3"
            >
              <Checkbox
                id={shareId}
                aria-labelledby={shareLabelId}
                aria-describedby={shareNoteId}
                className="mt-0.5"
                checked={shared}
                onCheckedChange={(checked) => setShared(checked === true)}
              />
              <span className="text-sm">
                <span id={shareLabelId} className="font-medium">
                  {t("inbox.viewShareToggle")}
                </span>
                <span id={shareNoteId} className="mt-0.5 block text-[13px] text-muted-foreground">
                  {shareNote}
                </span>
              </span>
            </label>
          )}
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={name.trim() === "" || create.isPending}
            onClick={() => {
              setError(null);
              create
                .mutateAsync({
                  surface,
                  name: name.trim(),
                  filters: filters(),
                  ...(shared ? { shared: true } : {}),
                })
                .then(() => onOpenChange(false))
                .catch((error_: unknown) => {
                  setError(error_ instanceof ApiError ? error_.message : t("inbox.viewSaveFailed"));
                });
            }}
          >
            {create.isPending ? t("common.saving") : t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Every view's settings in one place. Deleting your own view is immediate,
 * since rebuilding it is two taps; deleting a shared one asks first, because it
 * removes a screen the rest of the crew may open every morning.
 */
function ManageViewsDialog({
  open,
  onOpenChange,
  surface,
  views,
  defaultId,
  canShare,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  surface: SavedViewSurface;
  views: SavedView[];
  defaultId: string | null;
  canShare: boolean;
}) {
  const t = useT();
  const setDefault = useSetDefaultSavedView();
  const update = useUpdateSavedView();
  const remove = useDeleteSavedView();
  const [renaming, setRenaming] = useState<SavedView | null>(null);
  const [deleting, setDeleting] = useState<SavedView | null>(null);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("inbox.viewsManage")}</DialogTitle>
          </DialogHeader>
          <ul className="divide-y rounded-lg border">
            {views.map((view) => {
              const isDefault = view.id === defaultId;
              const canManage = view.shared ? canShare : true;
              return (
                <li key={view.id} className="flex items-center gap-1 py-1 pl-3 pr-1">
                  {view.shared && (
                    <Users
                      className="size-3.5 shrink-0 text-muted-foreground"
                      strokeWidth={1.75}
                      aria-label={t("inbox.viewSharedAria")}
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm">{view.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={isDefault}
                    aria-label={t(
                      isDefault ? "inbox.viewStopOpeningHere" : "inbox.viewOpenHereByDefault",
                    )}
                    title={t(isDefault ? "inbox.viewStopOpeningHere" : "inbox.viewOpenHereByDefault")}
                    onClick={() =>
                      void setDefault.mutateAsync({ surface, view_id: isDefault ? null : view.id })
                    }
                  >
                    <Star
                      className={cn("size-4", isDefault && "text-primary")}
                      strokeWidth={1.75}
                      fill={isDefault ? "currentColor" : "none"}
                      aria-hidden
                    />
                  </Button>
                  {canManage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("inbox.viewRenameAria", { name: view.name })}
                      onClick={() => setRenaming(view)}
                    >
                      <Pencil className="size-4" strokeWidth={1.75} aria-hidden />
                    </Button>
                  )}
                  {canManage && canShare && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-pressed={view.shared}
                      aria-label={t(view.shared ? "inbox.viewMakeMine" : "inbox.viewShareWithCrew")}
                      title={t(view.shared ? "inbox.viewMakeMine" : "inbox.viewShareWithCrew")}
                      onClick={() =>
                        void update.mutateAsync({ id: view.id, surface, shared: !view.shared })
                      }
                    >
                      <Users
                        className={cn("size-4", view.shared && "text-primary")}
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    </Button>
                  )}
                  {canManage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("inbox.viewDeleteAria", { name: view.name })}
                      className="hover:text-destructive"
                      onClick={() => {
                        if (view.shared) setDeleting(view);
                        else void remove.mutateAsync({ id: view.id, surface });
                      }}
                    >
                      <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("common.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RenameViewDialog view={renaming} surface={surface} onClose={() => setRenaming(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={t("inbox.viewDeleteTitle", { name: deleting?.name ?? "" })}
        description={t("inbox.viewDeleteBody")}
        cancelLabel={t("inbox.viewDeleteKeep")}
        confirmLabel={t("inbox.viewDeleteConfirm")}
        pending={remove.isPending}
        onConfirm={() => {
          if (!deleting) return;
          void remove
            .mutateAsync({ id: deleting.id, surface })
            .finally(() => setDeleting(null));
        }}
      />
    </>
  );
}

function RenameViewDialog({
  view,
  surface,
  onClose,
}: {
  view: SavedView | null;
  surface: SavedViewSurface;
  onClose: () => void;
}) {
  const t = useT();
  const update = useUpdateSavedView();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);

  if (view !== null && view.id !== lastId) {
    setLastId(view.id);
    setName(view.name);
    setError(null);
  }

  return (
    <Dialog open={view !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("inbox.viewRenameTitle")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="rename-view">{t("inbox.viewNameLabel")}</Label>
          <Input
            id="rename-view"
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- The save or rename command opens this field.
            autoFocus
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            disabled={name.trim() === "" || update.isPending}
            onClick={() => {
              if (!view) return;
              setError(null);
              update
                .mutateAsync({ id: view.id, surface, name: name.trim() })
                .then(onClose)
                .catch((error_: unknown) => {
                  setError(error_ instanceof ApiError ? error_.message : t("inbox.viewRenameFailed"));
                });
            }}
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
