"use client";

import { ListSkeleton } from "@/components/ui/list-skeleton";
import { FileText, ImageIcon, ListChecks, MessageSquare, MessagesSquare, Phone, StickyNote, Trash2, UserRound, Voicemail } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SettingsCard } from "@/components/settings/section";
import { dayInZone } from "@/components/tasks/day-keys";
import { useTaskClock } from "@/components/tasks/task-clock";
import { showBookingCorrection } from "@/components/tasks/task-correction-toast";
import { formatWhen, taskWhen } from "@/components/tasks/task-when";
import { WarnBadge } from "@/components/settings/warn-badge";
import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useMembers } from "@/lib/api/team";
import { usePurgeTrashItem, useRestoreFromTrash, useTrash, useTrashedPhoto } from '@/lib/api/trash';
import type { TrashRow } from '@/lib/api/trash';
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";
import { restoreNotice } from "@/lib/hooks/use-records-delete";
import { EmptyState } from "@/components/ui/empty-state";
import {
  daysLeft,
  daysLeftLabel,
  detailLabel,
  detailsOf,
  isPhoto,
  kindLabel,
  purgeLabel,
  whoLabel,
  wordsOf,
} from "@/lib/settings/trash-row";

const KIND_ICON: Record<TrashRow["kind"] | "note" | "photo", LucideIcon> = {
  contact: UserRound,
  conversation: MessagesSquare,
  message: MessageSquare,
  call: Phone,
  voicemail: Voicemail,
  file: FileText,
  note: StickyNote,
  photo: ImageIcon,
  task: ListChecks,
};

function iconKind(row: TrashRow): keyof typeof KIND_ICON {
  if (row.kind === "message" && row.message.direction === "note") return "note";
  return isPhoto(row) ? "photo" : row.kind;
}

/**
 * #691 — the Trash: everything deleted in the last 30 days, a line each.
 *
 * Pressing a line opens what it was, with Restore as the one main action.
 * Delete forever takes that dialog's place, says what can't be brought back,
 * and waits until the person types the word.
 * *Applying: Ethical Friction, Loss Aversion.*
 */
export function TrashList() {
  const t = useT();
  const trash = useTrash();
  // Not flattenPages: it dedupes by id, and a call and its voicemail share one.
  const rows = trash.data?.pages.flatMap((page) => page.data) ?? [];
  // The row stays set as a dialog closes, so its words don't vanish on the way out.
  const [row, setRow] = useState<TrashRow | null>(null);
  const [panel, setPanel] = useState<"details" | "purge" | null>(null);
  const close = () => setPanel(null);

  if (trash.isError) return <LoadError onRetry={() => void trash.refetch()} />;

  if (trash.isPending) {
    return (
      <SettingsCard>
        <ListSkeleton rows={3} />
      </SettingsCard>
    );
  }

  return (
    <>
      <SettingsCard>
        {rows.length === 0 ? (
          <EmptyState
            size="panel"
            icon={<Trash2 strokeWidth={1.75} />}
            title={t("trash.emptyTitle")}
          />
        ) : (
          <div className="divide-y divide-border-subtle">
            {rows.map((item) => (
              <TrashItem
                key={`${item.kind}:${item.id}`}
                row={item}
                onOpen={() => {
                  setRow(item);
                  setPanel("details");
                }}
              />
            ))}
          </div>
        )}
        {trash.hasNextPage && (
          <div className="border-t border-border-subtle pt-3 text-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void trash.fetchNextPage()}
              disabled={trash.isFetchingNextPage}
            >
              {trash.isFetchingNextPage
                ? t("trash.loadingMore")
                : t("trash.loadMore")}
            </Button>
          </div>
        )}
      </SettingsCard>
      {row && (
        <TrashDetails
          key={`${row.kind}:${row.id}`}
          row={row}
          open={panel === "details"}
          onClose={close}
          onPurge={() => setPanel("purge")}
        />
      )}
      <PurgeDialog row={panel === "purge" ? row : null} onClose={close} />
    </>
  );
}

