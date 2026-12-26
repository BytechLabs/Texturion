"use client";

import {
  BATCH_WINDOW_CHOICES,
  CATEGORY_LABELS,
  DEFAULT_BATCH_WINDOW,
  DEFAULT_SUMMARY_TIME,
  DELIVERY_COPY,
  DELIVERY_MODES,
  NOTIFICATION_CATEGORIES,
  QUIET_HOURS_COPY,
  QUIET_HOURS_DEFAULT,
} from "@loonext/shared";
import type { DeliveryMode, NotificationCategory } from "@loonext/shared";
import { useState } from "react";

import { SavedTimeInput } from "@/components/settings/saved-time-input";
import { SettingRow } from "@/components/settings/setting-row";
import { ChoiceCards } from "@/components/ui/choice-cards";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Switch } from "@/components/ui/switch";
import { sayWith, useT } from "@/i18n/provider";
import type { NotificationPrefs } from "@/lib/api/types";

/** Two choices that are not a mode the server knows: the list of nine kinds, and push off. */
const PER_KIND = "per_kind" as const;
const NEVER = "never" as const;
type Choice = DeliveryMode | typeof PER_KIND | typeof NEVER;

type Delivery = Partial<Record<NotificationCategory, DeliveryMode>>;

/**
 * What holds on all of somebody's devices: when notifications arrive, the daily
 * summary and quiet hours. One answer covers every kind of notification, and
 * "Never" turns push off everywhere. The nine kinds are listed only for somebody
 * who asks to set them one by one, or already has.
 */
