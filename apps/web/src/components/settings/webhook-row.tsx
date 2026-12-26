"use client";

import { isWebhookEventType, webhookEventLabelKey } from "@loonext/shared";
import { Pause, RotateCw, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { WarnBadge } from "@/components/settings/warn-badge";
import {
  refusedAddressKey,
  toastWebhookProblem,
  WebhookFormDialog,
} from "@/components/settings/webhook-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import {
  useDeleteWebhookEndpoint,
  useRotateWebhookSecret,
  useTestWebhookEndpoint,
  useUpdateWebhookEndpoint,
  useWebhookDeliveries,
} from "@/lib/api/webhooks";
import type { WebhookDelivery, WebhookEndpoint, WebhookTestResult } from "@/lib/api/webhooks";
import { formatTimestamp } from "@/lib/format/time";

const DELIVERIES_AT_FIRST = 10;

type Health = "healthy" | "never" | "failing" | "paused" | "stopped";

/** "Paused" is the customer's decision and "stopped" is ours. */
function healthOf(endpoint: WebhookEndpoint): Health {
  if (!endpoint.active) return endpoint.disabled_reason ? "stopped" : "paused";
  if (endpoint.consecutive_failures > 0) return "failing";
  return endpoint.last_success_at ? "healthy" : "never";
}

const PLACE: Record<Health, number> = { stopped: 0, failing: 1, healthy: 2, never: 2, paused: 2 };

/** Stopped, then failing, then the rest as they came. */
export function needingSomebodyFirst(endpoints: readonly WebhookEndpoint[]): WebhookEndpoint[] {
  const place = (endpoint: WebhookEndpoint) => PLACE[healthOf(endpoint)];
  return endpoints.toSorted((a, b) => place(a) - place(b));
}

/** The same sign on the row and in what it opens. Only "stopped" waits for somebody. */
function StateSign({ health }: { health: Health }) {
  const t = useT();
  if (health === "stopped") return <WarnBadge>{t("webhooks.statusStopped")}</WarnBadge>;
  if (health !== "failing" && health !== "paused") return null;
  const Icon = health === "failing" ? RotateCw : Pause;
  return (
    <Badge variant="secondary">
      <Icon strokeWidth={1.75} aria-hidden />
      {t(health === "failing" ? "webhooks.statusFailing" : "webhooks.statusPaused")}
    </Badge>
  );
}

/** How it is doing, in one line. A paused one has none: its sign says it. */
function healthLine(endpoint: WebhookEndpoint, t: Translate): string | null {
  const health = healthOf(endpoint);
  if (health === "paused") return null;
  if (health === "stopped") return t(refusedAddressKey(endpoint) ?? "webhooks.stoppedBody");
  if (health === "failing") return t("webhooks.failingBody");
  if (!endpoint.last_success_at) return t("webhooks.statusNeverUsed");
  return t("webhooks.lastSuccess", { when: formatTimestamp(endpoint.last_success_at, { t }) });
}

function testAnswer({ ok, reason, status }: WebhookTestResult, t: Translate): string {
  if (ok) return t("webhooks.testOk");
  if (reason === "timeout") return t("webhooks.testTimeout");
  return status === null
    ? t("webhooks.testUnreachable")
    : t("webhooks.testRefused", { status });
}

type Panel = "details" | "edit" | "deliveries" | "rotate" | "delete";

