"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { MERGE_FIELD_TOKENS, REMINDER_RULES_CAP, reminderOffsetLabel } from "@loonext/shared";

import { MessageBox, useMessageWords } from "@/components/settings/auto-message-field";
import { SimpleSelect } from "@/components/ui/simple-select";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useReminderRules, useSaveReminderRules } from '@/lib/api/appointment-reminders';
import type { ReminderRule } from '@/lib/api/appointment-reminders';

/**
 * #237: the text that stops a no-show.
 *
 * - No workspace sends reminders until somebody switches one on. Until then the
 *   suggested ones are here, off.
 * - A switch saves when it is pressed, like every other automatic text. Changed
 *   words or times wait for Save, because saving them moves reminders that are
 *   already planned. A switch pressed in between waits for that same Save.
 * - One that is off is its row and nothing more, and keeps its words. Only then
 *   can it be removed, to make room for another.
 * - Two at most, at fixed times: the day before, so the customer can still move
 *   it, and a couple of hours out, so somebody is home.
 */

/** The offsets an owner may pick between, in the order they fire. */
const OFFSET_CHOICES = [2880, 1440, 240, 120, 60] as const;

interface DraftRule extends ReminderRule {
  draftId: string;
}

function draftRules(rules: ReminderRule[]): DraftRule[] {
  return rules.map((rule) => ({ ...rule, draftId: rule.id ?? String(rule.offset_minutes) }));
}

/** What the card starts from: the saved reminders, or the suggested ones, off. */
function startingRules(data: {
  rules: ReminderRule[];
  suggested: Omit<ReminderRule, "enabled">[];
}): DraftRule[] {
  return draftRules(
    data.rules.length > 0
      ? data.rules
      : data.suggested.map((rule) => ({ ...rule, enabled: false })),
  );
}

/** What is sent, and what counts as a change. */
function contentOf(rules: DraftRule[]): ReminderRule[] {
  return rules.map(({ offset_minutes, body, enabled }) => ({ offset_minutes, body, enabled }));
}

