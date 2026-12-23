"use client";

/**
 * Settings › Calling (D43 Calls v2). The browser is the phone: calls ring
 * every signed-in member in the app, unanswered calls take a voicemail, and
 * the missed-call text-back still fires. This page is the whole calling
 * surface — the text-back message, the voicemail greeting, carrier call
 * screening, and caller ID (CNAM both directions). Cell forwarding is GONE
 * (D43 deleted it), so there is no cell to configure anywhere.
 */
import { ChoiceCards } from "@/components/ui/choice-cards";
import { SettingChoiceNote } from "@/components/settings/setting-choice-note";
import { CallEffectNote } from "@/components/settings/call-effect-note";
import { copyForContact } from "@loonext/shared";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AfterHoursCallsCard } from "@/components/settings/after-hours-calls-card";
import { AutoMessageField, customMessage } from "@/components/settings/auto-message-field";
import { CallerIdCard } from "@/components/settings/caller-id-card";
import { RingCard } from "@/components/settings/ring-card";
import { VoicemailCard } from "@/components/settings/voicemail-card";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { onlyHostedNumbers } from "@/components/settings/text-enable-state";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  usSendApproved,
  usTextingOff,
} from "@/components/thread/composer-banner";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { previewMissedCallText } from "@/lib/settings/away-preview";
import type { CompanyView } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";

function CallingSkeleton() {
  const t = useT();
  return (
    <div className="space-y-4" aria-label={t("appShell.callingLoading")}>
      <Skeleton className="h-72 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </div>
  );
}

/**
 * The missed-call text-back (#192): the TOGGLE decides whether the text goes
 * out; the message always exists (a product default lives server-side, and
 * the owner's text overrides only when non-blank). So there is no Save
 * button: the toggle saves on flip, the message autosaves as you type, and
 * the input only shows while the feature is on.
 */
function TextBackCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateCompany();
  // A separate mutation, so a message save never swallows a failed toggle's onError revert.
  const updateMessage = useUpdateCompany();
  const [enabled, setEnabled] = useState(company.mctb_enabled);
  const [error, setError] = useState<string | null>(null);
  const defaultText = copyForContact(null, company.locale).missedCallTextBack;
  const messageField = useDebouncedAutosave({
    value: company.mctb_message ?? defaultText,
    normalize: (draft) => customMessage(draft, defaultText) ?? "",
    save: (next) =>
      updateMessage.mutateAsync({ mctb_message: next.length > 0 ? next : null }),
  });
  const message = messageField.draft;
  let messageError: string | null = null;
  if (messageField.state === "error") {
    messageError =
      messageField.error instanceof ApiError
        ? messageField.error.message
        : t("appShell.saveFailed");
  }

  // Another admin's toggle flip always reflects.
  useEffect(() => {
    setEnabled(company.mctb_enabled);
  }, [company.mctb_enabled]);

  function toggle(next: boolean) {
    setError(null);
    setEnabled(next); // optimistic; reverted on error below
    update.mutate(
      { mctb_enabled: next },
      {
        onError: (cause) => {
          setEnabled(company.mctb_enabled);
          setError(
            cause instanceof ApiError
              ? cause.message
              : t("appShell.saveFailed"),
          );
        },
      },
    );
  }

  // previewMissedCallText, not previewAwayMessage: the server sends this with
  // no contact name (a missed call is usually a brand-new caller), so the
  // preview must drop {first_name} exactly as the wire does — never show a
  // sample name that won't ship.
  const preview = previewMissedCallText(
    customMessage(message, defaultText) ?? defaultText,
    company.name,
  );

  return (
    <SettingsCard id="missed-call-text-back"
      title={t("appShell.mctbTitle")}
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="mctb-enabled" className="text-sm font-medium">
              {t("appShell.mctbEnabledLabel")}
            </Label>
            <p className="text-sm text-muted-foreground">
              {t("appShell.mctbEnabledBody")}
            </p>
          </div>
          <Switch
            id="mctb-enabled"
            checked={enabled}
            disabled={!canEdit}
            onCheckedChange={toggle}
          />
        </div>

        {/* The send gates refuse a US destination until the campaign is
            approved, and the text-back is skipped without a trace when they
            do. A caller who is never texted back is the whole point of the
            feature, so say it at the switch rather than let it look on. */}
        {enabled && !usSendApproved(company) ? (
          <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">
            {usTextingOff(company)
              ? t("appShell.mctbUsTextingOff")
              : t("appShell.mctbUsPendingApproval")}
          </p>
        ) : null}

        {enabled && (
          <AutoMessageField
            id="mctb-message"
            label={t("appShell.mctbMessageLabel")}
            value={message}
            defaultText={defaultText}
            maxLength={1000}
            disabled={!canEdit}
            hint={t("appShell.mctbHint")}
            status={
              <p
                aria-live="polite"
                className={
                  `text-[11px] text-muted-foreground transition-opacity duration-150 ${messageField.state === "saving" ||
                  messageField.state === "saved"
                    ? "opacity-100"
                    : "opacity-0"}`
                }
              >
                {messageField.state === "saving"
                  ? t("common.saving")
                  : (messageField.state === "saved"
                    ? t("common.saved")
                    : "")}
              </p>
            }
            sent={{ label: t("appShell.mctbPreviewLabel"), text: preview }}
            onChange={(next) => messageField.setDraft(next)}
            onBlur={() => messageField.onBlur()}
          />
        )}

        {(error ?? messageError) && (
          <p role="alert" className="text-sm text-destructive">
            {error ?? messageError}
          </p>
        )}
        {!canEdit && (
          <p className="text-xs text-muted-foreground">
            {t("appShell.mctbOwnersOnly")}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}

/**
 * A function of `t` rather than a module constant: the three options are read
 * by a person, so they belong to the reader's language and cannot be resolved
 * before a component is mounted. The VALUES are the wire's and never move.
 */
function screeningChoices(t: Translate): {
  value: CompanyView["call_screening"];
  label: string;
  detail: string;
}[] {
  return [
    {
      value: "off",
      label: t("appShell.screeningOffLabel"),
      detail: t("appShell.screeningOffDetail"),
    },
    {
      value: "flag",
      label: t("appShell.screeningFlagLabel"),
      detail: t("appShell.screeningFlagDetail"),
    },
    {
      value: "divert",
      label: t("appShell.screeningDivertLabel"),
      detail: t("appShell.screeningDivertDetail"),
    },
  ];
}

/** D43: carrier call screening — off / flag (label) / divert (voicemail). */
function ScreeningCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const choices = screeningChoices(t);
  const update = useUpdateCompany();
  const [error, setError] = useState<string | null>(null);
  // Optimistic selection: the choice + aria-checked move at the click, and the
  // radios are never disabled mid-interaction (disabling the just-focused radio
  // dropped keyboard focus). Cleared once the saved server value catches up.
  const [pending, setPending] = useState<CompanyView["call_screening"] | null>(
    null,
  );
  const activeScreening = pending ?? company.call_screening;
  useEffect(() => {
    if (pending !== null && company.call_screening === pending) setPending(null);
  }, [company.call_screening, pending]);

  function choose(value: CompanyView["call_screening"]) {
    if (value === activeScreening) return;
    setError(null);
    setPending(value);
    update.mutate(
      { call_screening: value },
      {
        onSuccess: () => toast.success(t("appShell.screeningUpdated")),
        onError: (cause) => {
          setPending(null); // revert the optimistic selection
          setError(
            cause instanceof ApiError
              ? cause.message
              : t("appShell.saveFailed"),
          );
        },
      },
    );
  }

  return (
    <SettingsCard id="call-screening"
      title={t("appShell.screeningTitle")}
      description={t("appShell.screeningDescription")}
    >
      <ChoiceCards
        ariaLabel={t("appShell.screeningTitle")}
        value={activeScreening}
        disabled={!canEdit}
        onChange={choose}
        options={choices.map((choice) => ({
          value: choice.value,
          label: choice.label,
          description: choice.detail,
        }))}
      />
      <SettingChoiceNote
        settingKey="call_screening"
        defaultLabel={t("appShell.screeningFlagLabel")}
      />
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {!canEdit && (
        <p className="mt-3 text-xs text-muted-foreground">
          {t("appShell.screeningOwnersOnly")}
        </p>
      )}
      <CallEffectNote reason="screened" />
    </SettingsCard>
  );
}

export default function CallingSettingsPage() {
  const t = useT();
  const company = useCompany();
  const { role } = useActiveCompany();
  const canEdit = role === "owner" || role === "admin";

  return (
    <SettingsPage title={t("appShell.callingTitle")}>
      <p className="text-sm text-muted-foreground">{t("appShell.emergencyCallingDisclosure")}</p>
      {company.isPending ? (
        <CallingSkeleton />
      ) : (company.isError ? (
        <LoadError onRetry={() => void company.refetch()} />
      ) : (
        <div className="space-y-6">
          {/* A text-enabled landline's calls ring the owner's existing
              carrier, so there is no Loonext call to answer or voicemail. */}
          {onlyHostedNumbers(company.data.numbers) && (
            <p className="text-sm text-muted-foreground">
              {t("appShell.callingHostedOnly")}
            </p>
          )}
          <TextBackCard company={company.data} canEdit={canEdit} />
          <VoicemailCard company={company.data} canEdit={canEdit} />
          {/* #278: after the voicemail cards, before screening — it is a
              routing decision about the SAME calls the cards above describe,
              and it reads as a qualifier on them rather than a new subject. */}
          {/* #278: how they ring first, then the exception — "this is how a
              call reaches you… except after hours" reads in that order. */}
          <RingCard company={company.data} canEdit={canEdit} />
          <AfterHoursCallsCard company={company.data} canEdit={canEdit} />
          <ScreeningCard company={company.data} canEdit={canEdit} />
          <CallerIdCard company={company.data} canEdit={canEdit} />
        </div>
      ))}
    </SettingsPage>
  );
}
