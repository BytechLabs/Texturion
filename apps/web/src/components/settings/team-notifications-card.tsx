"use client";

import { LEAD_CHASE_WIDEN_MINUTES } from "@loonext/shared";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";

/**
 * The two notification settings that apply to the whole crew. They sit in a
 * card of their own, away from the personal ones, and only owners and admins
 * see it.
 */
export function TeamNotificationsCard() {
  const t = useT();
  const company = useCompany();
  const update = useUpdateCompany();

  if (!company.data) return null;

  function save(patch: Parameters<typeof update.mutate>[0]) {
    update.mutate(patch, {
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError
            ? cause.message
            : t("settingsMore.saveThatFailedRetry"),
        ),
    });
  }

  return (
    <SettingsCard id="team-notifications" title={t("appShell.notifTeamTitle")}>
      <div className="divide-y divide-border-subtle">
        <SettingRow
          htmlFor="lead-chase-crew"
          label={t("settings.leadChaseLabel", {
            minutes: LEAD_CHASE_WIDEN_MINUTES,
          })}
          hint={t("settings.leadChaseHelp")}
          control={
            <Switch
              id="lead-chase-crew"
              checked={company.data.lead_chase_crew_enabled}
              disabled={update.isPending}
              onCheckedChange={(on) => save({ lead_chase_crew_enabled: on })}
            />
          }
        />
        <SettingRow
          htmlFor="push-content"
          label={t("settingsMore.pushContentLabel")}
          hint={t("settingsMore.pushContentBody")}
          control={
            <Switch
              id="push-content"
              checked={company.data.push_include_content}
              disabled={update.isPending}
              onCheckedChange={(on) => save({ push_include_content: on })}
            />
          }
        />
      </div>
    </SettingsCard>
  );
}
