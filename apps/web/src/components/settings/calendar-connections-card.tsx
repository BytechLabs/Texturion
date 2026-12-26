"use client";

import { AlertTriangle, CalendarDays } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { CalendarAttentionPanel, calendarProviderName, offersCalendarAction } from "@/components/for-you/calendar-attention-panel";
import { ActionNeededBadge } from "@/components/settings/warn-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GoogleMark } from "@/components/ui/google-mark";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from '@/i18n/provider';
import type { MessageKey, Translate } from '@/i18n/provider';
import { useAuthorizeCalendarConnection, useCalendarConnections, useDisconnectCalendarConnection, useFinishCalendarConnection } from '@/lib/api/calendar';
import type { CalendarConnection, CalendarConnectionOutcome, CalendarHandover, CalendarOwnerDisclosure, CalendarProvider } from '@/lib/api/calendar';

const PROVIDERS = ["google", "microsoft"] as const;

const PROBLEMS: Record<CalendarOwnerDisclosure["reason"], MessageKey> = {
  reauth_required: "calendarFeed.connectionError",
  sync_stale: "calendarFeed.connectionStale",
  cleanup_failed: "calendarFeed.connectionCleanupFailed",
};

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

function ProviderMark({ provider }: { provider: CalendarProvider }) {
  if (provider === "google") return <GoogleMark className="size-5 shrink-0" />;
  return (
    <CalendarDays className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
  );
}

/** Goes to Google or Microsoft. They send the person back to this page. */
function useConnect(provider: CalendarProvider) {
  const t = useT();
  const authorize = useAuthorizeCalendarConnection();
  return {
    isPending: authorize.isPending,
    connect: () =>
      authorize.mutate(
        { provider },
        {
          onSuccess: ({ url }) => window.location.assign(url),
          onError: () => toast.error(t("calendarFeed.authorizationFailed")),
        },
      ),
  };
}

