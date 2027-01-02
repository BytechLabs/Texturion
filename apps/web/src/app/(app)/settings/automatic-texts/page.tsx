"use client";

import { AutomaticTextsGroups } from "@/components/settings/automatic-texts-groups";
import { AwayReplyCard } from "@/components/settings/away-reply-card";
import { EmergencyCard } from "@/components/settings/emergency-card";
import { FrontDeskCard } from "@/components/settings/front-desk-card";
import { MissedCallTextCard } from "@/components/settings/missed-call-text-card";
import { ReminderRulesCard } from "@/components/settings/reminder-rules-card";
import { SettingsPage } from "@/components/settings/section";
import {
  usSendApproved,
  usTextingOff,
} from "@/components/thread/composer-banner";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { useActiveCompany } from "@/lib/company/provider";

/** Every text the product sends by itself, on one page. */
export default function AutomaticTextsSettingsPage() {
  const t = useT();
  const company = useCompany();
  const { role } = useActiveCompany();
  const canEdit = role === "owner" || role === "admin";

  return (
    <SettingsPage title={t("settingsMore.autoTextsTitle")}>
      {company.isPending ? (
        <div
          className="space-y-6"
          aria-label={t("settingsMore.autoTextsLoading")}
        >
          <Skeleton className="h-36 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-80 w-full rounded-lg" />
          <Skeleton className="h-48 w-full rounded-lg" />
        </div>
      ) : (company.isError ? (
        <LoadError onRetry={() => void company.refetch()} />
      ) : (
        <div className="space-y-6">
          {/* A text to a US number is dropped without a trace until US texting
              is approved, so the page has to say so. */}
          {!usSendApproved(company.data) && (
            <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">
              {usTextingOff(company.data)
                ? t("settingsMore.autoTextsUsOff")
                : t("settingsMore.autoTextsUsPending")}
            </p>
          )}
          <MissedCallTextCard company={company.data} canEdit={canEdit} />
          <AwayReplyCard company={company.data} canEdit={canEdit} />
          {/* #460: under the away reply, whose words tell a customer what to text. */}
          <EmergencyCard company={company.data} canEdit={canEdit} />
          <FrontDeskCard company={company.data} canEdit={canEdit} />
          <ReminderRulesCard businessName={company.data.name} canEdit={canEdit} />
          <AutomaticTextsGroups company={company.data} canEdit={canEdit} />
          {!canEdit && (
            <p className="text-xs text-muted-foreground">
              {t("settingsMore.autoTextsOwnersOnly")}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t("settingsMore.autoTextsFixedRules")}
          </p>
        </div>
      ))}
    </SettingsPage>
  );
}
