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
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useReminderRules, useSaveReminderRules } from '@/lib/api/appointment-reminders';
import type { ReminderRule } from '@/lib/api/appointment-reminders';

/**
 * #237 — the text that stops a no-show.
 *
 * Design notes, and the principles behind them:
 *
 * - **OFF is the honest starting state, and it says so.** No workspace gets
 *   reminders until somebody here turns them on. The empty card is therefore
 *   not a failure to configure — it is the current, correct answer — so it
 *   reads as an offer ("Set up reminders") rather than as an empty form
 *   waiting to be filled. *Applying: Smart Defaults, without applying them.*
 * - **Two offsets at most.** The day before, so the customer
 *   can still move it, and a couple of hours out, so somebody is home. A crew
 *   that texts five times is a crew whose customers stop reading.
 * - **The wording is one textarea per rule, not a builder.** These are two
 *   sentences a trade writes once. A template picker, merge-field chips and a
 *   preview pane would be more product than the decision has.
 * - **A reminder is there or it isn't.** There is no switch beside Remove. One
 *   that was switched off before stays off until somebody turns it on.
 * - **Ethical friction on the destructive edge only.** Removing a rule is one
 *   click — it is undoable by adding it back, and nothing has been sent. The
 *   friction is that nothing saves until Save: an owner editing the wording of
 *   a text that goes to every customer should be able to change their mind by
 *   navigating away.
 *
 * The offsets are fixed choices rather than a free number field. "Every N
 * minutes before" is a question nobody in a van wants to answer, and the two
 * that matter are already the industry's.
 */

/** The offsets an owner may pick between, in the order they fire. */
const OFFSET_CHOICES = [2880, 1440, 240, 120, 60] as const;

interface DraftRule extends ReminderRule {
  draftId: string;
}

function draftRules(rules: ReminderRule[]): DraftRule[] {
  return rules.map((rule) => ({ ...rule, draftId: rule.id ?? String(rule.offset_minutes) }));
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
    () => query.data ? draftRules(query.data.rules) : null,
  );

  // Seeded once the server answers, and re-seeded whenever it does. Keeping a
  // draft rather than editing the query cache means navigating away discards
  // an unsaved edit, which is the whole of this card's friction model.
  useEffect(() => {
    if (query.data) setDraft(draftRules(query.data.rules));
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
  const dirty =
    JSON.stringify(draft.map(({ draftId: _draftId, ...rule }) => rule)) !==
    JSON.stringify(query.data?.rules ?? []);

  function update(index: number, patch: Partial<ReminderRule>) {
    setDraft((current) =>
      (current ?? []).map((rule, i) =>
        i === index ? { ...rule, ...patch } : rule,
      ),
    );
  }

  async function commit(rules: ReminderRule[]) {
    try {
      const result = await save.mutateAsync(rules);
      const count = result.replanned_jobs ?? 0;
      if (!result.rules.some((rule) => rule.enabled)) {
        toast.success(t("settingsMore.remindersAllOff"));
      } else if (count > 0) {
        const message = count === 1 ? "settingsMore.remindersUpdatingOne" : "settingsMore.remindersUpdatingMany";
        toast.success(t(message, { count }));
      } else {
        toast.success(t("settingsMore.remindersSaved"));
      }
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : t("settingsMore.saveFailedGenericRetry"),
      );
    }
  }

  return (
    <SettingsCard id="appointment-reminders"
      title={t("settingsMore.remindersTitle")}
      description={t("settingsMore.remindersDescription")}
    >
      {draft.length === 0 ? (
        <div className="space-y-3">
          {/* The honest empty state: off is a state, not a gap. */}
          <p className="text-[13px] text-app-muted">
            {t(dirty ? "settingsMore.remindersRemovedUnsaved" : "settingsMore.remindersOffBody")}
          </p>
          {canEdit && !dirty && suggested.length > 0 && (
            <Button
              variant="outline"
              onClick={() =>
                setDraft(
                  draftRules(suggested.map((rule) => ({ ...rule, enabled: true }))),
                )
              }
            >
              {t("settingsMore.remindersSetUp")}
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {draft.map((rule, index) => (
            <div key={rule.draftId} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Label className="sr-only" htmlFor={`offset-${index}`}>
                    {t("settingsMore.remindersOffsetLabel")}
                  </Label>
                  <SimpleSelect
                    id={`offset-${index}`}
                    value={String(rule.offset_minutes)}
                    disabled={!canEdit}
                    onValueChange={(next) =>
                      update(index, { offset_minutes: Number(next) })
                    }
                    options={OFFSET_CHOICES.map((minutes) => ({
                      value: String(minutes),
                      label: reminderOffsetLabel(minutes, t),
                    }))}
                    className="w-48"
                  />
                  {!rule.enabled && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canEdit}
                      onClick={() => update(index, { enabled: true })}
                    >
                      {t("settingsMore.remindersTurnOn")}
                    </Button>
                  )}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={t("settingsMore.remindersRemoveAria", {
                      when: reminderOffsetLabel(
                        rule.offset_minutes,
                        t,
                      ).toLowerCase(),
                    })}
                    onClick={() =>
                      setDraft((current) =>
                        (current ?? []).filter((_, i) => i !== index),
                      )
                    }
                    className="tap-target rounded-app-ctrl px-2 py-1 text-[12px] text-app-muted transition-colors duration-150 hover:bg-app-line-soft hover:text-app-ink"
                  >
                    <X className="size-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </div>
              <MessageBox
                value={rule.body}
                words={words}
                disabled={!canEdit || !rule.enabled}
                rows={3}
                aria-label={t("settingsMore.remindersBodyAria", {
                  when: reminderOffsetLabel(rule.offset_minutes, t).toLowerCase(),
                })}
                onChange={(body) => update(index, { body })}
              />
            </div>
          ))}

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
      )}
      {/* Removing the last reminder is a change to save too: it turns them off. */}
      {canEdit && dirty && (
        <div className="mt-5 flex items-center gap-2">
          <Button disabled={save.isPending} onClick={() => void commit(draft)}>
            {t("settingsMore.remindersSaveAction")}
          </Button>
          <Button
            variant="outline"
            onClick={() => setDraft(draftRules(query.data?.rules ?? []))}
          >
            {t("settingsMore.discard")}
          </Button>
        </div>
      )}
    </SettingsCard>
  );
}