/** One connection. Pressing it opens how it is doing and what can be done with it. */
export function WebhookRow({
  endpoint,
  onRotated,
}: {
  endpoint: WebhookEndpoint;
  onRotated: (secret: string) => void;
}) {
  const t = useT();
  // Here and not in the dialog, or closing it would lose the answer.
  const update = useUpdateWebhookEndpoint();
  const test = useTestWebhookEndpoint();
  const remove = useDeleteWebhookEndpoint();
  const rotate = useRotateWebhookSecret();
  const [panel, setPanel] = useState<Panel | null>(null);
  // Here too, so coming back finds it as it was left.
  const [showsDeveloper, setShowsDeveloper] = useState(false);

  const title = endpoint.description ?? endpoint.url;
  // Elsewhere it is in Edit. Here only when it is what is wrong.
  const showsAddress = Boolean(endpoint.description) && refusedAddressKey(endpoint) !== null;
  const health = healthOf(endpoint);
  const onError = (error: unknown) => toastWebhookProblem(error, t);

  // One dialog at a time: opening the next one closes this one.
  const dialog = (which: Panel) => ({
    open: panel === which,
    onOpenChange: (open: boolean) => setPanel(open ? which : null),
  });

  return (
    <>
      <ItemRow
        title={title}
        state={<StateSign health={health} />}
        detail={health === "never" && t("webhooks.statusNeverUsed")}
        onOpen={() => setPanel("details")}
      />
      <Dialog {...dialog("details")}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-md"
          {...(!showsAddress && { "aria-describedby": undefined })}
        >
          <DialogHeader>
            <DialogTitle className="px-4 leading-tight break-words sm:pr-6 sm:pl-0">{title}</DialogTitle>
            {showsAddress && (
              <DialogDescription className="break-all">{endpoint.url}</DialogDescription>
            )}
          </DialogHeader>
          <WebhookDetails
            endpoint={endpoint}
            isChanging={update.isPending}
            test={test}
            onSetActive={(active) => update.mutate({ id: endpoint.id, active }, { onError })}
            onTest={() => test.mutate(endpoint.id, { onError })}
            onOpen={setPanel}
            showsDeveloper={showsDeveloper}
            onShowDeveloper={setShowsDeveloper}
          />
        </DialogContent>
      </Dialog>
      <WebhookFormDialog
        endpoint={endpoint}
        {...dialog("edit")}
        onCancel={() => setPanel("details")}
      />
      <Dialog {...dialog("deliveries")}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-md"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>{t("webhooks.deliveriesTitle")}</DialogTitle>
          </DialogHeader>
          <Deliveries endpoint={endpoint} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPanel("details")}>
              {t("common.back")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        {...dialog("rotate")}
        tone="default"
        title={t("webhooks.rotateTitle")}
        description={t("webhooks.rotateBody")}
        cancelLabel={t("webhooks.cancelAction")}
        confirmLabel={t("webhooks.rotateConfirm")}
        pending={rotate.isPending}
        onConfirm={() =>
          rotate.mutate(endpoint.id, {
            onError,
            onSuccess: (result) => {
              setPanel(null);
              onRotated(result.secret_once);
            },
          })
        }
      />
      <ConfirmDialog
        {...dialog("delete")}
        title={t("webhooks.deleteTitle", { name: title })}
        description={t("webhooks.deleteBody")}
        cancelLabel={t("webhooks.keepIt")}
        confirmLabel={t("webhooks.deleteConfirm")}
        pending={remove.isPending}
        onConfirm={() => remove.mutate(endpoint.id, { onError })}
      />
    </>
  );
}

