"use client";

import {
  awayEmergencyNotice,
  copyForContact,
  effectiveEmergencyKeywords,
  hasBusinessHours,
  messageInBox,
} from "@loonext/shared";
import Link from "next/link";

import { useMessageWords } from "@/components/settings/auto-message-field";
import { AutoMessageForm } from "@/components/settings/auto-message-form";
import { CompanySwitchCard } from "@/components/settings/company-switch-row";
import { EmergencyNotice } from "@/components/settings/emergency-notice";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { CompanyView } from "@/lib/api/types";

/** Whether customers are texted back while the business is closed, and with what. */
export function AwayReplyCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const words = useMessageWords(["first_name", "business_name"], company.name);
  const defaultText = copyForContact(null, company.locale).awayReply;
  const sent = company.away_message ?? defaultText;
  const needsHours = !hasBusinessHours(company.business_hours);

  /** With the emergency alert off, the Emergency card says so. */
  function adviceOn(message: string) {
    return company.emergency_keyword_enabled
      ? awayEmergencyNotice({
          say: t,
          emergencyEnabled: true,
          awayMessage: message,
          keywords: effectiveEmergencyKeywords(company.emergency_effective_keywords),
        })
      : null;
  }
  const savedAdvice = adviceOn(sent);

  return (
    <CompanySwitchCard
      id="away-reply"
      settingKey="away_enabled"
      saved={company.away_enabled}
      onByDefault={false}
      canEdit={canEdit}
      label={t("appShell.awayEnabledLabel")}
      renderNotice={(on) => on && (needsHours || savedAdvice?.tone === "warn") && (
        <div className="space-y-2">
          {/* #721: with no hours set, only a closed date sends the reply. */}
          {needsHours && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-warning/10 px-3 py-2">
              <p className="min-w-0 flex-1 basis-60 text-sm">{t("appShell.awayNoHours")}</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/settings/business-hours">{t("settings.afterHoursSetHours")}</Link>
              </Button>
            </div>
          )}
          {savedAdvice?.tone === "warn" && <EmergencyNotice notice={savedAdvice} />}
        </div>
      )}
      summary={messageInBox(sent, words)}
    >
      {(on) =>
        on && (
          <AutoMessageForm
            settingKey="away_message"
            label={t("appShell.awayMessageLabel")}
            words={words}
            saved={company.away_message}
            defaultText={defaultText}
            canEdit={canEdit}
          >
            {/* What needs changing stands above, whether the card is open or not. */}
            {(message) => {
              const advice = adviceOn(message);
              return advice?.tone === "hint" && <EmergencyNotice notice={advice} />;
            }}
          </AutoMessageForm>
        )
      }
    </CompanySwitchCard>
  );
}
