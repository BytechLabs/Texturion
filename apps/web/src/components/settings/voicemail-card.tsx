"use client";

import { resolveLocale } from "@loonext/shared";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AutoMessageField, customMessage } from "@/components/settings/auto-message-field";
import { GreetingRecorder } from "@/components/settings/greeting-recorder";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { makeTranslate, useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";
import {
  formatDuration,
  useDeleteGreeting,
  useVoicemailGreetings,
} from "@/lib/api/voicemail-greetings";
import type { VoicemailGreeting } from "@/lib/api/voicemail-greetings";

/** The select's "read my written greeting" choice; Radix cannot hold an empty value. */
const WRITTEN = "__written__";

/**
 * Mirrors the server's spoken default (inbound-ring.ts `defaultGreeting`), in the
 * workspace's language: the caller hears it, not the person reading this screen.
 */
function defaultGreeting(company: CompanyView): string {
  return makeTranslate(resolveLocale(null, company.locale))("settings.defaultVoicemailGreeting", {
    name: company.name,
  });
}

/** What callers hear when nobody answers: a recording, or written words read aloud. */
export function VoicemailCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const remove = useDeleteGreeting();
  const greetings = useVoicemailGreetings(canEdit);
  const recordings = greetings.data?.data ?? [];
  const readsAloud = !company.voicemail_greeting_id;
  const playing = recordings.find((row) => row.id === company.voicemail_greeting_id);

  const defaultText = defaultGreeting(company);
  const saved = company.voicemail_greeting ?? defaultText;
  const [greeting, setGreeting] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<VoicemailGreeting | null>(null);

  useEffect(() => setGreeting(saved), [saved]);

  const changed = customMessage(greeting, defaultText) !== customMessage(saved, defaultText);

  function save(patch: Parameters<typeof update.mutate>[0]) {
    setError(null);
    update.mutate(patch, {
      onSuccess: () => toast.success(t("appShell.voicemailGreetingSaved")),
      onError: (cause) =>
        setError(cause instanceof ApiError ? cause.message : t("appShell.saveFailed")),
    });
  }

  function deleteRecording(id: string) {
    setDeleting(null);
    remove.mutate(id, {
      onSuccess: () => toast.success(t("settingsMore.greetingDeleted")),
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError ? cause.message : t("settingsMore.greetingDeleteFailed"),
        ),
    });
  }

  const line = readsAloud ? saved : playing?.name ?? t("appShell.voicemailPlaysLabel");

  return (
    <SettingsCard
      id="voicemail"
      title={t("appShell.voicemailTitle")}
      description={t("appShell.voicemailDescription")}
      summary={changed && !update.isPending ? undefined : line}
    >
      <div className="space-y-4">
        {recordings.length > 0 && (
          <div className="space-y-2">
            <Label htmlFor="vm-plays">{t("appShell.voicemailPlaysLabel")}</Label>
            <div className="flex items-center gap-2">
              <SimpleSelect
                id="vm-plays"
                className="w-full sm:w-80"
                disabled={update.isPending}
                value={playing?.id ?? WRITTEN}
                onValueChange={(next) =>
                  save({ voicemail_greeting_id: next === WRITTEN ? null : next })
                }
                options={[
                  { value: WRITTEN, label: t("settingsMore.numberIdentityWrittenGreeting") },
                  ...recordings.map((row) => ({
                    value: row.id,
                    label: `${row.name} (${formatDuration(row.duration_ms)})`,
                  })),
                ]}
              />
              {playing && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("settingsMore.greetingDeleteAria", { name: playing.name })}
                  disabled={remove.isPending}
                  onClick={() => setDeleting(playing)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>
        )}
        {readsAloud && (
          <AutoMessageField
            label={t("appShell.voicemailGreetingLabel")}
            value={greeting}
            defaultText={defaultText}
            maxLength={500}
            disabled={!canEdit || update.isPending}
            hint={recordings.length === 0 ? t("appShell.voicemailGreetingHint") : undefined}
            onChange={setGreeting}
          />
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {canEdit ? (
          <div className="flex flex-wrap items-start justify-between gap-2">
            <GreetingRecorder useFor="voicemail" />
            {changed && readsAloud && (
              <Button
                className="ml-auto"
                disabled={update.isPending}
                onClick={() => save({ voicemail_greeting: customMessage(greeting, defaultText) })}
              >
                {update.isPending ? t("common.saving") : t("appShell.voicemailSaveAction")}
              </Button>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t("appShell.voicemailOwnersOnly")}</p>
        )}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("settingsMore.greetingDeleteTitle", { name: deleting?.name ?? "" })}
        description={t("settingsMore.greetingDeleteBody")}
        cancelLabel={t("settingsMore.keepIt")}
        confirmLabel={t("common.delete")}
        pending={remove.isPending}
        onConfirm={() => deleting && deleteRecording(deleting.id)}
      />
    </SettingsCard>
  );
}
