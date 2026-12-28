"use client";

/**
 * Settings › Calling (D43 Calls v2). The browser is the phone: calls ring
 * every signed-in member in the app and unanswered calls take a voicemail.
 * This page is the voicemail greeting, how the phones ring, carrier call
 * screening, and caller ID (CNAM both directions). Cell forwarding is GONE
 * (D43 deleted it), so there is no cell to configure anywhere.
 */
import { ChoiceCards } from "@/components/ui/choice-cards";
import { SettingChoiceNote } from "@/components/settings/setting-choice-note";
import { CallEffectNote } from "@/components/settings/call-effect-note";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AfterHoursCallsCard } from "@/components/settings/after-hours-calls-card";
import { CallerIdCard } from "@/components/settings/caller-id-card";
import { RingCard } from "@/components/settings/ring-card";
import { VoicemailCard } from "@/components/settings/voicemail-card";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { onlyHostedNumbers } from "@/components/settings/text-enable-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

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
      summary={choices.find((choice) => choice.value === activeScreening)?.label}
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
