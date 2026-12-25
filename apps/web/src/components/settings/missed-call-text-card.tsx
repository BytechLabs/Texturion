"use client";

import { copyForContact } from "@loonext/shared";

import { AutoMessageForm } from "@/components/settings/auto-message-form";
import { CompanySwitchRow } from "@/components/settings/company-switch-row";
import { SettingsCard } from "@/components/settings/section";
import { onlyHostedNumbers } from "@/components/settings/text-enable-state";
import { useT } from "@/i18n/provider";
import type { CompanyView } from "@/lib/api/types";
import { previewMissedCallText } from "@/lib/settings/away-preview";

/** Whether a caller nobody answered is texted, and with what (#192). */
export function MissedCallTextCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();

  return (
    <SettingsCard id="missed-call-text-back" title={t("appShell.mctbTitle")}>
      <CompanySwitchRow
        settingKey="mctb_enabled"
        saved={company.mctb_enabled}
        onByDefault={false}
        canEdit={canEdit}
        label={t("appShell.mctbEnabledLabel")}
        hint={t("appShell.mctbEnabledBody")}
      >
        {(on) => (
          <>
            {onlyHostedNumbers(company.numbers) && (
              <p className="text-sm text-muted-foreground">{t("appShell.callingHostedOnly")}</p>
            )}
            {on && (
              <AutoMessageForm
                settingKey="mctb_message"
                label={t("appShell.mctbMessageLabel")}
                hint={t("appShell.mctbHint")}
                saved={company.mctb_message}
                defaultText={copyForContact(null, company.locale).missedCallTextBack}
                canEdit={canEdit}
                sent={(message) => ({
                  label: t("appShell.mctbPreviewLabel"),
                  text: previewMissedCallText(message, company.name),
                })}
              />
            )}
          </>
        )}
      </CompanySwitchRow>
    </SettingsCard>
  );
}
