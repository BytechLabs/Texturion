"use client";

import { useState } from "react";
import { toast } from "sonner";

import { DEFAULT_LOCALE, isSnoozeTargetValid, laterPresets, SNOOZE_NOTE_MAX, snoozeReturnShape } from '@loonext/shared';
import type { DeferralKind } from '@loonext/shared';

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { makeTranslate, useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { browserTimezone, formatScheduledTime, formatTimestamp, getFormatter } from "@/lib/format/time";

/** English, for a caller with no provider around it. */
const EN = makeTranslate(DEFAULT_LOCALE);

/** "Pick a date…". Rendered outside the menu it opens from, which closes as it opens. */
export function SnoozeDialog({
  open,
  kind,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  /** Which ladder it was opened from: it starts on that one's first time. */
  kind: DeferralKind;
  onOpenChange: (open: boolean) => void;
  onConfirm: (untilIso: string, note?: string) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("recordMenu.later")}</DialogTitle>
          <DialogDescription>{t("thread.laterDescription")}</DialogDescription>
        </DialogHeader>
        <WhenAndWhy
          kind={kind}
          onCancel={() => onOpenChange(false)}
          onConfirm={(untilIso, note) => {
            onOpenChange(false);
            onConfirm(untilIso, note);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so it starts from now and from the ladder it was opened from. */
function WhenAndWhy({ kind, onCancel, onConfirm }: {
  kind: DeferralKind;
  onCancel: () => void;
  onConfirm: (untilIso: string, note?: string) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(() => toLocalInput(laterPresets(kind)[0]?.at ?? Date.now() + 3_600_000));
  const [note, setNote] = useState("");
  const parsed = value === "" ? Number.NaN : new Date(value).getTime();
  const valid = !Number.isNaN(parsed) && isSnoozeTargetValid(parsed);

  return (
    <>
      <div className="space-y-2">
        <Input
          type="datetime-local"
          value={value}
          aria-label={t("thread.returnDateAria")}
          onChange={(event) => setValue(event.target.value)}
        />
        <Input
          value={note}
          // The column's CHECK, stated once in shared.
          maxLength={SNOOZE_NOTE_MAX}
          placeholder={t("thread.whyPlaceholder")}
          aria-label={t("thread.whyPlaceholder")}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button
          disabled={!valid}
          onClick={() => {
            if (valid) onConfirm(new Date(parsed).toISOString(), note.trim() === "" ? undefined : note.trim());
          }}
        >
          {t("thread.remindMe")}
        </Button>
      </DialogFooter>
    </>
  );
}

/** "8:00 AM" beside "Tomorrow morning", "Mon 8:00 AM" beside "Next week": the day only where the choice doesn't name it. */
export function formatPresetHint(at: number, t: Translate): string {
  const iso = new Date(at).toISOString();
  return snoozeReturnShape(at) === "tomorrow"
    ? formatScheduledTime(iso, t.locale)
    : formatTimestamp(iso, { style: "long", t });
}

/** The sentences a time can stand in: on a conversation, and in the message that says it was set. */
const DEFERRAL_LEAD_KEYS = {
  back: "thread.snoozeLeadBack",
  toast: "thread.snoozeLeadToast",
} as const;

export type DeferralLead = keyof typeof DEFERRAL_LEAD_KEYS;

/**
 * "Reminder at 3:00 PM" / "Reminder Thursday, 8:00 AM" / "Reminder 12 Aug".
 *
 * The shared module decides the SHAPE; the day and month names are the
 * browser's `Intl`, so a phone in French says août rather than whatever a
 * hand-rolled month table would have said.
 */
export function deferralReturnLabel(
  until: string,
  lead: DeferralLead = "back",
  t: Translate = EN,
  now: Date = new Date(),
): string {
  const date = new Date(until);
  // Never a blank chip: the row is in this view BECAUSE it is deferred, so a
  // timestamp we cannot read still has to say that much (#293).
  if (Number.isNaN(date.getTime())) return t("thread.snoozedFallback");
  const zone = browserTimezone();
  const time = getFormatter(t.locale, zone, {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  const when = ((): string => {
    switch (snoozeReturnShape(date, now)) {
      case "today": {
        return t("thread.snoozeWhenAt", { time });
      }
      case "tomorrow": {
        return t("thread.snoozeWhenTomorrow", { time });
      }
      case "weekday": {
        return t("thread.snoozeWhenWeekday", {
          weekday: getFormatter(t.locale, zone, { weekday: "long" }).format(date),
          time,
        });
      }
      case "date": {
        return t("thread.snoozeWhenDate", {
          date: getFormatter(t.locale, zone, {
            day: "numeric",
            month: "short",
          }).format(date),
        });
      }
    }
  })();
  return t(DEFERRAL_LEAD_KEYS[lead], { when });
}

/** Shared toast copy, so the thread and the inbox say the same thing. */
export function toastSnoozed(until: string, t: Translate): void {
  toast.success(deferralReturnLabel(until, "toast", t));
}

/** ISO instant / epoch ms → the local wall-clock string datetime-local wants. */
function toLocalInput(at: number): string {
  const d = new Date(at);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
