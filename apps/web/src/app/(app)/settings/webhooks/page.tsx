"use client";

import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { registeredAppsOffered } from "@loonext/shared";

import { addable, AddConnectionDialog } from "@/components/settings/add-connection";
import { ConnectedAppRow } from "@/components/settings/connected-app-row";
import { DeveloperGuideLink } from "@/components/settings/developer-guide-link";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { useCanOpenSettings } from "@/components/settings/settings-link-guard";
import { ShownOnceCard } from "@/components/settings/shown-once-card";
import { WebhookFormDialog } from "@/components/settings/webhook-form";
import { needingSomebodyFirst, WebhookRow } from "@/components/settings/webhook-row";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { SectionLabel } from "@/components/ui/section-label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { connectionRefusalOf, nextChangesHour, useAppConnections, useSetCrewApps } from "@/lib/api/app-connections";
import type { AppConnection } from "@/lib/api/app-connections";
import { ApiError } from "@/lib/api/error";
import { useWebhookEndpoints } from "@/lib/api/webhooks";
import { timeInWords } from "@/lib/format/time";

/**
 * One list of connections with whose they are over it. Without a label it is the plain card the page had before apps.
 * A list whose first row names it is only called by its label, which is not written over it a second time.
 */
function Group({
  label,
  isNamedByItsFirstRow = false,
  children,
}: {
  label?: string;
  isNamedByItsFirstRow?: boolean;
  children: React.ReactNode;
}) {
  const list = (
    <SettingsCard>
      <div className="divide-y divide-border-subtle">{children}</div>
    </SettingsCard>
  );
  if (label === undefined) return list;
  return (
    <section className="space-y-2" aria-label={label}>
      {!isNamedByItsFirstRow && <SectionLabel className="px-1">{label}</SectionLabel>}
      {list}
    </section>
  );
}

/** As many of the crew's apps as are listed before a row offers the rest. */
const CREW_APPS_SHOWN = 5;

/**
 * Whether crew members connect apps of their own, and the ones they connected
 * (D364). The switch is a row of its own, over the apps it is about: off, it
 * stops every one of them at once, and on gives them back, which the server
 * asks proof for. Off, the switch says so for all of them, so a row under it
 * says it with its grey and not with a sign of its own.
 */
function CrewApps({ connections, isOn }: { connections: AppConnection[]; isOn: boolean }) {
  const t = useT();
  const set = useSetCrewApps();
  const [showsAll, setShowsAll] = useState(false);
  const shown = showsAll ? connections : connections.slice(0, CREW_APPS_SHOWN);
  return (
    <Group label={t("connect.crewAppsSwitch")} isNamedByItsFirstRow>
      <SettingRow
        htmlFor="crew-apps"
        label={t("connect.crewAppsSwitch")}
        control={
          <Switch
            id="crew-apps"
            className="tap-target"
            // Off is shown as it is pressed. On is shown once it is: it can be refused, or ask for proof first.
            checked={set.isPending && !set.variables ? false : isOn}
            disabled={set.isPending}
            onCheckedChange={(next) =>
              set.mutate(next, {
                onError: (error) => {
                  if (connectionRefusalOf(error) === "too_many_changes") {
                    toast.error(t("connect.appTooManyChanges", { time: timeInWords(nextChangesHour(), t, "timeOnly") }));
                    return;
                  }
                  // The server's own sentence: changes are stopped, or the proof was not given.
                  const isTheServers = connectionRefusalOf(error) === null && error instanceof ApiError;
                  toast.error(isTheServers ? error.message : t("connect.failed"));
                },
              })
            }
          />
        }
      />
      {shown.map((connection) => (
        <ConnectedAppRow key={connection.id} connection={connection} areCrewAppsOn={isOn} isUnderTheSwitch />
      ))}
      {connections.length > shown.length && (
        <ItemRow
          title={t("connect.crewAppsShowAll", { count: connections.length })}
          isExpanded={false}
          onOpen={() => setShowsAll(true)}
        />
      )}
    </Group>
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
 *
 * D364: anybody is shown the apps that work for them, whatever their role.
 * Somebody who does not run the workspace is shown those and nothing else: no
 * addresses, which the server keeps from them, and nothing to add.
 */
export default function WebhooksPage() {
  const t = useT();
  const runsIt = useCanOpenSettings()("webhooks");
  const addresses = useWebhookEndpoints({ isEnabled: runsIt });
  const { data, refetch } = addresses;
  // The addresses are not asked for somebody who is not shown them, so they neither fail nor wait.
  const isError = runsIt && addresses.isError;
  const isPending = runsIt && addresses.isPending;
  const apps = useAppConnections();
  // The list we ship does not change while the page is open, and reading it checks all of it.
  const offered = useMemo(() => addable(registeredAppsOffered()), []);
  const [adding, setAdding] = useState<"list" | "address" | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const endpoints = data?.endpoints ?? [];
  const cap = data?.cap ?? 0;

  const connected = apps.data?.connections ?? [];
  const crewApps = apps.data?.crewApps ?? null;
  const areCrewAppsOn = crewApps?.on ?? false;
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
  // The switch is for whoever may change it, once there are apps for it to be about.
  const hasCrewCard = crewApps?.can_change === true && (hasApps || areCrewAppsOn);
  // With one thing to add, the button adds it.
  const opensTheForm = offered.length === 0;
  // Once that one thing can't be added either, the button waits and the page says why.
  const nothingToAdd = opensTheForm ? addressLimit : null;

  return (
    <SettingsPage
      id="webhook-add"
      title={t("webhooks.title")}
      // True of an address, and not of an app.
      description={runsIt ? (nothingToAdd ?? (hasApps ? undefined : t("webhooks.intro"))) : undefined}
      actions={
        runsIt && !isError && !isWaiting && (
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
                {/* What can be added is said to whoever can add it. */}
                {runsIt && (
                  <p className="text-sm text-muted-foreground">
                    {t(offered.length > 0 ? "connect.emptyBody" : "webhooks.emptyBody")}
                  </p>
                )}
              </div>
            </SettingsCard>
          )}

          {yours.length > 0 && (
            // With nothing else on the page, whose they are needs no saying.
            <Group label={runsIt ? t("connect.appsYours") : undefined}>
              {yours.map((connection) => (
                <ConnectedAppRow key={connection.id} connection={connection} areCrewAppsOn={areCrewAppsOn} />
              ))}
            </Group>
          )}
          {hasCompanys && (
            // An address is the company's too: what happens here is sent to an app of its own.
            <Group label={hasApps ? t("connect.appsCompany") : undefined}>
              {companys.map((connection) => (
                <ConnectedAppRow key={connection.id} connection={connection} areCrewAppsOn={areCrewAppsOn} />
              ))}
              {needingSomebodyFirst(endpoints).map((endpoint) => (
                <WebhookRow key={endpoint.id} endpoint={endpoint} onRotated={setNewSecret} />
              ))}
            </Group>
          )}
          {hasCrewCard && <CrewApps connections={crews} isOn={areCrewAppsOn} />}

          {runsIt && (
            <>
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
            </>
          )}
        </div>
      ))}
    </SettingsPage>
  );
}