function WebhookDetails({
  endpoint,
  isChanging,
  test: { data: answer, isPending: isTesting },
  onSetActive,
  onTest,
  onOpen,
  showsDeveloper,
  onShowDeveloper,
}: {
  endpoint: WebhookEndpoint;
  isChanging: boolean;
  test: Pick<ReturnType<typeof useTestWebhookEndpoint>, "data" | "isPending">;
  onSetActive: (active: boolean) => void;
  onTest: () => void;
  onOpen: (panel: Panel) => void;
  showsDeveloper: boolean;
  onShowDeveloper: (shows: boolean) => void;
}) {
  const t = useT();
  const health = healthOf(endpoint);
  const line = healthLine(endpoint, t);
  const isRefused = refusedAddressKey(endpoint) !== null;

  return (
    <>
      <div className="space-y-2 text-sm empty:hidden">
        <StateSign health={health} />
        {line && <p>{line}</p>}
      </div>
      {isRefused && (
        <Button type="button" className="justify-self-start" onClick={() => onOpen("edit")}>
          {t("webhooks.changeAddress")}
        </Button>
      )}
      {!endpoint.active && !isRefused && (
        <Button
          type="button"
          className="justify-self-start"
          disabled={isChanging}
          onClick={() => onSetActive(true)}
        >
          {t("webhooks.resumeAction")}
        </Button>
      )}
      <div className="divide-y divide-border-subtle border-t border-border-subtle">
        {!isRefused && (
          <ItemRow title={t("webhooks.editAction")} onOpen={() => onOpen("edit")} />
        )}
        {endpoint.active && (
          <ItemRow
            title={t("webhooks.pauseAction")}
            disabled={isChanging}
            onOpen={() => onSetActive(false)}
          />
        )}
        <ItemRow
          title={t("webhooks.forDeveloper")}
          isExpanded={showsDeveloper}
          onOpen={() => onShowDeveloper(!showsDeveloper)}
        />
        {showsDeveloper && (
          <div className="divide-y divide-border-subtle pl-4">
            {!isRefused && (
              <div aria-live="polite">
                <ItemRow
                  title={t(isTesting ? "webhooks.testSending" : "webhooks.testAction")}
                  state={
                    !isTesting &&
                    answer?.ok === false && (
                      <TriangleAlert
                        className="size-4 shrink-0 text-warning"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    )
                  }
                  detail={!isTesting && answer && testAnswer(answer, t)}
                  disabled={isTesting}
                  onOpen={onTest}
                />
              </div>
            )}
            <ItemRow title={t("webhooks.deliveriesAction")} onOpen={() => onOpen("deliveries")} />
            <ItemRow title={t("webhooks.rotateAction")} onOpen={() => onOpen("rotate")} />
          </div>
        )}
        <ItemRow title={t("webhooks.deleteAction")} onOpen={() => onOpen("delete")} />
      </div>
    </>
  );
}

/** Where one that hasn't arrived stands. One that did needs no more than its time. */
function DeliverySign({ delivery: { status, attempts }, isOn }: { delivery: WebhookDelivery; isOn: boolean }) {
  const t = useT();
  if (status === "succeeded") return null;
  // Nothing goes out while the connection is off, whatever was still waiting.
  if (status === "failed" || !isOn) return <WarnBadge>{t("webhooks.deliveryFailed")}</WarnBadge>;
  // One that was never tried has nothing to retry yet.
  const isRetrying = status === "pending" && attempts > 0;
  if (isRetrying) return <StateSign health="failing" />;
  return <Badge variant="secondary">{t("webhooks.deliveryDelivering")}</Badge>;
}

function Deliveries({ endpoint: { id, active } }: { endpoint: WebhookEndpoint }) {
  const t = useT();
  const { data, isPending, isError, refetch } = useWebhookDeliveries(id);
  const [showsAll, setShowsAll] = useState(false);

  if (isError) {
    return <LoadError variant="inline" onRetry={() => void refetch()} />;
  }
  if (isPending) return <Skeleton className="h-24 w-full rounded-lg" />;

  const { deliveries } = data;
  if (deliveries.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("webhooks.deliveriesEmpty")}</p>;
  }
  const shown = showsAll ? deliveries : deliveries.slice(0, DELIVERIES_AT_FIRST);
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border-subtle">
        {shown.map((delivery) => {
          const { event_type: type, status, response_status: answer } = delivery;
          return (
            <li key={delivery.id}>
              <ItemRow
                title={
                  isWebhookEventType(type) ? t(webhookEventLabelKey(type) as MessageKey) : type
                }
                state={<DeliverySign delivery={delivery} isOn={active} />}
                detail={
                  status !== "succeeded" &&
                  answer !== null &&
                  t("webhooks.deliveryAnswered", { status: answer })
                }
                value={
                  <Timestamp
                    at={delivery.created_at}
                    className="font-normal text-muted-foreground"
                  />
                }
              />
            </li>
          );
        })}
      </ul>
      {shown.length < deliveries.length && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShowsAll(true)}>
          {t("webhooks.deliveriesMore")}
        </Button>
      )}
    </div>
  );
}
