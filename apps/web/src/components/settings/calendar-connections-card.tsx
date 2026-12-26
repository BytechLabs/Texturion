"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarSync,
  CloudOff,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { CalendarAttentionPanel, calendarProviderName, offersCalendarAction } from "@/components/for-you/calendar-attention-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useAuthorizeCalendarConnection, useCalendarConnections, useDisconnectCalendarConnection, useFinishCalendarConnection } from '@/lib/api/calendar';
import type { CalendarConnection, CalendarConnectionOutcome, CalendarConnectionsView, CalendarHandover, CalendarProvider } from '@/lib/api/calendar';
import { formatTimestamp } from "@/lib/format/time";

const PROVIDERS = ["google", "microsoft"] as const;

/** Whether there is a Google or Microsoft calendar to connect, or one already connected. */
export function hasCalendarConnections({ data }: { data?: CalendarConnectionsView }): boolean {
  if (!data) return false;
  return (
    data.connections.length > 0 ||
    data.disclosures.length > 0 ||
    PROVIDERS.some((provider) => data.configured[provider])
  );
}

function connectLabel(t: Translate, provider: CalendarProvider): string {
  return provider === "google"
    ? t("calendarFeed.connectGoogle")
    : t("calendarFeed.connectMicrosoft");
}

function relative(iso: string, t: Translate): string {
  return formatTimestamp(iso, { style: "long", t });
}

