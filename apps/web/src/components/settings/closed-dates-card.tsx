"use client";

import { companyLocalDate } from "@loonext/shared";
import type { HoursException } from "@loonext/shared";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import type { SubmitEvent } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useUpdateCompany } from "@/lib/api/companies";
import type { CompanyView } from "@/lib/api/types";
import { getFormatter } from "@/lib/format/time";
import { withOccurrenceKeys } from "@/lib/utils";

/**
 * #402 — the dates the weekly schedule cannot know about.
 *
 * Christmas Day falls on a Thursday. The schedule says Thursday 08:00–17:00,
 * so the product believed the shop was open and a homeowner with a burst pipe
 * got silence. An auto-reply matters MORE on a holiday than on an ordinary
 * evening: at 9pm on a Tuesday the customer knows why nobody replied, but on
 * Christmas Day silence is ambiguous, and they resolve that by calling
 * somebody else.
 *
 * ---------------------------------------------------------------------------
 * IT SITS UNDER BUSINESS HOURS, NOT IN A SECTION OF ITS OWN.
 *
 * These dates only mean anything as an override of the weekly schedule, and an
 * owner looking for "we're shut on Boxing Day" looks where they set their
 * hours. A separate page would be a second place to remember.
 * *Applying: Relationship Strength — a control belongs beside the thing it
 * modifies.*
 *
 * NO HOLIDAY PICKER, DELIBERATELY. Canadian statutory holidays vary by
 * province and Quebec observes St-Jean-Baptiste on 24 June; more to the point,
 * emergency plumbing and HVAC are BUSIEST when everyone else is closed, so a
 * suggested-holidays list would be wrong for a good share of this product's
 * customers and they would spend every year dismissing it.
 */

/** "Fri, Dec 25, 2026", or "Thu, Dec 24 – Mon, Dec 28, 2026" for a longer closure. */
function closureLabel(entry: HoursException, locale: string): string {
  return getFormatter(locale, "UTC", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatRange(new Date(`${entry.from}T12:00:00Z`), new Date(`${entry.to}T12:00:00Z`));
}

export function ClosedDatesCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const [adding, setAdding] = useState(false);
  const saved = company.business_hours_exceptions ?? [];
  const today = companyLocalDate(company.timezone, new Date()) ?? "";
  // A closure that is over stays saved for the record, and off the list.
  const upcoming = saved
    .filter((entry) => entry.to >= today)
    .toSorted((a, b) => a.from.localeCompare(b.from));

  function commit(next: HoursException[], notice: string, onSaved?: () => void) {
    update.mutate(
      { business_hours_exceptions: next },
      {
        onSuccess: () => {
          toast.success(notice);
          onSaved?.();
        },
        onError: (cause) =>
          toast.error(
            cause instanceof ApiError ? cause.message : t("settings.closedDatesSaveFailed"),
          ),
      },
    );
  }

  return (
    <SettingsCard
      id="closed-dates"
      title={t("settings.closedDatesTitle")}
      description={t("settings.closedDatesDescription")}
    >
      <div className="space-y-4">
        {upcoming.length > 0 && (
          <ul className="divide-y divide-border-subtle">
            {withOccurrenceKeys(upcoming, (entry) => `${entry.from}/${entry.to}`).map(
              ({ item: entry, key }) => (
                <li
                  key={key}
                  className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{closureLabel(entry, t.locale)}</p>
                    {entry.note && (
                      <p className="text-[13px] text-muted-foreground">{entry.note}</p>
                    )}
                  </div>
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("settings.closedDatesRemoveAria", {
                        range: closureLabel(entry, t.locale),
                      })}
                      disabled={update.isPending}
                      onClick={() =>
                        commit(
                          saved.filter((other) => other !== entry),
                          t("settings.closedDatesRemoved"),
                        )
                      }
                    >
                      <X className="size-4" strokeWidth={1.75} aria-hidden />
                    </Button>
                  )}
                </li>
              ),
            )}
          </ul>
        )}

        {adding && (
          <ClosureForm
            today={today}
            saving={update.isPending}
            onCancel={() => setAdding(false)}
            onSave={(entry) =>
              commit([...saved, entry], t("settings.closedDatesAdded"), () => setAdding(false))
            }
          />
        )}
        {canEdit && !adding && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus strokeWidth={1.75} aria-hidden />
            {t("settings.closedDatesAdd")}
          </Button>
        )}
        {!canEdit && upcoming.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("settings.closedDatesEmpty")}</p>
        )}
      </div>
    </SettingsCard>
  );
}

/** One closure. It starts as today only, and the last day follows the first. */
function ClosureForm({
  today,
  saving,
  onSave,
  onCancel,
}: {
  today: string;
  saving: boolean;
  onSave: (entry: HoursException) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (from === "" || to === "") setError(t("settings.closedDatesPickDate"));
    else if (to < from) setError(t("settings.closedDatesBadRange"));
    else onSave({ from, to, hours: null, ...(note.trim() ? { note: note.trim() } : {}) });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <div className="space-y-2">
          <Label htmlFor="closed-from">{t("settings.closedDatesFirstDay")}</Label>
          <Input
            id="closed-from"
            type="date"
            className="w-40"
            min={today}
            value={from}
            onChange={(event) => {
              const next = event.target.value;
              setError(null);
              setFrom(next);
              if (to === from || to < next) setTo(next);
            }}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="closed-to">{t("settings.closedDatesLastDay")}</Label>
          <Input
            id="closed-to"
            type="date"
            className="w-40"
            min={from}
            value={to}
            onChange={(event) => {
              setError(null);
              setTo(event.target.value);
            }}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="closed-note">{t("settings.closedDatesNoteLabel")}</Label>
        <Input
          id="closed-note"
          maxLength={200}
          placeholder={t("settings.closedDatesNotePlaceholder")}
          aria-describedby="closed-note-hint"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <p id="closed-note-hint" className="text-xs text-muted-foreground">
          {t("settings.closedDatesNoteHint")}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? t("common.saving") : t("settings.closedDatesAdd")}
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
