"use client";

import { ClockAlert, Hash, Pause } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { SCOPE_SIGNS } from "@/components/connect/scope-signs";
import { WarnBadge } from "@/components/settings/warn-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { connectionRefusalOf, useDisconnectApp, usePauseApp, useTurnOnApp } from "@/lib/api/app-connections";
import type { AppConnection } from "@/lib/api/app-connections";
import { ApiError } from "@/lib/api/error";
import { useNumbers } from "@/lib/api/numbers";
import { scopeLines } from "@/lib/connect/scope-lines";
import { formatPhone } from "@/lib/format/phone";
import { timeInWords } from "@/lib/format/time";

/** As many numbers as are written out before the line says how many there are. */
const NUMBERS_WRITTEN_OUT = 3;

/**
 * The same sign on the row and in what it opens. "Paused" is somebody's own
 * decision here and "Stopped" is ours, as for an address on this page. One
 * that ran out has a clock: it is put right from the app, a stopped one is not.
 */
function StateSign({ state }: { state: AppConnection["state"] }) {
  const t = useT();
  if (state === "paused_by_us") return <WarnBadge>{t("webhooks.statusStopped")}</WarnBadge>;
  if (state === "ran_out") return <WarnBadge icon={ClockAlert}>{t("connect.appExpired")}</WarnBadge>;
  if (state !== "paused") return null;
  return (
    <Badge variant="secondary">
      <Pause strokeWidth={1.75} aria-hidden />
      {t("webhooks.statusPaused")}
    </Badge>
  );
}

/**
 * What a state means, where the sign alone does not say it. A pause that is
 * somebody else's to lift says whose, since nothing here turns it back on.
 */
function stateLine(connection: AppConnection, t: Translate): string | null {
  const { state, app, whose, person } = connection;
  if (state === "paused_by_us") return t("connect.appStoppedBody");
  if (state === "paused") {
    if (connection.can_turn_on) return null;
    if (whose === "crew" && connection.paused_by === "person") {
      return t("connect.appPausedByPerson", { person: person?.name ?? t("connect.appTeammate") });
    }
    return whose === "yours" && connection.paused_by === "admin" ? t("connect.appPausedByAdmin") : null;
  }
  if (state !== "ran_out") return null;
  const again = app.name === null ? "" : ` ${t("connect.appConnectAgain", { app: app.name })}`;
  return `${t("connect.appExpiredBody")}${again}`;
}

/** The start of the next hour, by which a workspace's changes are counted. */
const nextHour = () => new Date(Math.ceil((Date.now() + 1) / 3_600_000) * 3_600_000).toISOString();

/** The numbers a bot is held to. They are read only once somebody opens a bot that is held to some. */
function PickedNumbers({ ids }: { ids: readonly string[] }) {
  const t = useT();
  const { data } = useNumbers();
  const found = ids.map((id) => data?.data.find((number) => number.id === id)?.number_e164 ?? null);
  const written = found.filter((number) => number !== null).map((number) => formatPhone(number));
  const canWriteOut = written.length === ids.length && ids.length <= NUMBERS_WRITTEN_OUT;
  if (canWriteOut) return written.join(", ");
  return t(ids.length === 1 ? "connect.numbersCountOne" : "connect.numbersCount", { count: ids.length });
}

type Panel = "details" | "disconnect";

/**
 * One connected app. Pressing it opens what it can do, and what can be done
 * with it, in the places an address on this page has them: Pause in the plain
 * rows, "Turn back on" under the sign of one that is paused, and Disconnect,
 * which asks first. A disconnect is not taken back: the app is connected again
 * from the app itself.
 */
