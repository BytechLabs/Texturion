"use client";

import { Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { registeredAppsOffered } from "@loonext/shared";

import { addable, AddConnectionDialog } from "@/components/settings/add-connection";
import { ConnectedAppRow } from "@/components/settings/connected-app-row";
import { DeveloperGuideLink } from "@/components/settings/developer-guide-link";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { ShownOnceCard } from "@/components/settings/shown-once-card";
import { WebhookFormDialog } from "@/components/settings/webhook-form";
import { needingSomebodyFirst, WebhookRow } from "@/components/settings/webhook-row";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { SectionLabel } from "@/components/ui/section-label";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useAppConnections } from "@/lib/api/app-connections";
import type { AppConnection } from "@/lib/api/app-connections";
import { useWebhookEndpoints } from "@/lib/api/webhooks";
import { reducedMotionScrollBehavior } from "@/lib/motion";

/** One list of connections with whose they are over it. Without a label it is the plain card the page had before apps. */
function Group({ label, children }: { label?: string; children: React.ReactNode }) {
  const list = (
    <SettingsCard>
      <div className="divide-y divide-border-subtle">{children}</div>
    </SettingsCard>
  );
  if (label === undefined) return list;
  return (
    <section className="space-y-2" aria-label={label}>
      <SectionLabel className="px-1">{label}</SectionLabel>
      {list}
    </section>
  );
}

/** Other people's apps, shut until somebody who runs the workspace wants them. */
function CrewApps({ connections }: { connections: AppConnection[] }) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // The row is the last thing on the page, so what it opens would be under the edge of a phone.
  useEffect(() => {
    if (isOpen) list.current?.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "nearest" });
  }, [isOpen]);
  return (
    <SettingsCard>
      <div ref={list} className="scroll-mb-24 divide-y divide-border-subtle">
        <ItemRow
          title={t("connect.appsCrew")}
          value={connections.length}
          isExpanded={isOpen}
          onOpen={() => setIsOpen(!isOpen)}
        />
        {isOpen && connections.map((connection) => <ConnectedAppRow key={connection.id} connection={connection} />)}
      </div>
    </SettingsCard>
  );
}

/**
 * #243 — Connections, written for the owner who was told "connect it to the
 * scheduling app" rather than for the developer they hired.
 *
 * D353: an app that was let in is listed here too, under whose it is, and
 * "Add a connection" in the header is the one way to add anything. While we
 * list no app and none is connected, that is the address form and the page is
 * the list of addresses it always was.
 */
export default function WebhooksPage() {
  const t = useT();
  const { data, isError, isPending, refetch } = useWebhookEndpoints();
  const apps = useAppConnections();
  // The list we ship does not change while the page is open, and reading it checks all of it.
  const offered = useMemo(() => addable(registeredAppsOffered()), []);
  const [adding, setAdding] = useState<"list" | "address" | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const endpoints = data?.endpoints ?? [];
  const cap = data?.cap ?? 0;

  const connected = apps.data ?? [];
  const yours = connected.filter(({ whose }) => whose === "yours");
  const companys = connected.filter(({ whose }) => whose === "company");
  const crews = connected.filter(({ whose }) => whose === "crew");
  // A first try that failed is said at once. The tries after it go on behind the page.
  const appsFailed = apps.isError || (apps.isPending && apps.failureCount > 0);
  const isWaiting = isPending || (apps.isPending && !appsFailed);
  // Apps are part of the page once one can be added, one is connected, or nobody can tell.
  const hasApps = offered.length > 0 || connected.length > 0 || appsFailed;
  // Once apps are on the page a connection is more than an address, and only the addresses have a limit.
  const addressLimit =
    endpoints.length >= cap && cap > 0
      ? t(hasApps ? "connect.addressesFull" : "webhooks.capReached", { count: cap })
      : null;
  // "Nothing is connected yet" is only said when that is known.
  const isEmpty = endpoints.length === 0 && connected.length === 0 && !appsFailed;
  const hasCompanys = companys.length > 0 || endpoints.length > 0;
  // With one thing to add, the button adds it.
  const opensTheForm = offered.length === 0;
  // Once that one thing can't be added either, the button waits and the page says why.
  const nothingToAdd = opensTheForm ? addressLimit : null;

  return (
    <SettingsPage
      id="webhook-add"
      title={t("webhooks.title")}
      // True of an address, and not of an app.
      description={nothingToAdd ?? (hasApps ? undefined : t("webhooks.intro"))}
      actions={
        !isError && !isWaiting && (
          <Button
            type="button"
            disabled={nothingToAdd !== null}
            onClick={() => setAdding(opensTheForm ? "address" : "list")}
          >
            <Plus strokeWidth={1.75} aria-hidden />
            {t("webhooks.addAction")}
          </Button>
        )
      }
    >
      {isError ? (
        <LoadError message={t("webhooks.loadFailed")} onRetry={() => void refetch()} />
      ) : (isWaiting ? (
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

          {appsFailed && (
            <LoadError variant="inline" message={t("connect.appsLoadFailed")} onRetry={() => void apps.refetch()} />
          )}

          {isEmpty && (
            <SettingsCard>
              <div className="space-y-1">
                <h2 className="text-sm font-medium">{t("webhooks.empty")}</h2>
                <p className="text-sm text-muted-foreground">
                  {t(offered.length > 0 ? "connect.emptyBody" : "webhooks.emptyBody")}
                </p>
              </div>
            </SettingsCard>
          )}

          {yours.length > 0 && (
            <Group label={t("connect.appsYours")}>
              {yours.map((connection) => <ConnectedAppRow key={connection.id} connection={connection} />)}
            </Group>
          )}
          {hasCompanys && (
            // An address is the company's too: what happens here is sent to an app of its own.
            <Group label={hasApps ? t("connect.appsCompany") : undefined}>
              {companys.map((connection) => <ConnectedAppRow key={connection.id} connection={connection} />)}
              {needingSomebodyFirst(endpoints).map((endpoint) => (
                <WebhookRow key={endpoint.id} endpoint={endpoint} onRotated={setNewSecret} />
              ))}
            </Group>
          )}
          {crews.length > 0 && <CrewApps connections={crews} />}

          <AddConnectionDialog
            open={adding === "list"}
            onOpenChange={(open) => setAdding(open ? "list" : null)}
            offered={offered}
            addressLimit={addressLimit}
            onAddress={() => setAdding("address")}
          />
          <WebhookFormDialog
            open={adding === "address"}
            onOpenChange={(open) => setAdding(open ? "address" : null)}
            onCreated={setNewSecret}
          />

          <DeveloperGuideLink />
        </div>
      ))}
    </SettingsPage>
  );
}
