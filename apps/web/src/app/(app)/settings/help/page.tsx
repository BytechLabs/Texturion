"use client";

import { SUPPORT_TOPICS } from "@loonext/shared";
import { ChevronDown } from "lucide-react";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { SupportMessageForm } from "@/components/support/support-message-form";
import { sayWith, useT } from "@/i18n/provider";

/** /settings/help: write to us, and the questions people write in with most (D215). */
export default function HelpPage() {
  const t = useT();
  const say = sayWith(t);

  return (
    <SettingsPage title={t("appShell.helpTitle")}>
      <div className="space-y-6">
        <SettingsCard id="help-message" title={t("settings.helpMessageTitle")}>
          <SupportMessageForm />
        </SettingsCard>

        <SettingsCard id="help-faq" title={t("appShell.helpCommonQuestions")}>
          <div className="divide-y divide-border-subtle">
            {SUPPORT_TOPICS.map((topic) => (
              <details key={topic.questionKey} className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  {say(topic.questionKey)}
                  <ChevronDown
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className="pb-3 text-sm text-muted-foreground">{say(topic.answerKey)}</p>
              </details>
            ))}
          </div>
        </SettingsCard>
      </div>
    </SettingsPage>
  );
}
