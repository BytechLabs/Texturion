"use client";

import { hasBusinessHours } from "@loonext/shared";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { ClosedDatesCard } from "@/components/settings/closed-dates-card";
import { OnCallCard } from "@/components/settings/on-call-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { WeeklyHoursGrid } from "@/components/settings/weekly-hours-grid";
import { ApiError } from "@/lib/api/error";
import { timezoneName } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { useT } from "@/i18n/provider";
import {
  isDirty,
  toBusinessHours,
  toFormState,
  usualWeek,
} from "@/lib/settings/business-hours-form";
import type { DayFormState } from "@/lib/settings/business-hours-form";
import type { CompanyView } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

function HoursSkeleton() {
  const t = useT();
  return (
    <div className="space-y-4" aria-label={t("appShell.hoursLoading")}>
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
    <SettingsCard
      id="business-hours"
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
      {/* The first row brings its own space above. */}
      <div className={cn("space-y-3", hoursSet && "-mt-4")}>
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
        <p className="text-xs text-muted-foreground">
          {t("appShell.hoursDescription", { timezone: timezoneName(company.timezone, t.locale) })}
        </p>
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

export default function BusinessHoursSettingsPage() {
  const t = useT();
  const company = useCompany();
  const { role } = useActiveCompany();
  const canEdit = role === "owner" || role === "admin";

  return (
    <SettingsPage title={t("settingsMore.navHours")}>
      {company.isPending ? (
        <HoursSkeleton />
      ) : (company.isError ? (
        <LoadError onRetry={() => void company.refetch()} />
      ) : (
        <div className="space-y-6">
          <BusinessHoursCard company={company.data} canEdit={canEdit} />
          <ClosedDatesCard company={company.data} canEdit={canEdit} />
          <OnCallCard company={company.data} canEdit={canEdit} />
        </div>
      ))}
    </SettingsPage>
  );
}
