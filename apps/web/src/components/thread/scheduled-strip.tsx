"use client";

import { AlertTriangle, ChevronDown, Clock, MessageCircleDashed, MessageCircleOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { SCHEDULED_BODY_MAX, SCHEDULED_HOLD_REASON_KEYS, scheduledHoldText } from "@loonext/shared";

import { dayInZone } from "@/components/tasks/day-keys";
import { formatClock, formatWhen } from "@/components/tasks/task-when";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';

import { ApiError } from "@/lib/api/error";
import {
  scheduledActionAllowed,
  scheduledMediaLabel,
  scheduledQuietHour,
  useCancelScheduledMessage,
  useSendOfferedTexts,
  useUpdateScheduledMessage,
} from "@/lib/api/scheduled-messages";
import type { ScheduledMessage, ScheduledTextPatch } from "@/lib/api/scheduled-messages";
import type { DestinationClock } from "@/lib/api/types";
import { zonedWallClock } from "@/lib/format/time";
import { cn } from "@/lib/utils";
import { QuietHoursConfirm, SendLaterDialog } from "./send-later-menu";

/** Below this many, all of them show. */
const FOLDS_FROM = 3;

/**
 * #233: what this conversation is about to say, under what it has said. An
 * outlined text on our side, with a clock and when it goes out, so it can't be
 * taken for one that went. Pressing it changes or stops it.
 *
 * A held one says why in the words the shared module chose, in amber, with the
 * way out beside it (docs/DECISIONS.md: a text never disappears in silence).
 * One that nobody has said yes to (D317) isn't stuck, so it is dashed and grey.
 */
export function ScheduledStrip({ rows, clock }: {
  rows: readonly ScheduledMessage[];
  clock: DestinationClock | null;
}) {
  const t = useT();
  const cancel = useCancelScheduledMessage();
  const [all, setAll] = useState(false);

  const next = rows.find((row) => row.status !== "held");
  const folded = !all && rows.length >= FOLDS_FROM;
  // One that is stuck is never folded away.
  const shown = folded ? rows.filter((row) => row === next || row.status === "held") : rows;

  return (
    <ul className="mx-auto flex w-full max-w-[42rem] flex-col items-end gap-2 pt-2">
      {shown.map((row) => (
        <ScheduledText
          key={row.id}
          row={row}
          clock={clock}
          onCancel={() => cancel.mutate(row.id)}
          cancelling={cancel.isPending && cancel.variables === row.id}
        />
      ))}
      {shown.length < rows.length && (
        <li>
          <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
            {t("quotes.showAll", { count: rows.length })}
          </Button>
        </li>
      )}
    </ul>
  );
}

function ScheduledText({
  row,
  clock,
  onCancel,
  cancelling,
}: {
  row: ScheduledMessage;
  clock: DestinationClock | null;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const t = useT();
  const update = useUpdateScheduledMessage();
  const offered = useSendOfferedTexts();
  const [draft, setDraft] = useState<string | null>(null);
  const [pickingTime, setPickingTime] = useState(false);
  /** What was asked for, and the hour it is there, until somebody confirms it. */
  const [late, setLate] = useState<{ patch: ScheduledTextPatch; localHour: number | null } | null>(null);
  const held = row.status === "held";
  const unasked = held && row.needs_yes === true;
  const isOptedOut = row.held_reason_key === SCHEDULED_HOLD_REASON_KEYS.needs_yes_opted_out;
  const holdText = isOptedOut ? t("thread.outboxNotSent") : scheduledHoldText(row.held_reason_key, row.held_reason, t);
  const canEdit = scheduledActionAllowed(row, "edit");
  const canCancel = scheduledActionAllowed(row, "cancel");
  const mediaLabel = scheduledMediaLabel(row, t);
  const busy = update.isPending || offered.isPending || cancelling;

  async function save(patch: ScheduledTextPatch) {
    try {
      await update.mutateAsync({ id: row.id, ...patch });
      setDraft(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === "quiet_hours_confirmation_required") {
        setLate({ patch, localHour: scheduledQuietHour(error) });
        return;
      }
      toast.error(t("thread.scheduledUpdateFailed"));
    }
  }

  /** An offered one waits for the morning by itself, so there is no late hour to confirm. */
  function sendNow() {
    if (!unasked) return void save({ send_now: true });
    offered.mutate({ texts: [{ id: row.id }], drop: [] }, { onError: () => toast.error(t("tasks.askTextFailed")) });
  }

  const words = (
    <>
      {row.body && <span className="line-clamp-4 whitespace-pre-wrap break-words">{row.body}</span>}
      {mediaLabel && <span className={cn("block", row.body && "text-[13px] text-app-muted")}>{mediaLabel}</span>}
    </>
  );
  const bubble = cn(
    "max-w-full rounded-[18px] border bg-app-paper px-3.5 py-2.5 text-left text-[16px] leading-[1.45] text-app-ink [border-bottom-right-radius:5px] md:text-[14px]",
    unasked ? "border-dashed border-app-muted-2" : (held ? "border-app-amber" : "border-app-muted-2"),
  );
  const goesOut = Date.parse(row.send_at) <= Date.now()
    ? t("thread.scheduledGoingOut")
    // "8 AM" stays on one line.
    : t("thread.scheduledGoesOut", { when: sendAtLabel(row, t) }).replaceAll(/(\d) (AM|PM|h)\b/g, "$1\u00A0$2");
  const Waiting = isOptedOut ? MessageCircleOff : MessageCircleDashed;
  const Sign = unasked ? Waiting : (held ? AlertTriangle : Clock);
  const action = "tap-target rounded-sm px-1 text-[13px] font-medium underline-offset-2 hover:underline disabled:opacity-50";
  const send = t(unasked ? "thread.send" : "thread.sendNow");
  const line = (opens: boolean) => (
    <span className={cn("flex items-start gap-1.5 px-1 text-[13px]", held && !unasked ? "text-app-amber" : "text-app-muted")}>
      <Sign className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0">{held ? holdText ?? t("tasks.scheduledWaiting") : goesOut}</span>
      {opens && <ChevronDown className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />}
    </span>
  );

  return (
    <li className="flex max-w-[82%] flex-col items-end gap-1 md:max-w-[min(85%,34rem)]">
      {canEdit || (canCancel && !unasked) ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={busy}
            className="group flex max-w-full flex-col items-end gap-1 rounded-[18px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <span className={cn(bubble, "group-hover:bg-app-hover")}>{words}</span>
            {line(true)}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canEdit && <DropdownMenuItem onSelect={sendNow}>{send}</DropdownMenuItem>}
            {canEdit && <DropdownMenuItem onSelect={() => setDraft(row.body)}>{t("thread.scheduledEditText")}</DropdownMenuItem>}
            {canEdit && <DropdownMenuItem onSelect={() => setPickingTime(true)}>{t("thread.scheduledChangeTime")}</DropdownMenuItem>}
            {canCancel && !unasked && <DropdownMenuItem variant="destructive" onSelect={onCancel}>{t("thread.scheduledDontSend")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <>
          <div className={bubble}>{words}</div>
          {line(false)}
        </>
      )}
      {held && (canEdit || (unasked && canCancel)) && (
        <div className="flex gap-6">
          {canEdit && (
            <button type="button" className={cn(action, unasked ? "text-app-ink" : "text-app-amber")} disabled={busy} onClick={sendNow}>
              {send}
            </button>
          )}
          {unasked && canCancel && (isOptedOut ? (
            // Loonext can't reach them, so somebody says it another way.
            <Button type="button" variant="outline" size="sm" className="mt-1" disabled={busy} onClick={onCancel}>
              {t("thread.scheduledMarkTold")}
            </Button>
          ) : (
            <button type="button" className={cn(action, "text-app-muted")} disabled={busy} onClick={onCancel}>
              {t("thread.scheduledDontSend")}
            </button>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={draft !== null}
        onOpenChange={(open) => { if (!open) setDraft(null); }}
        title={t("thread.scheduledEditText")}
        confirmLabel={t("common.save")}
        tone="default"
        pending={update.isPending}
        confirmDisabled={!draft?.trim() && mediaLabel === null}
        onConfirm={() => { if (draft !== null) void save({ body: draft }); }}
      >
        <Textarea
          aria-label={t("thread.scheduledEditText")}
          value={draft ?? ""}
          maxLength={SCHEDULED_BODY_MAX}
          onChange={(event) => setDraft(event.target.value)}
        />
      </ConfirmDialog>
      {pickingTime && (
        <SendLaterDialog
          open
          clock={clock}
          onOpenChange={setPickingTime}
          onConfirm={(send_at) => { void save({ send_at }); }}
        />
      )}
      <QuietHoursConfirm
        open={late !== null}
        localHour={late?.localHour ?? null}
        now={late?.patch.send_now}
        onOpenChange={(open) => { if (!open) setLate(null); }}
        onConfirm={() => { if (late) void save({ ...late.patch, quiet_hours_confirmed: true }); }}
      />
    </li>
  );
}

/**
 * "tomorrow 8 AM" on the customer's clock, which is the one its sender chose, and on the
 * reader's too when they differ (#539): a dispatcher in Toronto read "8 AM" as their own
 * and was three hours out. Worded to go inside a sentence.
 */
export function sendAtLabel(
  row: Pick<ScheduledMessage, "send_at" | "clock_timezone">,
  t: Translate,
  { now = new Date(), readerZone }: { now?: Date; readerZone?: string } = {},
): string {
  const at = new Date(row.send_at);
  if (Number.isNaN(at.getTime())) return t("thread.scheduledFallback");
  const on = (timeZone?: string) =>
    formatWhen({ day: dayInZone(at, timeZone), at: row.send_at, booked: false }, { now, timeZone }, t, { signed: false });
  // A zone this browser doesn't know says one plain time instead of guessing at a second.
  const theirZone = zonedWallClock(row.send_at, row.clock_timezone) ? row.clock_timezone : readerZone;
  const there = on(theirZone);
  const here = on(readerZone);
  if (there === here) return there;
  // The day is said once when it is the same day for both.
  const sameDay = dayInZone(at, theirZone) === dayInZone(at, readerZone);
  return t("domain.twoClocksLine", { there, here: sameDay ? formatClock(at, t, readerZone) : here });
}
