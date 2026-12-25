"use client";

import {
  awayEmergencyNotice,
  copyForContact,
  effectiveEmergencyKeywords,
  hasBusinessHours,
} from "@loonext/shared";
import Link from "next/link";

import { AutoMessageForm } from "@/components/settings/auto-message-form";
import { CompanySwitchRow } from "@/components/settings/company-switch-row";
import { EmergencyNotice } from "@/components/settings/emergency-notice";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { CompanyView } from "@/lib/api/types";
import { previewAwayMessage } from "@/lib/settings/away-preview";

/** Whether customers are texted back while the business is closed, and with what. */
export function AwayReplyCard({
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
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-warning/10 px-3 py-2">
                  <p className="min-w-0 flex-1 basis-60 text-sm">{t("appShell.awayNoHours")}</p>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/settings/business-hours">{t("settings.afterHoursSetHours")}</Link>
                  </Button>
                </div>
              )}
              <AutoMessageForm
                settingKey="away_message"
                label={t("appShell.awayMessageLabel")}
                hint={t("appShell.awayMergeHint")}
                saved={company.away_message}
                defaultText={copyForContact(null, company.locale).awayReply}
                canEdit={canEdit}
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
    </SettingsCard>
  );
}
