"use client";

import type { ReactNode } from "react";
import { toast } from "sonner";

import { SettingChoiceNote } from "@/components/settings/setting-choice-note";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import type { CompanyPatch } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";

/** A workspace setting that is on or off, saved the moment it is switched. */
export function CompanySwitchRow({
  settingKey,
  saved,
  onByDefault,
  canEdit,
  label,
  hint,
  children,
}: {
  settingKey:
    | "away_enabled"
    | "emergency_keyword_enabled"
    | "emergency_reply_enabled"
    | "first_message_identification"
    | "mctb_enabled"
    | "quiet_hours_confirm_enabled";
  saved: boolean;
  onByDefault: boolean;
  canEdit: boolean;
  label: string;
  hint?: string;
  /** What the switch opens, given where it stands now. */
  children: (on: boolean) => ReactNode;
}) {
  const t = useT();
  const update = useUpdateCompany();
  const on = (update.isPending ? update.variables[settingKey] : undefined) ?? saved;

  function change(next: boolean) {
    const patch: CompanyPatch = { [settingKey]: next };
    update.mutate(patch, {
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("settings.saveFailed")),
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5">
            <Label htmlFor={settingKey} className="text-sm font-medium">
              {label}
            </Label>
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
          <Switch
            id={settingKey}
            checked={on}
            disabled={!canEdit || update.isPending}
            onCheckedChange={change}
          />
        </div>
        <SettingChoiceNote
          settingKey={settingKey}
          defaultLabel={t(onByDefault ? "settings.choiceDefaultOn" : "settings.choiceDefaultOff")}
        />
      </div>
      {children(on)}
    </div>
  );
}