export function PushTimingRows({
  prefs,
  onSave,
  onNever,
}: {
  prefs: NotificationPrefs;
  onSave: (next: NotificationPrefs) => void;
  onNever: () => void;
}) {
  const t = useT();
  const say = sayWith(t);
  const [isOpen, setIsOpen] = useState(false);
  const [choosingPerKind, setChoosingPerKind] = useState(false);

  const delivery = (prefs.delivery ?? {}) as Delivery;
  // The server reads a missing kind as "immediate".
  const modeOf = (category: NotificationCategory): DeliveryMode =>
    delivery[category] ?? "immediate";
  const modes = new Set(NOTIFICATION_CATEGORIES.map(modeOf));
  const perKind = choosingPerKind || modes.size > 1;

  const summaryTime = prefs.summary_at?.slice(0, 5) ?? DEFAULT_SUMMARY_TIME;
  const summaryNeeded = modes.has("summary");
  const summaryOn = summaryNeeded || Boolean(prefs.summary_at);
  const quietOn = Boolean(prefs.quiet_from && prefs.quiet_to);

  function save(next: Partial<NotificationPrefs>) {
    onSave({ ...prefs, ...next });
  }

  function saveModes(pick: (category: NotificationCategory) => DeliveryMode) {
    const next: Delivery = {};
    for (const category of NOTIFICATION_CATEGORIES) {
      const mode = pick(category);
      if (mode !== "immediate") next[category] = mode;
    }
    const used = Object.values(next);
    save({
      push_enabled: true,
      delivery: next,
      batch_window_minutes: used.includes("batched")
        ? (prefs.batch_window_minutes ?? DEFAULT_BATCH_WINDOW)
        : null,
      summary_at: used.includes("summary") ? summaryTime : prefs.summary_at,
    });
  }

  function choose(next: Choice) {
    setChoosingPerKind(next === PER_KIND);
    if (next === NEVER) {
      // Closed first: whoever is on call is asked about it.
      setIsOpen(false);
      onNever();
    } else if (next !== PER_KIND) saveModes(() => next);
    else if (!prefs.push_enabled) save({ push_enabled: true });
  }

  let choice: Choice = perKind ? PER_KIND : modeOf("messages_mine");
  if (!prefs.push_enabled) choice = NEVER;

  return (
    <>
      <div id="delivery-modes">
        <ItemRow
          title={t("domain.deliveryWhen")}
          detail={say(DELIVERY_COPY[choice])}
          className="py-4"
          onOpen={() => setIsOpen(true)}
        />
      </div>
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open);
          setChoosingPerKind(false);
        }}
      >
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-md"
          {...(choice === NEVER && { "aria-describedby": undefined })}
        >
          <DialogHeader>
            <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">
              {say(DELIVERY_COPY.heading)}
            </DialogTitle>
            {choice !== NEVER && (
              <DialogDescription>{say(DELIVERY_COPY.urgent_always)}</DialogDescription>
            )}
          </DialogHeader>
          <ChoiceCards
            ariaLabel={say(DELIVERY_COPY.heading)}
            value={choice}
            onChange={choose}
            options={[...DELIVERY_MODES, PER_KIND, NEVER].map((option) => ({
              value: option,
              label: say(DELIVERY_COPY[option]),
              description: say(DELIVERY_COPY[`${option}_detail`]),
            }))}
          />
          {choice === PER_KIND && (
            <div className="space-y-2">
              {NOTIFICATION_CATEGORIES.map((category) => {
                const label = say(CATEGORY_LABELS[category]);
                return (
                  <div key={category} className="flex items-center justify-between gap-4">
                    <span className="min-w-0 text-sm">{label}</span>
                    <SimpleSelect
                      ariaLabel={label}
                      value={modeOf(category)}
                      onValueChange={(mode) =>
                        saveModes((other) =>
                          other === category ? (mode as DeliveryMode) : modeOf(other),
                        )
                      }
                      options={DELIVERY_MODES.map((mode) => ({
                        value: mode,
                        label: say(DELIVERY_COPY[mode]),
                      }))}
                      className="w-40 shrink-0"
                    />
                  </div>
                );
              })}
            </div>
          )}
          {choice !== NEVER && modes.has("batched") && (
            <SettingRow
              htmlFor="batch-window"
              label={t("settings.deliveryBatchEvery")}
              control={
                <SimpleSelect
                  id="batch-window"
                  value={String(prefs.batch_window_minutes ?? DEFAULT_BATCH_WINDOW)}
                  onValueChange={(minutes) => save({ batch_window_minutes: Number(minutes) })}
                  options={BATCH_WINDOW_CHOICES.map((minutes) => ({
                    value: String(minutes),
                    label: t("settings.deliveryBatchMinutes", { minutes }),
                  }))}
                  className="w-40 shrink-0"
                />
              }
            />
          )}
        </DialogContent>
      </Dialog>

      {prefs.push_enabled && (
        <>
          <SettingRow
            htmlFor={summaryNeeded ? "summary-at" : "daily-summary"}
            label={t("settings.deliverySummaryLabel")}
            hint={t("settings.deliverySummaryBody")}
            control={
              !summaryNeeded && (
                <Switch
                  id="daily-summary"
                  checked={summaryOn}
                  onCheckedChange={(on) =>
                    save({ summary_at: on ? DEFAULT_SUMMARY_TIME : null })
                  }
                />
              )
            }
          >
            {summaryOn && (
              <SavedTimeInput
                id="summary-at"
                aria-label={t("settings.deliverySummaryTimeAria")}
                value={summaryTime}
                onSave={(time) => save({ summary_at: time })}
              />
            )}
          </SettingRow>

          <SettingRow
            id="quiet-hours-row"
            htmlFor="quiet-hours"
            label={say(QUIET_HOURS_COPY.heading)}
            hint={say(QUIET_HOURS_COPY.reassurance)}
            control={
              <Switch
                id="quiet-hours"
                checked={quietOn}
                onCheckedChange={(on) =>
                  save(
                    on
                      ? {
                          quiet_from: QUIET_HOURS_DEFAULT.from,
                          quiet_to: QUIET_HOURS_DEFAULT.to,
                          // Where this person is, which can differ from the
                          // workspace's time zone.
                          quiet_timezone:
                            Intl.DateTimeFormat().resolvedOptions().timeZone,
                        }
                      : { quiet_from: null, quiet_to: null, quiet_timezone: null },
                  )
                }
              />
            }
          >
            {quietOn && (
              <div className="flex items-center gap-2 text-sm">
                <SavedTimeInput
                  aria-label={t("settingsMore.quietFromAria")}
                  value={prefs.quiet_from?.slice(0, 5) ?? ""}
                  onSave={(time) => save({ quiet_from: time })}
                />
                <span className="text-muted-foreground">
                  {t("settingsMore.quietTo")}
                </span>
                <SavedTimeInput
                  aria-label={t("settingsMore.quietUntilAria")}
                  value={prefs.quiet_to?.slice(0, 5) ?? ""}
                  onSave={(time) => save({ quiet_to: time })}
                />
              </div>
            )}
          </SettingRow>
        </>
      )}
    </>
  );
}
