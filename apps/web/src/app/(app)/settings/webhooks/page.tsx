"use client";

import { useState } from "react";

import { AddAnotherButton } from "@/components/settings/add-another-button";
import { DeveloperGuideLink } from "@/components/settings/developer-guide-link";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { ShownOnceCard } from "@/components/settings/shown-once-card";
import { WebhookFormDialog } from "@/components/settings/webhook-form";
import { needingSomebodyFirst, WebhookRow } from "@/components/settings/webhook-row";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useWebhookEndpoints } from "@/lib/api/webhooks";

/**
 * #243 — Connections, written for the owner who was told "connect it to the
 * scheduling app" rather than for the developer they hired.
 */
export default function WebhooksPage() {
  const t = useT();
  const { data, isError, isPending, refetch } = useWebhookEndpoints();
  const [isAdding, setIsAdding] = useState(false);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const endpoints = data?.endpoints ?? [];
  const cap = data?.cap ?? 0;
  const isAtCap = endpoints.length >= cap && cap > 0;

  return (
    <SettingsPage
      id="webhook-add"
      title={t("webhooks.title")}
      description={t("webhooks.intro")}
    >
      {isError ? (
        <LoadError message={t("webhooks.loadFailed")} onRetry={() => void refetch()} />
      ) : (isPending ? (
        <Skeleton className="h-40 w-full rounded-lg" />
      ) : (
        <div className="space-y-4">
          {newSecret && (
            <ShownOnceCard
              title={t("webhooks.secretTitle")}
              body={t("webhooks.secretBody")}
              secret={newSecret}
              copyLabel={t("webhooks.secretCopy")}
              copiedLabel={t("webhooks.secretCopied")}
              doneLabel={t("webhooks.secretDone")}
              onDone={() => setNewSecret(null)}
            />
          )}

          {endpoints.length === 0 ? (
            <SettingsCard>
              <div className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-medium">{t("webhooks.empty")}</h2>
                  <p className="text-sm text-muted-foreground">{t("webhooks.emptyBody")}</p>
                </div>
                <Button type="button" onClick={() => setIsAdding(true)}>
                  {t("webhooks.addAction")}
                </Button>
              </div>
            </SettingsCard>
          ) : (
            <>
              <SettingsCard>
                <div className="divide-y divide-border-subtle">
                  {needingSomebodyFirst(endpoints).map((endpoint) => (
                    <WebhookRow key={endpoint.id} endpoint={endpoint} onRotated={setNewSecret} />
                  ))}
                </div>
              </SettingsCard>
              <AddAnotherButton
                label={t("webhooks.addAction")}
                limitMessage={isAtCap ? t("webhooks.capReached", { count: cap }) : null}
                onClick={() => setIsAdding(true)}
              />
            </>
          )}

          <WebhookFormDialog open={isAdding} onOpenChange={setIsAdding} onCreated={setNewSecret} />

          <DeveloperGuideLink />
        </div>
      ))}
    </SettingsPage>
  );
}