/** A calendar that can be connected. What connecting does is said beside the button that does it (D137). */
function ConnectRow({ provider }: { provider: CalendarProvider }) {
  const t = useT();
  const { connect, isPending } = useConnect(provider);
  const [isOpen, setIsOpen] = useState(false);
  const name = calendarProviderName(t, provider);

  return (
    <>
      <ItemRow
        leading={<ProviderMark provider={provider} />}
        title={name}
        value={t("account.off")}
        onOpen={() => setIsOpen(true)}
      />
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
            <DialogDescription>{t("calendarFeed.twoWayDisclosure")}</DialogDescription>
          </DialogHeader>
          <Button className="justify-self-start" disabled={isPending} onClick={connect}>
            {isPending
              ? t("calendarFeed.connecting")
              : t(
                  provider === "google"
                    ? "calendarFeed.connectGoogle"
                    : "calendarFeed.connectMicrosoft",
                )}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The connected calendar. Pressing it opens what can be done with it. */
function ConnectionRow({
  connection,
  reason,
}: {
  connection: CalendarConnection;
  reason?: CalendarOwnerDisclosure["reason"];
}) {
  const t = useT();
  const { connect, isPending } = useConnect(connection.provider);
  const disconnect = useDisconnectCalendarConnection();
  const [view, setView] = useState<"details" | "disconnect" | null>(null);
  const { status, provider } = connection;
  const name = calendarProviderName(t, provider);
  const mark = <ProviderMark provider={provider} />;

  if (status === "disconnected" && reason !== "cleanup_failed") {
    return (
      <div role="status">
        <ItemRow leading={mark} title={name} detail={t("calendarFeed.connectionDisconnecting")} />
      </div>
    );
  }

  const problem = status === "reauth_required" ? "reauth_required" : reason;
  // A state this client doesn't know yet still says that somebody should look.
  const needsSomebody = problem !== undefined || status !== "active";
  const isRetrying = !needsSomebody && connection.last_error_key !== null;
  const canReconnect =
    status === "reauth_required" && offersCalendarAction(connection.allowed_actions, "reconnect");
  const canDisconnect =
    status !== "disconnected" && offersCalendarAction(connection.allowed_actions, "disconnect");

  // One dialog at a time: opening the next one closes this one.
  const dialog = (which: "details" | "disconnect") => ({
    open: view === which,
    onOpenChange: (open: boolean) => setView(open ? which : null),
  });

  return (
    <>
      <ItemRow
        leading={mark}
        title={name}
        state={needsSomebody && <ActionNeededBadge />}
        detail={
          <>
            <span className="block break-words">{connection.account_label}</span>
            {isRetrying && (
              <span className="block">{t("calendarFeed.connectionRetrying")}</span>
            )}
          </>
        }
        onOpen={() => setView("details")}
      />
      <Dialog {...dialog("details")}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
            <DialogDescription className="break-words">{connection.account_label}</DialogDescription>
          </DialogHeader>
          {problem && <Problem reason={problem} />}
          {canReconnect && (
            <Button className="justify-self-start" disabled={isPending} onClick={connect}>
              {t(isPending ? "calendarFeed.connecting" : "calendarFeed.reauthorize")}
            </Button>
          )}
          {canDisconnect && (
            <div className="border-t border-border-subtle">
              <ItemRow title={t("calendarFeed.disconnect")} onOpen={() => setView("disconnect")} />
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        {...dialog("disconnect")}
        title={t("calendarFeed.disconnectTitle")}
        confirmLabel={t("calendarFeed.disconnect")}
        pending={disconnect.isPending}
        onConfirm={() =>
          disconnect.mutate(connection.id, {
            onSuccess: () => {
              setView(null);
              toast.success(t("calendarFeed.disconnectedToast"));
            },
            onError: () => toast.error(t("calendarFeed.disconnectFailed")),
          })
        }
      />
    </>
  );
}

function Problem({ reason }: { reason: CalendarOwnerDisclosure["reason"] }) {
  const t = useT();
  return (
    <p className="flex items-start gap-2.5 text-sm">
      <AlertTriangle
        className="mt-0.5 size-4 shrink-0 text-warning"
        strokeWidth={1.75}
        aria-hidden
      />
      {t(PROBLEMS[reason])}
    </p>
  );
}

/** A calendar that is gone, and may have been a teammate's, with something left to look at. */
function LeftoverRow({ disclosure }: { disclosure: CalendarOwnerDisclosure }) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const name = calendarProviderName(t, disclosure.provider);
  return (
    <>
      <ItemRow
        leading={<ProviderMark provider={disclosure.provider} />}
        title={name}
        state={<ActionNeededBadge />}
        detail={t("calendarFeed.disconnected")}
        onOpen={() => setIsOpen(true)}
      />
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
          </DialogHeader>
          <Problem reason={disclosure.reason} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** #245 — writable Google/Microsoft calendars. A person has one at a time. */
export function CalendarConnectionsCard({
  children,
}: {
  /** The other way to see tasks in a calendar. It steps aside while one is being connected. */
  children?: React.ReactNode;
}) {
  const t = useT();
  const view = useCalendarConnections();
  const finish = useFinishCalendarConnection();
  const { mutate: finishConnection } = finish;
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

  if (finish.isPending) {
    return (
      <div role="status">
        <ItemRow
          leading={<ProviderMark provider={finish.variables.provider} />}
          title={calendarProviderName(t, finish.variables.provider)}
          detail={t("calendarFeed.finishing")}
        />
      </div>
    );
  }
  if (view.isLoading) {
    return (
      <div role="status">
        <span className="sr-only">{t("calendarFeed.connectionsLoading")}</span>
        <Skeleton className="h-11 w-full" aria-hidden />
      </div>
    );
  }
  if (view.isError) {
    return (
      <div className="space-y-4">
        <LoadError
          variant="inline"
          message={t("calendarFeed.connectionsLoadFailed")}
          onRetry={() => void view.refetch()}
        />
        {children}
      </div>
    );
  }

  const connections = view.data?.connections ?? [];
  const disclosures = view.data?.disclosures ?? [];
  const leftovers = disclosures.filter(
    (disclosure) => !connections.some(({ id }) => id === disclosure.connection_id),
  );
  // Another one is refused until the connected one is disconnected.
  const offered =
    connections.length > 0
      ? []
      : PROVIDERS.filter((provider) => view.data?.configured[provider]);

  return (
    <div className="space-y-4">
      <div className="divide-y divide-border-subtle">
        {leftovers.map((disclosure) => (
          <LeftoverRow key={disclosure.connection_id} disclosure={disclosure} />
        ))}
        {connections.map((connection) => (
          <ConnectionRow
            key={connection.id}
            connection={connection}
            reason={disclosures.find(({ connection_id }) => connection_id === connection.id)?.reason}
          />
        ))}
        {offered.map((provider) => (
          <ConnectRow key={provider} provider={provider} />
        ))}
        {children}
      </div>
      {connections.length > 0 && <CalendarAttentionPanel />}
    </div>
  );
}
