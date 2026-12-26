"use client";

import { copyForContact } from "@loonext/shared";

import { useMessageWords } from "@/components/settings/auto-message-field";
import { AutoMessageForm } from "@/components/settings/auto-message-form";
import { CompanySwitchCard } from "@/components/settings/company-switch-row";
import { onlyHostedNumbers } from "@/components/settings/text-enable-state";
import { useT } from "@/i18n/provider";
import type { CompanyView } from "@/lib/api/types";

/** Whether a caller nobody answered is texted, and with what (#192). */
export function MissedCallTextCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  // Sent with no contact name, because most of these callers are new.
  const words = useMessageWords(["business_name"], company.name);
  const isLandlineOnly = onlyHostedNumbers(company.numbers);

  return (
    <CompanySwitchCard
      id="missed-call-text-back"
      settingKey="mctb_enabled"
      saved={company.mctb_enabled}
      onByDefault={false}
      canEdit={canEdit}
      label={t("appShell.mctbEnabledLabel")}
      hint={t("appShell.mctbEnabledBody")}
    >
      {(on) => (on || isLandlineOnly) && (
        <div className="space-y-5">
          {isLandlineOnly && (
            <p className="text-sm text-muted-foreground">{t("appShell.callingHostedOnly")}</p>
          )}
          {on && (
            <AutoMessageForm
              settingKey="mctb_message"
              label={t("appShell.mctbMessageLabel")}
              words={words}
              saved={company.mctb_message}
              defaultText={copyForContact(null, company.locale).missedCallTextBack}
              canEdit={canEdit}
            />
          )}
        </div>
      )}
    </CompanySwitchCard>
  );
}