export function ConnectedAppRow({ connection }: { connection: AppConnection }) {
  const t = useT();
  // Here and not in the dialog, or closing it would lose the answer.
  const pause = usePauseApp();
  const turnOn = useTurnOnApp();
  const disconnect = useDisconnectApp();
  const [panel, setPanel] = useState<Panel | null>(null);

  const { app, person, whose } = connection;
  const title = app.name ?? t("connect.appUnlisted");
  const lastUsed = connection.last_used_at && timeInWords(connection.last_used_at, t);
  const usage = lastUsed ? t("connect.appLastUsed", { when: lastUsed }) : t("webhooks.statusNeverUsed");
  const worksFor = whose === "crew" ? (person?.name ?? t("connect.appTeammate")) : null;
  // A crew member's app is read by whoever runs the workspace, so "you" would be the wrong person.
  const lines = scopeLines(connection.scopes, t, whose === "crew" ? (person?.name ?? t("connect.appTeammateIn")) : undefined);
  const line = stateLine(connection, t);
  // The line about their own pause names them already.
  const namedAbove = worksFor !== null && !(connection.paused_by === "person" && line !== null) ? worksFor : null;
  const isForCompany = app.kind !== "person";
  // One that ran out is put right from the app itself, paused or not.
  const canPause = connection.state === "on" && connection.can_pause;
  const canTurnOn = connection.state === "paused" && connection.can_turn_on;
  const isChanging = pause.isPending || turnOn.isPending;

  /** Why a pause or turning back on did not happen, in one sentence. */
  const sentenceFor = (error: unknown): string => {
    const refusal = connectionRefusalOf(error);
    if (refusal === "gone") return t("connect.appGone");
    if (refusal === "too_many_changes") {
      return t("connect.appTooManyChanges", { time: timeInWords(nextHour(), t, "timeOnly") });
    }
    // The server's own sentence: changes are stopped, or the proof was not given.
    return refusal === null && error instanceof ApiError ? error.message : t("connect.failed");
  };
  const onError = (error: unknown) => {
    // Somebody else took it off first: the list is read again, and there is nothing left to press.
    if (connectionRefusalOf(error) === "gone") setPanel(null);
    toast.error(sentenceFor(error));
  };

  // One dialog at a time: opening the next one closes this one.
  const dialog = (which: Panel) => ({
    open: panel === which,
    onOpenChange: (open: boolean) => setPanel(open ? which : null),
  });

  return (
    <>
      <ItemRow
        title={title}
        state={<StateSign state={connection.state} />}
        detail={worksFor ?? usage}
        onOpen={() => setPanel("details")}
      />
      <Dialog {...dialog("details")}>
        <DialogContent className="sm:max-w-sm" {...(namedAbove === null && { "aria-describedby": undefined })}>
          <DialogHeader>
            <DialogTitle className="px-4 leading-tight break-words sm:pr-6 sm:pl-0">{title}</DialogTitle>
            {namedAbove !== null && (
              <DialogDescription>{t("connect.appWorksFor", { person: namedAbove })}</DialogDescription>
            )}
          </DialogHeader>
          <div className="space-y-2 text-sm empty:hidden">
            <StateSign state={connection.state} />
            {line && <p>{line}</p>}
          </div>
          {canTurnOn && (
            <Button
              type="button"
              className="justify-self-start"
              disabled={isChanging}
              onClick={() => turnOn.mutate(connection.id, { onError })}
            >
              {t("webhooks.resumeAction")}
            </Button>
          )}
          {lines === null && <p className="text-sm">{t("connect.appCanUnknown")}</p>}
          <ul className="space-y-2 text-sm empty:hidden">
            {lines?.map(({ id, sign, text }) => {
              const Sign = SCOPE_SIGNS[sign];
              return (
                <li key={id} className="flex gap-2">
                  <Sign className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                  {text}
                </li>
              );
            })}
            {/* Which numbers a bot uses is known also when what it can do has no words here. */}
            {isForCompany && (
              <li className="flex gap-2">
                <Hash className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                {connection.all_numbers ? t("connect.numbersEvery") : <PickedNumbers ids={connection.number_ids} />}
              </li>
            )}
          </ul>
          {(canPause || connection.can_disconnect) && (
            <div className="divide-y divide-border-subtle border-t border-border-subtle">
              {canPause && (
                <ItemRow
                  title={t("webhooks.pauseAction")}
                  disabled={isChanging}
                  onOpen={() => pause.mutate(connection.id, { onError })}
                />
              )}
              {connection.can_disconnect && (
                <ItemRow title={t("connect.appDisconnectAction")} onOpen={() => setPanel("disconnect")} />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        {...dialog("disconnect")}
        title={app.name === null ? t("connect.appDisconnectTitleUnlisted") : t("connect.appDisconnectTitle", { app: app.name })}
        description={[
          t("connect.appDisconnectBody"),
          app.name !== null && t("connect.appConnectAgain", { app: app.name }),
        ].filter(Boolean).join(" ")}
        cancelLabel={t("webhooks.keepIt")}
        confirmLabel={t("connect.appDisconnectAction")}
        pending={disconnect.isPending}
        onConfirm={() =>
          disconnect.mutate(connection.id, {
            onSuccess: () => {
              setPanel(null);
              toast.success(app.name === null ? t("connect.appDisconnectedUnlisted") : t("connect.appDisconnected", { app: app.name }));
            },
            onError: (error) => {
              // Somebody else took it off first: the list is read again, and there is nothing left to press.
              const isGone = connectionRefusalOf(error) === "gone";
              if (isGone) setPanel(null);
              toast.error(t(isGone ? "connect.appGone" : "connect.failed"));
            },
          })
        }
      />
    </>
  );
}
