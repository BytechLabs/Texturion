"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { applyMergeFields, copyForContact } from "@loonext/shared";
import type { AutomaticTextSettings } from "@loonext/shared";

import { MessagePreview } from "@/components/settings/auto-message-field";
import { SettingsCard } from "@/components/settings/section";
import { onSettingsAnchor } from "@/components/settings/settings-search";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Switch } from "@/components/ui/switch";
import { useT } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/provider';
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";
import { AUTOMATIC_TEXT_LABEL_KEYS, automaticTextPatch, choicesWithCurrent, formatAutomaticTextDuration, isAnyHoldingSettingChanged, readAutomaticTextSettings } from '@/lib/settings/automatic-texts';
import type { BooleanField, NumberField } from '@/lib/settings/automatic-texts';
import { cn } from "@/lib/utils";

/** The cards behind "More options", which open it when somebody asks for one. */
const MORE_ANCHORS = new Set(["auto-text-reply", "auto-text-wait"]);

interface Saver {
  settings: AutomaticTextSettings;
  disabled: boolean;
  save: (patch: Partial<AutomaticTextSettings>) => void;
}

function SwitchRow({
  field,
  note,
  saver,
}: {
  field: BooleanField;
  note?: MessageKey;
  saver: Saver;
}) {
  const t = useT();
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-4 py-2">
      <div className="space-y-0.5">
        <Label htmlFor={id} className="text-sm font-medium">
          {t(AUTOMATIC_TEXT_LABEL_KEYS[field])}
        </Label>
        {note && (
          <p id={noteId} className="text-sm text-muted-foreground">
            {t(note)}
          </p>
        )}
      </div>
      <Switch
        id={id}
        aria-describedby={note ? noteId : undefined}
        checked={saver.settings[field]}
        disabled={saver.disabled}
        onCheckedChange={(next) => saver.save(automaticTextPatch(field, next))}
      />
    </div>
  );
}

function PickerRow({ field, saver }: { field: NumberField; saver: Saver }) {
  const t = useT();
  const id = useId();
  const value = saver.settings[field];
  return (
    <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
      <Label htmlFor={id} className="min-w-0 flex-1 basis-60 text-sm font-medium">
        {t(AUTOMATIC_TEXT_LABEL_KEYS[field])}
      </Label>
      <div className="w-full sm:w-52">
        <SimpleSelect
          id={id}
          className="h-11 w-full"
          value={String(value)}
          disabled={saver.disabled}
          onValueChange={(next) =>
            saver.save(automaticTextPatch(field, Number(next)))
          }
          options={choicesWithCurrent(field, value).map((choice) => ({
            value: String(choice),
            label: formatAutomaticTextDuration(t, field, choice),
          }))}
        />
      </div>
    </div>
  );
}

/** The question a customer gets once their task is done. */
function RatingQuestionCard({
  company,
  saver,
}: {
  company: CompanyView;
  saver: Saver;
}) {
  const t = useT();
  const words = applyMergeFields(copyForContact(null, company.locale).ratingAsk, {
    contactName: null,
    businessName: company.name,
  });
  return (
    <SettingsCard
      id="auto-text-rating"
      title={t(AUTOMATIC_TEXT_LABEL_KEYS.rating_ask_enabled)}
      toggle={{
        checked: saver.settings.rating_ask_enabled,
        disabled: saver.disabled,
        onCheckedChange: (next) => saver.save(automaticTextPatch("rating_ask_enabled", next)),
      }}
      summary={saver.settings.rating_ask_enabled ? words : undefined}
    >
      {saver.settings.rating_ask_enabled && (
        <div className="space-y-3">
          <MessagePreview
            label={t("settingsMore.autoTextsRatingPreview")}
            text={words}
          />
          <div className="-mb-2 divide-y divide-border-subtle">
            <PickerRow field="rating_ask_delay_hours" saver={saver} />
            <PickerRow field="rating_ask_cooldown_days" saver={saver} />
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

/** When a text waits for somebody, and for how long. Folded away until a value here is changed. */
function MoreOptions({ saver }: { saver: Saver }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(() => isAnyHoldingSettingChanged(saver.settings));

  useEffect(
    () =>
      onSettingsAnchor((anchor) => {
        if (MORE_ANCHORS.has(anchor)) setOpen(true);
      }),
    [],
  );

  return (
    <>
      <Button
        variant="outline"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {t("settingsMore.autoTextsMore")}
        <ChevronDown
          className={cn("transition-transform duration-150", open && "rotate-180")}
          aria-hidden
        />
      </Button>
      <div id={id} hidden={!open} className="space-y-6">
        {open && (
          <>
            <SettingsCard
              id="auto-text-reply"
              title={t("settingsMore.autoTextsGroupReply")}
              description={t("settingsMore.autoTextsGroupReplyIntro")}
            >
              <div className="-my-2 divide-y divide-border-subtle">
                <SwitchRow field="hold_scheduled_on_reply" saver={saver} />
                <SwitchRow field="hold_reminders_on_reply" saver={saver} />
                <SwitchRow field="hold_rating_ask_on_reply" saver={saver} />
              </div>
            </SettingsCard>
            <SettingsCard id="auto-text-wait" title={t("settingsMore.autoTextsGroupWait")}>
              <div className="-my-2 divide-y divide-border-subtle">
                <PickerRow field="auto_reply_cooldown_minutes" saver={saver} />
                <PickerRow field="scheduled_text_expiry_hours" saver={saver} />
                <PickerRow field="reminder_expiry_hours" saver={saver} />
                <PickerRow field="rating_ask_expiry_hours" saver={saver} />
                <SwitchRow
                  field="hold_reminders_unverified_calendar"
                  note="settingsMore.autoTextsHoldCalendarNote"
                  saver={saver}
                />
              </div>
            </SettingsCard>
          </>
        )}
      </div>
    </>
  );
}

/**
 * Settings > Automatic texts, below the texts an owner words: the rating
 * question, then how texts wait. Numbers are picked from a short list, never
 * typed. Each control saves on its own and shows what the server answered, so a refused change snaps back.
 */
export function AutomaticTextsGroups({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const [error, setError] = useState<string | null>(null);

  const saver: Saver = {
    settings: readAutomaticTextSettings(company),
    disabled: !canEdit || update.isPending,
    save: (patch) => {
      setError(null);
      update.mutate(patch, {
        onError: (cause) => {
          const message =
            cause instanceof ApiError
              ? cause.message
              : t("settingsMore.autoTextsSaveFailed");
          setError(message);
          toast.error(message);
        },
      });
    },
  };

  return (
    <>
      <RatingQuestionCard company={company} saver={saver} />
      <MoreOptions saver={saver} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
