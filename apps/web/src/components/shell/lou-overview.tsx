"use client";

import Link from "next/link";

import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import type { MessageKey } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import type { AiFeatureUsage } from "@/lib/api/types";
import { useUsage } from "@/lib/api/usage";
import { useActiveCompany } from "@/lib/company/provider";

/** From here the count shows its limit, so nobody meets the limit by surprise. */
const NEAR_LIMIT_SHARE = 0.8;

interface Skill {
  name: MessageKey;
  how: MessageKey;
  /** The label of the button `how` names, read from the button itself. */
  button?: MessageKey;
  /** The settings card that turns it on. */
  anchor: string;
}

const SKILLS: Record<string, Skill> = {
  suggest_reply: {
    name: "shell.louReplyName",
    how: "shell.louReplyHow",
    button: "thread.draftWithLou",
    anchor: "ai-replies",
  },
  thread_summary: {
    name: "shell.louCatchUpName",
    how: "shell.louCatchUpHow",
    button: "thread.catchMeUp",
    anchor: "ai-catchup",
  },
  enrich: { name: "shell.louTaskName", how: "shell.louTaskHow", anchor: "ai-task" },
  voicemail_transcript: {
    name: "shell.louTranscriptName",
    how: "shell.louTranscriptHow",
    anchor: "ai-voicemail",
  },
  voicemail_intake: {
    name: "shell.louIntakeName",
    how: "shell.louIntakeHow",
    anchor: "ai-intake",
  },
  call_wrapup: { name: "shell.louWrapupName", how: "shell.louWrapupHow", anchor: "ai-wrapup" },
};

/** What Lou can do, where to press for it, and what it did this month. */
export function LouOverview() {
  const t = useT();
  const usage = useUsage();
  const features = usage.data?.ai ?? [];
  return (
    <section className="space-y-4">
      <p className="text-sm text-app-ink-soft">{t("shell.louOverviewDescription")}</p>
      {usage.isPending && <ListSkeleton rows={4} lines={2} label={t("shell.loading")} />}
      {usage.isLoadingError && <LoadError variant="inline" onRetry={() => void usage.refetch()} />}
      {features.length > 0 && (
        <ul className="grid gap-3 lg:grid-cols-2">
          {features
            .toSorted((a, b) => Number(b.enabled) - Number(a.enabled))
            .map((feature) => <SkillCard key={feature.key} feature={feature} />)}
        </ul>
      )}
    </section>
  );
}

function SkillCard({ feature }: { feature: AiFeatureUsage }) {
  const t = useT();
  const { role } = useActiveCompany();
  const canTurnOn = role === "owner" || role === "admin";
  const skill = SKILLS[feature.key];
  const name = skill ? t(skill.name) : feature.label;
  const nearLimit =
    feature.enabled && feature.cap > 0 && feature.used >= feature.cap * NEAR_LIMIT_SHARE;
  const used = feature.used.toLocaleString(t.locale);

  let status = t("shell.louOn");
  if (!feature.enabled) status = t("settings.aiUsageOff");
  else if (nearLimit) {
    status = t("settings.aiUsageUsedOfCap", { used, cap: feature.cap.toLocaleString(t.locale) });
  } else if (feature.used > 0) status = t("shell.louThisMonth", { count: used });

  return (
    <li className="space-y-1 rounded-xl border border-app-line bg-app-paper p-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-sm font-medium text-app-ink first-letter:uppercase">{name}</h2>
        <span className="shrink-0 text-[13px] tabular-nums text-app-muted">{status}</span>
      </div>
      {skill && (
        <p className="text-sm text-app-ink-soft">
          {t(skill.how, { button: skill.button ? t(skill.button) : "" })}
        </p>
      )}
      {feature.enabled && feature.outcomesRecorded > 0 && (
        <p className="text-[13px] tabular-nums text-app-muted">
          {feature.outcomes
            .map(({ count, label }) => `${count.toLocaleString(t.locale)} ${label}`)
            .join(" · ")}
        </p>
      )}
      {nearLimit && (
        <p className="text-[13px] text-app-amber-ink">
          {t(feature.used >= feature.cap ? "shell.louLimitReached" : "settings.aiUsageNearCap")}
        </p>
      )}
      {!feature.enabled && canTurnOn && skill && (
        <Link
          href={`/settings/ai#${skill.anchor}`}
          aria-label={t("shell.louTurnOnAria", { name })}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4 md:min-h-8"
        >
          {t("shell.louTurnOn")}
        </Link>
      )}
    </li>
  );
}