/** What the provider sent back, which the API left after the "#". */
function handoverFrom(hash: string): CalendarHandover | null {
  const sent = new URLSearchParams(hash.replace(/^#/, ""));
  const provider = PROVIDERS.find((known) => known === sent.get("calendar_provider"));
  const state = sent.get("calendar_state");
  const code = sent.get("calendar_code");
  return provider && state && code ? { provider, state, code } : null;
}

function announceOutcome(t: Translate, outcome: CalendarConnectionOutcome | "failed") {
  if (outcome === "connected") {
    toast.success(t("calendarFeed.connectedToast"));
  } else if (outcome === "replacement_requires_disconnect") {
    toast.error(t("calendarFeed.replacementRequiresDisconnect"));
  } else if (outcome === "disconnect_in_progress") {
    toast.error(t("calendarFeed.disconnectInProgress"));
  } else {
    toast.error(t("calendarFeed.authorizationFailed"));
  }
}

function ConnectionStatus({ connection }: { connection: CalendarConnection }) {
  const t = useT();

  if (connection.status === "active") return null;

  if (connection.status === "reauth_required") {
    return (
      <Badge className="border-transparent bg-warning/10 text-amber-800 dark:text-warning">
        <RefreshCw aria-hidden />
        {t("calendarFeed.reauthRequired")}
      </Badge>
    );
  }

  if (connection.status === "disconnected") {
    return (
      <Badge variant="secondary">
        <CloudOff aria-hidden />
        {t("calendarFeed.disconnected")}
      </Badge>
    );
  }

  // A new server state must not leak an enum into the interface. Until this
  // client learns the state, the only honest promise is that it needs review.
  return (
    <Badge variant="destructive">
      <AlertTriangle aria-hidden />
      {t("calendarFeed.needsAttention")}
    </Badge>
  );
}

/**
 * #245 — writable Google/Microsoft calendars. Shows nothing where neither can be
 * connected.
 *
 * The disclosure is intentionally visible at rest. Connecting revokes a live
 * credential and changes which copy can be dragged, so burying that fact in an
 * OAuth consent screen would tell somebody only after the consequential click.
 */
export function CalendarConnectionsCard() {
  const t = useT();
  const view = useCalendarConnections();
  const authorize = useAuthorizeCalendarConnection();
  const disconnect = useDisconnectCalendarConnection();
  const finish = useFinishCalendarConnection();
  const { mutate: finishConnection } = finish;
  const [disconnecting, setDisconnecting] = useState<CalendarConnection | null>(null);
  const handledOauthOutcome = useRef<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("calendar");
    if (
      outcome !== "finish" &&
      outcome !== "connected" &&
      outcome !== "failed" &&
      outcome !== "replacement_requires_disconnect" &&
      outcome !== "disconnect_in_progress"
    ) return;
    if (handledOauthOutcome.current === url.href) return;
    handledOauthOutcome.current = url.href;

    const handover = outcome === "finish" ? handoverFrom(url.hash) : null;
    // Out of the address first: it is for one use, and not for the history.
    url.searchParams.delete("calendar");
    const query = url.searchParams.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${query ? `?${query}` : ""}${outcome === "finish" ? "#calendar" : url.hash}`,
    );

    if (handover) {
      finishConnection(handover, {
        onSuccess: (result) => announceOutcome(t, result.outcome),
        onError: () => announceOutcome(t, "failed"),
      });
    } else {
      announceOutcome(t, outcome === "finish" ? "failed" : outcome);
    }
  }, [t, finishConnection]);

  const connections = view.data?.connections ?? [];
  const disclosures = view.data?.disclosures ?? [];
  const cleanupInProgress = connections.some(
    (connection) => connection.status === "disconnected",
  );
  const connectedProviders = new Set(
    connections.map((connection) => connection.provider),
  );

  function startAuthorization(provider: CalendarProvider) {
    authorize.mutate(
      { provider },
      {
        onSuccess: ({ url }) => window.location.assign(url),
        onError: () => toast.error(t("calendarFeed.authorizationFailed")),
      },
    );
  }

  function disconnectConnection(id: string) {
    disconnect.mutate(id, {
      onSuccess: () => {
        setDisconnecting(null);
        toast.success(t("calendarFeed.disconnectedToast"));
      },
      onError: () => toast.error(t("calendarFeed.disconnectFailed")),
    });
  }

  if (view.isLoading) {
    return (
      <div role="status">
        <span className="sr-only">{t("calendarFeed.connectionsLoading")}</span>
        <Skeleton className="h-9 w-48" aria-hidden />
      </div>
    );
  }
  if (view.isError) {
    return (
      <LoadError
        variant="inline"
        message={t("calendarFeed.connectionsLoadFailed")}
        onRetry={() => void view.refetch()}
      />
    );
  }
  if (!hasCalendarConnections(view)) return null;

  return (
    <div className="space-y-4">
      <p
        id="calendar-connection-disclosure"
        className="text-sm leading-relaxed text-muted-foreground"
      >
        {t("calendarFeed.twoWayDisclosure")}
      </p>
      {finish.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("calendarFeed.finishing")}
        </p>
      )}
      {disclosures.length > 0 && (
        <ul className="space-y-2">
          {disclosures.map((disclosure) => (
            <li
              key={`${disclosure.connection_id}:${disclosure.reason}`}
              role="status"
              className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-amber-800 dark:text-warning"
            >
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              {disclosure.reason === "cleanup_failed"
                ? t("calendarFeed.connectionCleanupFailed")
                : (disclosure.reason === "sync_stale"
                  ? t("calendarFeed.connectionStale")
                  : t("calendarFeed.connectionError"))}
            </li>
          ))}
        </ul>
      )}
      {connections.length > 0 && (
        <ul className="divide-y divide-border-subtle">
          {connections.map((connection) => {
            const reconnect = connection.status === "reauth_required";
            const cleaningUp = connection.status === "disconnected";
            const retrying =
              connection.status === "active" &&
              connection.last_error_key !== null;
            return (
              <li key={connection.id} className="space-y-4 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-medium">
                      {calendarProviderName(t, connection.provider)}
                    </h3>
                    <p className="truncate text-sm text-muted-foreground">
                      {connection.account_label}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t("calendarFeed.calendarNamed", {
                        calendar: connection.calendar_label,
                      })}
                    </p>
                  </div>
                  <ConnectionStatus connection={connection} />
                </div>

                <p className="text-sm text-muted-foreground">
                  {connection.last_sync_at
                    ? t("calendarFeed.lastSynced", { when: relative(connection.last_sync_at, t) })
                    : t("calendarFeed.neverSynced")}
                </p>

                {(retrying || reconnect || cleaningUp) && (
                  <p
                    role="status"
                    className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-amber-800 dark:text-warning"
                  >
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden
                    />
                    {cleaningUp
                      ? t("calendarFeed.connectionDisconnecting")
                      : (retrying
                        ? t("calendarFeed.connectionRetrying")
                        : t("calendarFeed.connectionError"))}
                  </p>
                )}

                {connection.conflict_count > 0 && (
                  <a
                    href="#calendar-attention"
                    className="block text-sm font-medium text-amber-800 underline-offset-4 hover:underline dark:text-warning"
                  >
                    {connection.conflict_count === 1
                      ? t("calendarFeed.conflictsOne")
                      : t("calendarFeed.conflictsMany", {
                          count: connection.conflict_count,
                        })}
                  </a>
                )}

                <div className="flex flex-wrap gap-2">
                  {reconnect && offersCalendarAction(connection.allowed_actions, "reconnect") && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={authorize.isPending || finish.isPending}
                      aria-describedby="calendar-connection-disclosure"
                      onClick={() => startAuthorization(connection.provider)}
                    >
                      <RefreshCw aria-hidden />
                      {authorize.isPending &&
                      authorize.variables?.provider === connection.provider
                        ? t("calendarFeed.connecting")
                        : t("calendarFeed.reauthorize")}
                    </Button>
                  )}

                  {!cleaningUp &&
                    offersCalendarAction(connection.allowed_actions, "disconnect") && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDisconnecting(connection)}
                      >
                        {t("calendarFeed.disconnect")}
                      </Button>
                    )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!cleanupInProgress && (
        <div className="flex flex-wrap gap-2">
          {PROVIDERS.filter(
            (provider) =>
              view.data?.configured[provider] && !connectedProviders.has(provider),
          ).map((provider) => (
            <Button
              key={provider}
              variant="outline"
              size="sm"
              disabled={authorize.isPending || finish.isPending}
              aria-describedby="calendar-connection-disclosure"
              onClick={() => startAuthorization(provider)}
            >
              <CalendarSync aria-hidden />
              {authorize.isPending && authorize.variables?.provider === provider
                ? t("calendarFeed.connecting")
                : connectLabel(t, provider)}
            </Button>
          ))}
        </div>
      )}

      <CalendarAttentionPanel />

      <ConfirmDialog
        open={disconnecting !== null}
        onOpenChange={(open) => {
          if (!open) setDisconnecting(null);
        }}
        title={t("calendarFeed.disconnectTitle")}
        confirmLabel={t("calendarFeed.disconnect")}
        pending={disconnect.isPending}
        onConfirm={() => {
          if (disconnecting) disconnectConnection(disconnecting.id);
        }}
      />
    </div>
  );
}