export function ReminderRulesCard({
  businessName,
  canEdit,
}: {
  businessName: string;
  canEdit: boolean;
}) {
  const t = useT();
  const words = useMessageWords(MERGE_FIELD_TOKENS, businessName);
  const query = useReminderRules();
  const save = useSaveReminderRules();
  const [draft, setDraft] = useState<DraftRule[] | null>(
    () => query.data ? startingRules(query.data) : null,
  );

  // Seeded once the server answers, and re-seeded whenever it does.
  useEffect(() => {
    if (query.data) setDraft(startingRules(query.data));
  }, [query.data]);

  if (draft === null) {
    return (
      <SettingsCard id="appointment-reminders"
        title={t("settingsMore.remindersTitle")}
        description={t("settingsMore.remindersDescription")}
      >
        {query.isError ? (
          <LoadError variant="inline" onRetry={() => void query.refetch()} />
        ) : (
          <Skeleton className="h-24 w-full" />
        )}
      </SettingsCard>
    );
  }

  const suggested = query.data?.suggested ?? [];
  const cap = query.data?.cap ?? REMINDER_RULES_CAP;
  const saved = query.data ? startingRules(query.data) : [];
  const dirty = JSON.stringify(contentOf(draft)) !== JSON.stringify(contentOf(saved));
  const disabled = !canEdit || save.isPending;
  const canRemove = canEdit && draft.length > 1 && (query.data?.rules.length ?? 0) > 0;

  function update(index: number, patch: Partial<ReminderRule>) {
    setDraft((current) =>
      (current ?? []).map((rule, i) =>
        i === index ? { ...rule, ...patch } : rule,
      ),
    );
  }

  function toggle(index: number, enabled: boolean) {
    const next = (draft ?? []).map((rule, i) => (i === index ? { ...rule, enabled } : rule));
    setDraft(next);
    if (dirty) return;
    void commit(next).then((isSaved) => {
      if (!isSaved) setDraft(saved);
    });
  }

  async function commit(rules: DraftRule[]): Promise<boolean> {
    try {
      const result = await save.mutateAsync(contentOf(rules));
      const count = result.replanned_jobs ?? 0;
      if (!result.rules.some((rule) => rule.enabled)) {
        toast.success(t("settingsMore.remindersAllOff"));
      } else if (count > 0) {
        const message = count === 1 ? "settingsMore.remindersUpdatingOne" : "settingsMore.remindersUpdatingMany";
        toast.success(t(message, { count }));
      } else {
        toast.success(t("settingsMore.remindersSaved"));
      }
      return true;
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : t("settingsMore.saveFailedGenericRetry"),
      );
      return false;
    }
  }

  return (
    <SettingsCard id="appointment-reminders"
      title={t("settingsMore.remindersTitle")}
      description={t("settingsMore.remindersDescription")}
    >
      <div className="space-y-5">
        {draft.map((rule, index) => {
          const when = reminderOffsetLabel(rule.offset_minutes, t);
          return (
            <div key={rule.draftId} className="space-y-2">
              <div className="flex items-center gap-2">
                <Label className="sr-only" htmlFor={`offset-${index}`}>
                  {t("settingsMore.remindersOffsetLabel")}
                </Label>
                <SimpleSelect
                  id={`offset-${index}`}
                  value={String(rule.offset_minutes)}
                  disabled={disabled}
                  onValueChange={(next) => update(index, { offset_minutes: Number(next) })}
                  options={OFFSET_CHOICES.map((minutes) => ({
                    value: String(minutes),
                    label: reminderOffsetLabel(minutes, t),
                  }))}
                  className="w-48"
                />
                <div className="ml-auto flex items-center gap-3">
                  {canRemove && !rule.enabled && (
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t("settingsMore.remindersRemoveAria", {
                        when: when.toLowerCase(),
                      })}
                      onClick={() => setDraft(draft.filter((_, i) => i !== index))}
                      className="tap-target rounded-app-ctrl p-1 text-app-muted transition-colors duration-150 hover:bg-app-line-soft hover:text-app-ink"
                    >
                      <X className="size-4" strokeWidth={1.75} aria-hidden />
                    </button>
                  )}
                  <Switch
                    aria-label={when}
                    checked={rule.enabled}
                    disabled={disabled}
                    onCheckedChange={(enabled) => toggle(index, enabled)}
                  />
                </div>
              </div>
              {rule.enabled && (
                <MessageBox
                  value={rule.body}
                  words={words}
                  disabled={disabled}
                  rows={3}
                  aria-label={t("settingsMore.remindersBodyAria", { when: when.toLowerCase() })}
                  onChange={(body) => update(index, { body })}
                />
              )}
            </div>
          );
        })}

        {canEdit && draft.length < cap && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const draftId = crypto.randomUUID();
              setDraft((current) => [
                ...(current ?? []),
                {
                  offset_minutes:
                    OFFSET_CHOICES.find(
                      (minutes) =>
                        !(current ?? []).some(
                          (rule) => rule.offset_minutes === minutes,
                        ),
                    ) ?? 120,
                  body: suggested[1]?.body ?? "",
                  enabled: true,
                  draftId,
                },
              ]);
            }}
          >
            <Plus className="size-3.5" strokeWidth={1.75} />
            {t("settingsMore.remindersAddAnother")}
          </Button>
        )}
      </div>
      {canEdit && dirty && !save.isPending && (
        <div className="mt-5 flex items-center gap-2">
          <Button onClick={() => void commit(draft)}>
            {t("settingsMore.remindersSaveAction")}
          </Button>
          <Button variant="outline" onClick={() => setDraft(saved)}>
            {t("settingsMore.discard")}
          </Button>
        </div>
      )}
    </SettingsCard>
  );
}
