"use client";

import { CompanySwitchRow } from "@/components/settings/company-switch-row";
import { SettingsCard } from "@/components/settings/section";
import { useT } from "@/i18n/provider";
import type { CompanyView } from "@/lib/api/types";

/**
 * The two things that happen only on a first text: signing it (#393) and
 * asking before it goes out at night (#225).
 *
 * The night switch turns off a question, never quiet hours. Automatic texts
 * wait for the customer's morning whatever it says, so its words say so.
 */
export function NewCustomerCard({ company }: { company: CompanyView }) {
  const t = useT();
  // The server's wording, so what is shown here is what goes out.
  const suffix = company.first_message_identification_suffix?.trim();

  return (
    <SettingsCard id="signature" title={t("appShell.workspaceNewCustomerTitle")}>
      <CompanySwitchRow
        settingKey="first_message_identification"
        saved={company.first_message_identification}
        onByDefault={false}
        canEdit
        label={t("appShell.workspaceSignLabel")}
        hint={t("appShell.workspaceSignBody")}
      >
        {(on) =>
          on &&
          suffix && (
            <p className="text-sm text-muted-foreground">
              {t("appShell.workspaceSignPreview", { suffix })}
            </p>
          )
        }
      </CompanySwitchRow>
      <div id="night-texting" className="mt-5 border-t border-border-subtle pt-5">
        <CompanySwitchRow
          settingKey="quiet_hours_confirm_enabled"
          saved={company.quiet_hours_confirm_enabled}
          onByDefault
          canEdit
          label={t("appShell.workspaceNightLabel")}
          hint={t("appShell.workspaceNightBody")}
        >
          {(on) =>
            !on && (
              <p className="text-sm text-muted-foreground">
                {t("appShell.workspaceNightOff")}
              </p>
            )
          }
        </CompanySwitchRow>
      </div>
    </SettingsCard>
  );
}
