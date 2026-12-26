"use client";

import { AlertTriangle, Clock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { SCHEDULED_BODY_MAX, scheduledHoldText } from "@loonext/shared";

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
  useScheduledMessages,
  useUpdateScheduledMessage,
} from "@/lib/api/scheduled-messages";
import type { ScheduledMessage, ScheduledTextPatch } from "@/lib/api/scheduled-messages";
import type { DestinationClock } from "@/lib/api/types";
import { twoClockLabel } from "@/lib/format/time";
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
 */
export function ScheduledStrip({ conversationId, clock }: {
  conversationId: string;
  clock: DestinationClock | null;
}) {
  const t = useT();
  const scheduled = useScheduledMessages(conversationId);
  const cancel = useCancelScheduledMessage();
  const [all, setAll] = useState(false);

  const rows = scheduled.data ?? [];
  if (rows.length === 0) return null;
  const next = rows.find((row) => row.status !== "held");
  const folded = !all && rows.length >= FOLDS_FROM;
  // One that is stuck is never folded away.
  const shown = folded ? rows.filter((row) => row === next || row.status === "held") : rows;

  return (
    <ul className="flex max-h-[min(16rem,30dvh)] w-full shrink-0 flex-col items-end gap-2 overflow-y-auto overscroll-contain px-4 pb-2 md:px-6">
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
  const [draft, setDraft] = useState<string | null>(null);
  const [pickingTime, setPickingTime] = useState(false);
  /** What was asked for, and the hour it is there, until somebody confirms it. */
  const [late, setLate] = useState<{ patch: ScheduledTextPatch; localHour: number | null } | null>(null);
  const held = row.status === "held";
  const holdText = scheduledHoldText(row.held_reason_key, row.held_reason, t);
  const canEdit = scheduledActionAllowed(row, "edit");
  const canCancel = scheduledActionAllowed(row, "cancel");
  const mediaLabel = scheduledMediaLabel(row);
  const busy = update.isPending || cancelling;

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

  const words = (
    <>
      {row.body && <span className="line-clamp-4 whitespace-pre-wrap break-words">{row.body}</span>}
      {mediaLabel && <span className={cn("block", row.body && "text-[13px] text-app-muted")}>{mediaLabel}</span>}
    </>
  );
  const bubble = cn(
    "max-w-full rounded-[18px] border bg-app-paper px-3.5 py-2.5 text-left text-[16px] leading-[1.45] text-app-ink [border-bottom-right-radius:5px] md:text-[14px]",
    held ? "border-app-amber" : "border-app-muted-2",
  );
  const goesOut = Date.parse(row.send_at) <= Date.now()
    ? t("thread.scheduledGoingOut")
    : t("thread.scheduledGoesOut", { when: sendAtLabel(row, t) });
  const Sign = held ? AlertTriangle : Clock;

  return (
    <li className="flex max-w-[82%] flex-col items-end gap-1 md:max-w-[min(85%,34rem)]">
      {canEdit || canCancel ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={busy}
            className={cn(bubble, "outline-none hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60")}
          >
            {words}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canEdit && <DropdownMenuItem onSelect={() => void save({ send_now: true })}>{t("thread.sendNow")}</DropdownMenuItem>}
            {canEdit && <DropdownMenuItem onSelect={() => setDraft(row.body)}>{t("thread.scheduledEditText")}</DropdownMenuItem>}
            {canEdit && <DropdownMenuItem onSelect={() => setPickingTime(true)}>{t("thread.scheduledChangeTime")}</DropdownMenuItem>}
            {canCancel && <DropdownMenuItem variant="destructive" onSelect={onCancel}>{t("thread.scheduledDontSend")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <div className={bubble}>{words}</div>
      )}
      <p className={cn("flex items-start gap-1.5 px-1 text-[13px]", held ? "text-app-amber" : "text-app-muted")}>
        <Sign className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0">
          {held ? holdText ?? t("tasks.scheduledWaiting") : goesOut}
          {held && canEdit && (
            <button
              type="button"
              className="tap-target ml-1.5 rounded-sm font-medium underline-offset-2 hover:underline disabled:opacity-50"
              disabled={busy}
              onClick={() => void save({ send_now: true })}
            >
              {t("thread.sendNow")}
            </button>
          )}
        </span>
      </p>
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
 * "Tue 8:00 AM" in the DESTINATION's zone — and the reader's own, when they
 * differ.
 *
 * The zone is the one stored on the row, not the reader's: a dispatcher in
 * Toronto looking at a send scheduled for a customer in Vancouver must see the
 * time that customer will experience, because that is the time the sender chose.
 *
 * #539: AND IT HAS TO SAY SO. This used to render the destination's clock with
 * nothing marking it, so the Toronto dispatcher above read "8:00 AM" as their own
 * eight o'clock and was three hours out — the string was correct and the reader
 * was wrong, which is the worst kind of label because there is nothing on screen
 * to argue with. The shared rule adds "their time · yours" only when the two
 * clocks actually read differently, so a crew whose customers are all in town
 * still sees one plain time.
 */
export function sendAtLabel(
  row: {
    send_at: string;
    clock_timezone: string;
  },
  t: Translate,
): string {
  return (
    twoClockLabel(row.send_at, row.clock_timezone, undefined, t.locale) ||
    t("thread.scheduledFallback")
  );
}