/** The sign of a thing about to go, in the list and in what the row opens. */
function LastDaySign({ row }: { row: TrashRow }) {
  const t = useT();
  if (daysLeft(row.purge_after) > 0) return null;
  return <WarnBadge>{daysLeftLabel(row.purge_after, t)}</WarnBadge>;
}

function TrashItem({ row, onOpen }: { row: TrashRow; onOpen: () => void }) {
  const t = useT();
  const Icon = KIND_ICON[iconKind(row)];
  const isLastDay = daysLeft(row.purge_after) === 0;
  const detail = detailLabel(row, t);

  return (
    <ItemRow
      leading={
        <>
          <Icon className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
          <span className="sr-only">{kindLabel(row, t)}</span>
        </>
      }
      title={whoLabel(row, t)}
      detail={detail && <span className="block truncate">{detail}</span>}
      state={isLastDay && <LastDaySign row={row} />}
      value={isLastDay ? undefined : daysLeftLabel(row.purge_after, t)}
      onOpen={onOpen}
    />
  );
}

/** A phone number here can be copied; a name or a sentence is only read. */
function NumberOrWords({ row, label }: { row: TrashRow; label: string }) {
  const { contact_phone } = detailsOf(row);
  return contact_phone && formatPhone(contact_phone) === label ? (
    <CopyablePhoneNumber number={contact_phone} />
  ) : (
    label
  );
}

/** The deleted photo itself. Where it can't be shown there is nothing in its place. */
function TrashedPhoto({ id }: { id: string }) {
  const t = useT();
  const { data, isError } = useTrashedPhoto(id);
  const [isBroken, setIsBroken] = useState(false);
  if (isError || isBroken) return null;
  return (
    <div className="h-56 overflow-hidden rounded-md bg-muted">
      {data && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={data.url}
          alt={t("trash.kindPhoto")}
          className="size-full object-contain"
          onError={() => setIsBroken(true)}
        />
      )}
    </div>
  );
}

/** The deleted words, looking like what they were: a text, or the crew's own note. */
function TrashedWords({ row, words }: { row: TrashRow; words: string }) {
  return (
    <p
      className={cn(
        "w-fit max-w-full rounded-app-bub px-3.5 py-2.5 text-base break-words whitespace-pre-wrap",
        iconKind(row) === "note"
          ? "bg-app-note text-app-note-ink"
          : "border border-app-line bg-app-paper text-app-ink",
      )}
    >
      {words}
    </p>
  );
}

/** "Booked Sat 10 AM": what tells two deleted tasks of one name apart. */
function TaskTime({ task }: { task: Extract<TrashRow, { kind: "task" }>["task"] }) {
  const t = useT();
  const clock = useTaskClock();
  const when = taskWhen(task, clock);
  if (!when) return null;
  const isPast = when.day < dayInZone(clock.now, clock.timeZone);
  const words = when.booked
    ? (isPast ? "thread.leadWasBooked" : "tasks.bookedWhen")
    : (isPast ? "thread.leadWasDue" : "tasks.dueWhen");
  return <p>{t(words, { when: formatWhen(when, clock, t) })}</p>;
}

