"use client";

import {
  awayEmergencyNotice,
  copyForContact,
  effectiveEmergencyKeywords,
  hasBusinessHours,
} from "@loonext/shared";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { AutoMessageForm } from "@/components/settings/auto-message-form";
import { CompanySwitchRow } from "@/components/settings/company-switch-row";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import {
  usSendApproved,
  usTextingOff,
} from "@/components/thread/composer-banner";
import { ClosedDatesCard } from "@/components/settings/closed-dates-card";
import { EmergencyCard } from "@/components/settings/emergency-card";
import { EmergencyNotice } from "@/components/settings/emergency-notice";
import { OnCallCard } from "@/components/settings/on-call-card";
import { ReminderRulesCard } from "@/components/settings/reminder-rules-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { WeeklyHoursGrid } from "@/components/settings/weekly-hours-grid";
import { ApiError } from "@/lib/api/error";
import { timezoneName } from "@/lib/format/time";

import { useT } from "@/i18n/provider";
import { previewAwayMessage } from "@/lib/settings/away-preview";
import {
  isDirty,
  toBusinessHours,
  toFormState,
  usualWeek,
} from "@/lib/settings/business-hours-form";
import type { DayFormState } from "@/lib/settings/business-hours-form";
import type { CompanyView } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

function AwaySkeleton() {
  const t = useT();
  return (
    <div className="space-y-4" aria-label={t("appShell.awayLoading")}>
      <Skeleton className="h-64 w-full rounded-lg" />
      <Skeleton className="h-56 w-full rounded-lg" />
    </div>
  );
}

/** The per-weekday open/close grid (Step 1: business hours, company-local). */
function BusinessHoursCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const saved = useMemo(
    () => toFormState(company.business_hours),
    [company.business_hours],
  );
  const hoursSet = hasBusinessHours(company.business_hours);
  const starting = useMemo(
    () => (hoursSet ? saved : usualWeek()),
    [hoursSet, saved],
  );
  const [days, setDays] = useState<DayFormState[]>(starting);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDays(starting), [starting]);

  const dirty = isDirty(days, saved);

  function patchDay(weekday: string, patch: Partial<DayFormState>) {
    setDays((prev) =>
      prev.map((d) => (d.weekday === weekday ? { ...d, ...patch } : d)),
    );
  }

  function save() {
    setError(null);
    update.mutate(
      { business_hours: toBusinessHours(days) },
      {
        onSuccess: () => toast.success(t("appShell.hoursSaved")),
        onError: (cause) =>
          setError(
            cause instanceof ApiError
              ? cause.message
              : t("appShell.hoursSaveFailed"),
          ),
      },
    );
  }

  return (
    <SettingsCard id="business-hours"
      title={t("appShell.hoursTitle")}
      description={t("appShell.hoursDescription", {
        timezone: timezoneName(company.timezone, t.locale),
      })}
      footer={
        canEdit && dirty ? (
          <div className="flex items-center justify-end">
            <Button onClick={save} disabled={update.isPending}>
              {update.isPending
                ? t("common.saving")
                : t("appShell.hoursSaveAction")}
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {!hoursSet && (
          <p className="text-sm">
            {t("settingsMore.hoursNotSet")}
            {canEdit && ` ${t("appShell.hoursUsualWeek")}`}
          </p>
        )}
        {/*
          #307: the same grid a single number's hours use. Two copies would
          have drifted the first time either was touched.
        */}
        {(hoursSet || canEdit) && (
          <WeeklyHoursGrid
            days={days}
            disabled={!canEdit || update.isPending}
            idPrefix="open"
            onChange={patchDay}
          />
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!canEdit && (
          <p className="text-xs text-muted-foreground">
            {t("appShell.hoursOwnersOnly")}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}

/** Whether customers are texted back while the business is closed, and with what. */
function AwayReplyCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();

  return (
    <SettingsCard id="away-reply" title={t("appShell.awayTitle")}>
      <CompanySwitchRow
        settingKey="away_enabled"
        saved={company.away_enabled}
        onByDefault={false}
        canEdit={canEdit}
        label={t("appShell.awayEnabledLabel")}
      >
        {(on) =>
          on && (
            <>
              {/* #721: with no hours set, only a closed date sends the reply. */}
              {!hasBusinessHours(company.business_hours) && (
                <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">
                  {t("appShell.awayNoHours")}
                </p>
              )}
              {/* A reply to a US number is dropped without a trace until US
                  texting is approved, so the switch has to say so. */}
              {!usSendApproved(company) && (
                <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">
                  {usTextingOff(company)
                    ? t("appShell.awayUsTextingOff")
                    : t("appShell.awayUsPendingApproval")}
                </p>
              )}
              <AutoMessageForm
                settingKey="away_message"
                label={t("appShell.awayMessageLabel")}
                hint={t("appShell.awayMergeHint")}
                saved={company.away_message}
                defaultText={copyForContact(null, company.locale).awayReply}
                canEdit={canEdit}
                saveLabel={t("appShell.awaySaveAction")}
                savedNotice={t("appShell.awaySaved")}
                sent={(message) => ({
                  label: t("appShell.awayPreview"),
                  text: previewAwayMessage(message, company.name),
                })}
              >
                {/* With the emergency alert off, the Emergency card says so. */}
                {(message) =>
                  company.emergency_keyword_enabled && (
                    <EmergencyNotice
                      notice={awayEmergencyNotice({
                        say: t,
                        emergencyEnabled: true,
                        awayMessage: message,
                        keywords: effectiveEmergencyKeywords(
                          company.emergency_effective_keywords,
                        ),
                      })}
                    />
                  )
                }
              </AutoMessageForm>
            </>
          )
        }
      </CompanySwitchRow>
      {!canEdit && (
        <p className="mt-4 text-xs text-muted-foreground">
          {t("appShell.awayOwnersOnly")}
        </p>
      )}
    </SettingsCard>
  );
}

export default function AwayReplySettingsPage() {
  const t = useT();
  const company = useCompany();
  const { role } = useActiveCompany();
  const canEdit = role === "owner" || role === "admin";

  return (
    <SettingsPage title={t("settingsMore.navHours")}>
      {company.isPending ? (
        <AwaySkeleton />
      ) : (company.isError ? (
        <LoadError onRetry={() => void company.refetch()} />
      ) : (
        <div className="space-y-6">
          <BusinessHoursCard company={company.data} canEdit={canEdit} />
          <ClosedDatesCard company={company.data} canEdit={canEdit} />
          <AwayReplyCard company={company.data} canEdit={canEdit} />
          {/* #460: under the away reply, whose words tell a customer what to text. */}
          <EmergencyCard company={company.data} canEdit={canEdit} />
          <OnCallCard canEdit={canEdit} />
          <ReminderRulesCard canEdit={canEdit} />
        </div>
      ))}
    </SettingsPage>
  );
}
