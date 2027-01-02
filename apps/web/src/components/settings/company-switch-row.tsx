"use client";

import type { ReactNode } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import type { CardSwitch } from "@/components/settings/section";
import { SettingChoiceNote } from "@/components/settings/setting-choice-note";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import type { CompanyPatch } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";

type SwitchKey =
  | "away_enabled"
  | "emergency_keyword_enabled"
  | "emergency_reply_enabled"
  | "first_message_identification"
  | "front_desk_enabled"
  | "mctb_enabled"
  | "quiet_hours_confirm_enabled"
  | "response_stats_per_member";

interface CompanySwitchProps {
  settingKey: SwitchKey;
  saved: boolean;
  onByDefault: boolean;
  canEdit: boolean;
  label: string;
  hint?: string;
  /** What the switch opens, given where it stands now. */
  children?: (on: boolean) => ReactNode;
}

/** Saves the moment it is switched, and goes back when the server refuses. */
function useCompanySwitch({ settingKey, saved, canEdit }: CompanySwitchProps): CardSwitch {
  const t = useT();
  const update = useUpdateCompany();
  return {
    checked: (update.isPending ? update.variables[settingKey] : undefined) ?? saved,
    disabled: !canEdit || update.isPending,
    onCheckedChange: (next) => {
      const patch: CompanyPatch = { [settingKey]: next };
      update.mutate(patch, {
        onError: (cause) =>
          toast.error(cause instanceof ApiError ? cause.message : t("settings.saveFailed")),
      });
    },
  };
}

function ChosenBy({ settingKey, onByDefault }: CompanySwitchProps) {
  const t = useT();
  return (
    <SettingChoiceNote
      settingKey={settingKey}
      defaultLabel={t(onByDefault ? "settings.choiceDefaultOn" : "settings.choiceDefaultOff")}
    />
  );
}

/** A card about one workspace setting that is on or off. */
export function CompanySwitchCard({
  id,
  renderNotice,
  summary,
  ...props
}: CompanySwitchProps & {
  id: string;
  /** What needs somebody, given where the switch stands now. */
  renderNotice?: (on: boolean) => ReactNode;
  /** What goes out while it is on, on the card's one line until it is opened. */
  summary?: string;
}) {
  const toggle = useCompanySwitch(props);
  return (
    <SettingsCard
      id={id}
      title={props.label}
      description={props.hint}
      toggle={toggle}
      note={<ChosenBy {...props} />}
      notice={renderNotice?.(toggle.checked)}
      summary={toggle.checked ? summary : undefined}
    >
      {props.children?.(toggle.checked)}
    </SettingsCard>
  );
}

/** One such setting in a card that holds several. */
export function CompanySwitchRow(props: CompanySwitchProps) {
  const { settingKey, label, hint, children } = props;
  const toggle = useCompanySwitch(props);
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
          <Switch id={settingKey} {...toggle} />
        </div>
        <ChosenBy {...props} />
      </div>
      {children?.(toggle.checked)}
    </div>
  );
}