/** What one deleted thing was, and the way back. */
function TrashDetails({
  row,
  open,
  onClose,
  onPurge,
}: {
  row: TrashRow;
  open: boolean;
  onClose: () => void;
  onPurge: () => void;
}) {
  const t = useT();
  const restore = useRestoreFromTrash();
  const members = useMembers();
  const { userId } = useActiveCompany();
  const [error, setError] = useState<string | null>(null);

  const deletedBy =
    row.deleted_by_user_id === null
      ? null
      : (row.deleted_by_user_id === userId
        ? t("trash.you")
        : (members.data?.data.find((m) => m.user_id === row.deleted_by_user_id)
            ?.display_name ?? t("trash.someone")));
  const when = formatTimestamp(row.deleted_at, { style: "clock", t });
  const kind = kindLabel(row, t);
  const who = whoLabel(row, t);
  const words = wordsOf(row);
  const detail = detailLabel(row, t);
  const linked = row.kind === "message" ? row.message.linked_tasks :
    (row.kind === "call" ? row.call.linked_tasks : undefined);

  const leave = (then: () => void) => {
    setError(null);
    then();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !restore.isPending && leave(onClose)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-sm" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{kind}</DialogTitle>
        </DialogHeader>
        {isPhoto(row) && <TrashedPhoto id={row.id} />}
        <div className="space-y-2 text-sm">
          <LastDaySign row={row} />
          {/* A file with no name, or a voicemail with no length, has only its kind to show. */}
          {who !== kind && (
            <p className="font-medium break-words">
              <NumberOrWords row={row} label={who} />
            </p>
          )}
          {words && <TrashedWords row={row} words={words} />}
          {!words && detail && detail !== kind && (
            <p className="break-words whitespace-pre-line">
              <NumberOrWords row={row} label={detail} />
            </p>
          )}
          {linked?.map((job) => (
            <p key={job.id} className="break-words">
              {job.title
                ? t(job.trashed ? "trash.includesTask" : "trash.linkedTask", { title: job.title })
                : t(job.trashed ? "trash.includesJob" : "trash.linkedJob", { number: job.number })}
            </p>
          ))}
          {row.kind === "task" && <TaskTime task={row.task} />}
          {row.kind === "task" && row.task.later > 0 && (
            <p>{t(row.task.later === 1 ? "trash.includesLaterOne" : "trash.includesLaterMany", { count: row.task.later })}</p>
          )}
          <p className="text-muted-foreground">
            {deletedBy
              ? t("trash.deletedByLine", { when, who: deletedBy })
              : t("trash.deletedByUnknown", { when })}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div>
          <Button
            disabled={restore.isPending}
            onClick={() => {
              setError(null);
              restore.mutate([{ kind: row.kind, id: row.id }], {
                onSuccess: ({ scheduledMissed, corrections }) => {
                  toast.success(restoreNotice(t, scheduledMissed));
                  for (const correction of corrections) showBookingCorrection(correction);
                  onClose();
                },
                onError: (cause) =>
                  // A 409 here is "restore the conversation first": the server
                  // wrote that sentence, so show it.
                  setError(cause instanceof ApiError ? cause.message : t("trash.restoreFailed")),
              });
            }}
          >
            {restore.isPending ? t("trash.restoring") : t("trash.restore")}
          </Button>
        </div>
        <div className="border-t border-border-subtle">
          <ItemRow title={t("trash.deleteForever")} disabled={restore.isPending} onOpen={() => leave(onPurge)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Delete forever. Typed confirmation, named target, plain statement that it
 * cannot be undone. The server can still refuse (a legal hold), and says why.
 */
function PurgeDialog({
  row,
  onClose,
}: {
  row: TrashRow | null;
  onClose: () => void;
}) {
  const t = useT();
  const purge = usePurgeTrashItem();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const word = t("trash.confirmWord");
  const matches = typed.trim().toLocaleUpperCase(t.locale) === word;

  const close = () => {
    setTyped("");
    setError(null);
    onClose();
  };

  return (
    <ConfirmDialog
      open={row !== null}
      onOpenChange={(open) => !open && close()}
      title={t("trash.deleteForeverTitle")}
      description={row && purgeLabel(row, t)}
      cancelLabel={t("trash.keep")}
      confirmLabel={t("trash.deleteForeverConfirm")}
      pendingLabel={t("trash.deleteForeverWorking")}
      pending={purge.isPending}
      confirmDisabled={!matches || row === null}
      onConfirm={() => {
        if (!row) return;
        setError(null);
        purge.mutate(
          { kind: row.kind, id: row.id },
          {
            onSuccess: () => {
              toast.success(t("trash.deletedForever"));
              close();
            },
            onError: (cause) =>
              setError(
                cause instanceof ApiError
                  ? cause.message
                  : t("trash.deleteForeverFailed"),
              ),
          },
        );
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="purge-confirm">
          {t("trash.deleteForeverType", { word })}
        </Label>
        <Input
          id="purge-confirm"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
