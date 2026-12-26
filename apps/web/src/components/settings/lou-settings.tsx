"use client";

import { toast } from "sonner";

import { LOU_SKILLS } from "@/components/settings/lou-skills";
import type { LouSkill } from "@/components/settings/lou-skills";
import { SettingRow } from "@/components/settings/setting-row";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { useAiSettings, useUpdateAiSettings } from "@/lib/api/ai-settings";
import { ApiError } from "@/lib/api/error";
import type { AiFeatureUsage, CompanyAiSettings } from "@/lib/api/types";
import { useUsage } from "@/lib/api/usage";
import { useActiveCompany } from "@/lib/company/provider";
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";
import { cn } from "@/lib/utils";

/** Matches the column's CHECK constraint (migration 20260724120000). */
const BUSINESS_DESCRIPTION_MAX = 280;
/** From here the count shows, so nobody meets the end of the field by surprise. */
const BUSINESS_DESCRIPTION_NEAR_MAX = 240;
/** From here a skill shows its monthly limit. */
const NEAR_LIMIT_SHARE = 0.8;

/**
 * What Lou does, each with its switch.
 * A phone has no card around the rows, so each hint has room for its one line.
 */
export function LouSettings() {
  const t = useT();
  const settings = useAiSettings();
  const usage = useUsage();
  const { role } = useActiveCompany();
  const canEdit = role === "owner" || role === "admin";

  if (settings.isPending) {
    return (
      <div className="space-y-6" role="status" aria-label={t("shell.loading")}>
        <Skeleton className="h-44 w-full rounded-lg" />
        <Skeleton className="h-96 w-full rounded-lg" />
      </div>
    );
  }
  if (settings.isError) return <LoadError onRetry={() => void settings.refetch()} />;

  const { business_description: description } = settings.data;
  const isOn = (skill: LouSkill) => skill.isOn(settings.data);
  const shared = { settings: settings.data, usage: usage.data?.ai, canEdit };

  return (
    <div className="space-y-6">
      {canEdit && <BusinessDescription saved={description ?? ""} />}
      {!canEdit && description && (
        <div className="space-y-1 text-sm">
          <h2 className="font-medium">{t("shell.louBusinessLabel")}</h2>
          <p>{description}</p>
        </div>
      )}
      {(canEdit || Object.values(LOU_SKILLS).some(isOn)) && (
        <div className="divide-y divide-border sm:divide-border-subtle sm:rounded-lg sm:border sm:bg-card sm:px-6 sm:py-5">
          {/* The settings search scrolls to these ids. */}
          <SkillRow id="ai-ask" name="ask" {...shared} />
          <SkillRow id="ai-replies" name="suggest_reply" {...shared} />
          <SkillRow id="ai-catchup" name="thread_summary" {...shared} />
          <SkillRow id="ai-task" name="enrich" {...shared} />
          <SkillRow id="ai-voicemail" name="voicemail_transcript" {...shared} />
          <SkillRow id="ai-intake" name="voicemail_intake" {...shared} />
          <SkillRow id="ai-wrapup" name="call_wrapup" {...shared} />
        </div>
      )}
      {!canEdit && (
        <p className="text-sm text-muted-foreground">{t("shell.louOwnersOnly")}</p>
      )}
    </div>
  );
}

/** One skill. Somebody who can't change it sees it only while it is on, without a switch. */
function SkillRow({
  id,
  name,
  settings,
  usage: usages,
  canEdit,
}: {
  id: string;
  name: string;
  settings: CompanyAiSettings;
  usage: AiFeatureUsage[] | undefined;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateAiSettings();
  const skill = LOU_SKILLS[name];
  const on = skill.isOn(settings);
  const usage = usages?.find((feature) => feature.key === name);
  const switchId = `${id}-switch`;
  const isNearLimit =
    on && usage !== undefined && usage.cap > 0 && usage.used >= usage.cap * NEAR_LIMIT_SHARE;

  if (!canEdit && !on) return null;
  return (
    <SettingRow
      id={id}
      htmlFor={canEdit ? switchId : undefined}
      label={t(skill.name)}
      hint={t(skill.how, { button: skill.button ? t(skill.button) : "" })}
      control={
        canEdit && <Switch
          id={switchId}
          checked={on}
          disabled={update.isPending}
          onCheckedChange={(next) =>
            update.mutate(skill.turn(next), {
              onError: (cause) =>
                toast.error(
                  cause instanceof ApiError ? cause.message : t("appShell.saveThatFailed"),
                ),
            })
          }
        />
      }
    >
      {isNearLimit && (
        <p className="text-sm text-app-amber-ink">
          {usage.used >= usage.cap
            ? t("shell.louLimitReached")
            : t("shell.louNearLimit", {
                used: usage.used.toLocaleString(t.locale),
                cap: usage.cap.toLocaleString(t.locale),
              })}
        </p>
      )}
    </SettingRow>
  );
}

/** The one sentence Lou may repeat about the business, saved as it is typed. */
function BusinessDescription({ saved }: { saved: string }) {
  const t = useT();
  const update = useUpdateAiSettings();
  const { draft, setDraft, onBlur, state, error } = useDebouncedAutosave({
    value: saved,
    normalize: (text) => text.trim(),
    save: (text) => update.mutateAsync({ business_description: text }),
  });

  return (
    <div id="ai-business" className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor="ai-description" className="text-sm font-medium">
          {t("shell.louBusinessLabel")}
        </Label>
        <p
          aria-live="polite"
          className={cn(
            "text-xs text-muted-foreground transition-opacity duration-150",
            state === "saving" || state === "saved" ? "opacity-100" : "opacity-0",
          )}
        >
          {state === "saving" && t("common.saving")}
          {state === "saved" && t("common.saved")}
        </p>
      </div>
      <Textarea
        id="ai-description"
        aria-describedby="ai-description-hint"
        value={draft}
        maxLength={BUSINESS_DESCRIPTION_MAX}
        rows={2}
        placeholder={t("shell.louBusinessPlaceholder")}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={onBlur}
      />
      <div className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
        <p id="ai-description-hint">{t("shell.louBusinessHow")}</p>
        {draft.length >= BUSINESS_DESCRIPTION_NEAR_MAX && (
          <span className="shrink-0 text-xs tabular-nums">
            {draft.length} / {BUSINESS_DESCRIPTION_MAX}
          </span>
        )}
      </div>
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {error instanceof ApiError ? error.message : t("appShell.saveThatFailed")}
        </p>
      )}
    </div>
  );
}
