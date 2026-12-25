"use client";

import { MoreHorizontal, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  isWebhookEventType,
  WEBHOOK_EVENT_TYPES,
  webhookEventLabelKey,
} from "@loonext/shared";
import type { WebhookEventType } from "@loonext/shared";

import { AddAnotherButton } from "@/components/settings/add-another-button";
import { DeveloperGuideLink } from "@/components/settings/developer-guide-link";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { ShownOnceCard } from "@/components/settings/shown-once-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useCreateWebhookEndpoint,
  useDeleteWebhookEndpoint,
  useRotateWebhookSecret,
  useTestWebhookEndpoint,
  useUpdateWebhookEndpoint,
  useWebhookDeliveries,
  useWebhookEndpoints,
} from "@/lib/api/webhooks";
import type { WebhookDelivery, WebhookEndpoint } from "@/lib/api/webhooks";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #243 — Connections, written for the owner who was told "connect it to the
 * scheduling app" rather than for the developer they hired.
 */

const DELIVERIES_AT_FIRST = 10;

type Health = "healthy" | "never" | "failing" | "paused" | "stopped";

const PROBLEM_LABEL: Partial<Record<Health, MessageKey>> = {
  failing: "webhooks.statusFailing",
  paused: "webhooks.statusPaused",
  stopped: "webhooks.statusStopped",
};

const DELIVERY_STATUS: Record<WebhookDelivery["status"], MessageKey> = {
  pending: "webhooks.deliveryPending",
  delivering: "webhooks.deliveryDelivering",
  succeeded: "webhooks.deliverySucceeded",
  failed: "webhooks.deliveryFailed",
};

/** "Paused" is the customer's decision and "stopped" is ours. */
function healthOf(endpoint: WebhookEndpoint): Health {
  if (!endpoint.active) return endpoint.disabled_reason ? "stopped" : "paused";
  if (endpoint.consecutive_failures > 0) return "failing";
  return endpoint.last_success_at ? "healthy" : "never";
}

/** The rule an address broke, when that is why we stopped. Only a new address fixes it. */
function refusedAddressKey(endpoint: WebhookEndpoint): MessageKey | null {
  return !endpoint.active && endpoint.disabled_reason?.startsWith("webhooks.urlError.")
    ? (endpoint.disabled_reason as MessageKey)
    : null;
}

function toastProblem(error: unknown, t: Translate) {
  if (!(error instanceof ApiError)) {
    toast.error(t("appShell.saveFailed"));
    return;
  }
  // The API answers a refused address with the catalogue key of the reason.
  toast.error(
    error.message.startsWith("webhooks.") ? t(error.message as MessageKey) : error.message,
  );
}

/** Adds a connection, or edits `endpoint` when there is one. */
function ConnectionForm({
  endpoint,
  onClose,
  onCreated,
}: {
  endpoint?: WebhookEndpoint;
  onClose: () => void;
  onCreated: (secret: string) => void;
}) {
  const t = useT();
  const create = useCreateWebhookEndpoint();
  const update = useUpdateWebhookEndpoint();
  const wasEverything = (endpoint?.events.length ?? WEBHOOK_EVENT_TYPES.length) === WEBHOOK_EVENT_TYPES.length;

  const [url, setUrl] = useState(endpoint?.url ?? "");
  const [name, setName] = useState(endpoint?.description ?? "");
  const [sendsEverything, setSendsEverything] = useState(wasEverything);
  const [picked, setPicked] = useState<WebhookEventType[]>(
    wasEverything ? [] : (endpoint?.events ?? []),
  );

  const isSaving = create.isPending || update.isPending;
  const canSave = url.trim() !== "" && (sendsEverything || picked.length > 0);

  async function save() {
    const input = {
      url: url.trim(),
      description: name.trim(),
      events: WEBHOOK_EVENT_TYPES.filter((type) => sendsEverything || picked.includes(type)),
    };
    try {
      if (!endpoint) {
        const created = await create.mutateAsync(input);
        onCreated(created.secret_once);
        return;
      }
      const saved = await update.mutateAsync({ id: endpoint.id, ...input });
      toast.success(
        t(saved.endpoint.active && !endpoint.active ? "webhooks.savedAndOn" : "webhooks.saved"),
      );
      onClose();
    } catch (error) {
      toastProblem(error, t);
    }
  }

  return (
    <SettingsCard
      id="webhook-add"
      title={t(endpoint ? "webhooks.editTitle" : "webhooks.addTitle")}
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="webhook-url">{t("webhooks.urlLabel")}</Label>
          <Input
            id="webhook-url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://"
            inputMode="url"
            autoComplete="off"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="webhook-name">{t("webhooks.nameLabel")}</Label>
          <Input
            id="webhook-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("webhooks.namePlaceholder")}
            autoComplete="off"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="webhook-everything">{t("webhooks.sendEverything")}</Label>
          <Switch
            id="webhook-everything"
            checked={sendsEverything}
            onCheckedChange={setSendsEverything}
          />
        </div>

        {!sendsEverything && (
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{t("webhooks.eventsLabel")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {WEBHOOK_EVENT_TYPES.map((type) => (
                <label
                  key={type}
                  className="flex items-center gap-2 text-sm"
                  htmlFor={`webhook-event-${type}`}
                >
                  <Checkbox
                    id={`webhook-event-${type}`}
                    checked={picked.includes(type)}
                    onCheckedChange={(next) =>
                      setPicked((current) =>
                        next === true
                          ? [...current, type]
                          : current.filter((value) => value !== type),
                      )
                    }
                  />
                  {t(webhookEventLabelKey(type) as MessageKey)}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={isSaving || !canSave}>
            {isSaving ? t("webhooks.savingAction") : t("webhooks.saveAction")}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("webhooks.cancelAction")}
          </Button>
        </div>
      </form>
    </SettingsCard>
  );
}

function DeliveryRow({ delivery }: { delivery: WebhookDelivery }) {
  const t = useT();
  const { event_type: type, status, response_status: answer } = delivery;
  const answered =
    status === "succeeded" || answer === null
      ? ""
      : `. ${t("webhooks.deliveryAnswered", { status: answer })}`;

  return (
    <li className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <div className="min-w-0">
        <p>
          {isWebhookEventType(type) ? t(webhookEventLabelKey(type) as MessageKey) : type}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(DELIVERY_STATUS[status])}
          {answered}
        </p>
      </div>
      <Timestamp at={delivery.created_at} className="shrink-0 text-xs text-muted-foreground" />
    </li>
  );
}

function Deliveries({ endpointId }: { endpointId: string }) {
  const t = useT();
  const { data, isPending, isError, refetch } = useWebhookDeliveries(endpointId);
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
    <>
      <ul className="divide-y divide-border-subtle">
        {shown.map((delivery) => (
          <DeliveryRow key={delivery.id} delivery={delivery} />
        ))}
      </ul>
      {shown.length < deliveries.length && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShowsAll(true)}>
          {t("webhooks.deliveriesMore")}
        </Button>
      )}
    </>
  );
}

function ConnectionCard({
  endpoint,
  onEdit,
  onRotated,
}: {
  endpoint: WebhookEndpoint;
  onEdit: () => void;
  onRotated: (secret: string) => void;
}) {
  const t = useT();
  const update = useUpdateWebhookEndpoint();
  const remove = useDeleteWebhookEndpoint();
  const rotate = useRotateWebhookSecret();
  const test = useTestWebhookEndpoint();

  const [showsDeliveries, setShowsDeliveries] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isRotating, setIsRotating] = useState(false);

  const health = healthOf(endpoint);
  const problem = PROBLEM_LABEL[health];
  const refusedAddress = refusedAddressKey(endpoint);
  const name = endpoint.description ?? endpoint.url;
  const onError = (error: unknown) => toastProblem(error, t);

  function runTest() {
    test.mutate(endpoint.id, {
      onError,
      onSuccess: ({ ok, reason, status }) => {
        if (ok) toast.success(t("webhooks.testOk"));
        else if (reason === "timeout") toast.error(t("webhooks.testTimeout"));
        else if (status === null) toast.error(t("webhooks.testUnreachable"));
        else toast.error(t("webhooks.testRefused", { status }));
      },
    });
  }

  return (
    <SettingsCard>
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-all text-sm font-medium">{name}</h2>
              {problem && (
                <Badge variant={health === "stopped" ? "destructive" : "secondary"}>
                  {t(problem)}
                </Badge>
              )}
            </div>
            {endpoint.description && (
              <p className="break-all font-mono text-xs text-muted-foreground">{endpoint.url}</p>
            )}
            {health === "healthy" && endpoint.last_success_at && (
              <p className="text-xs text-muted-foreground">
                {t("webhooks.lastSuccess", {
                  when: formatTimestamp(endpoint.last_success_at, { t }),
                })}
              </p>
            )}
            {health === "never" && (
              <p className="text-xs text-muted-foreground">{t("webhooks.statusNeverUsed")}</p>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-mt-2 -mr-2"
                aria-label={t("recordMenu.moreActionsFor", { name })}
              >
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setShowsDeliveries(true)}>
                {t("webhooks.deliveriesAction")}
              </DropdownMenuItem>
              {endpoint.active && (
                <DropdownMenuItem
                  onSelect={() => update.mutate({ id: endpoint.id, active: false }, { onError })}
                >
                  {t("webhooks.pauseAction")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setIsRotating(true)}>
                {t("webhooks.rotateAction")}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setIsRemoving(true)}>
                {t("webhooks.deleteAction")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {(health === "stopped" || health === "failing") && (
          <p className="text-sm text-muted-foreground">
            {t(refusedAddress ?? (health === "stopped" ? "webhooks.stoppedBody" : "webhooks.failingBody"))}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onEdit}>
            {t("webhooks.editAction")}
          </Button>
          {!endpoint.active && !refusedAddress && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => update.mutate({ id: endpoint.id, active: true }, { onError })}
              disabled={update.isPending}
            >
              {t("webhooks.resumeAction")}
            </Button>
          )}
          {!refusedAddress && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={runTest}
              disabled={test.isPending}
            >
              <Send className="size-4" aria-hidden />
              {test.isPending ? t("webhooks.testSending") : t("webhooks.testAction")}
            </Button>
          )}
        </div>

        {showsDeliveries && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-sm font-medium">{t("webhooks.deliveriesTitle")}</h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowsDeliveries(false)}
              >
                {t("webhooks.deliveriesHide")}
              </Button>
            </div>
            <Deliveries endpointId={endpoint.id} />
          </div>
        )}
      </div>

      <ConfirmDialog
        open={isRemoving}
        onOpenChange={setIsRemoving}
        title={t("webhooks.deleteTitle")}
        description={t("webhooks.deleteBody", { url: endpoint.url })}
        cancelLabel={t("webhooks.keepIt")}
        confirmLabel={t("webhooks.deleteConfirm")}
        onConfirm={() => {
          remove.mutate(endpoint.id, { onError });
          setIsRemoving(false);
        }}
      />

      <ConfirmDialog
        open={isRotating}
        onOpenChange={setIsRotating}
        tone="default"
        title={t("webhooks.rotateTitle")}
        description={t("webhooks.rotateBody")}
        cancelLabel={t("webhooks.cancelAction")}
        confirmLabel={t("webhooks.rotateConfirm")}
        onConfirm={() => {
          setIsRotating(false);
          rotate.mutate(endpoint.id, {
            onError,
            onSuccess: (result) => onRotated(result.secret_once),
          });
        }}
      />
    </SettingsCard>
  );
}

export default function WebhooksPage() {
  const t = useT();
  const { data, isError, isPending, refetch } = useWebhookEndpoints();
  // One form at a time: the id of the connection being edited, or "new".
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);

  const endpoints = data?.endpoints ?? [];
  const cap = data?.cap ?? 0;
  const isAtCap = endpoints.length >= cap && cap > 0;

  const form = (endpoint?: WebhookEndpoint) => (
    <ConnectionForm
      key={endpoint?.id ?? "new"}
      endpoint={endpoint}
      onClose={() => setOpenForm(null)}
      onCreated={(secret) => {
        setOpenForm(null);
        setNewSecret(secret);
      }}
    />
  );

  return (
    <SettingsPage title={t("webhooks.title")} description={t("webhooks.intro")}>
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

          {endpoints.map((endpoint) =>
            openForm === endpoint.id ? (
              form(endpoint)
            ) : (
              <ConnectionCard
                key={endpoint.id}
                endpoint={endpoint}
                onEdit={() => setOpenForm(endpoint.id)}
                onRotated={setNewSecret}
              />
            ),
          )}

          {openForm === "new" && form()}
          {openForm !== "new" && endpoints.length === 0 && (
            <SettingsCard>
              <div className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-sm font-medium">{t("webhooks.empty")}</h2>
                  <p className="text-sm text-muted-foreground">{t("webhooks.emptyBody")}</p>
                </div>
                <Button type="button" onClick={() => setOpenForm("new")}>
                  {t("webhooks.addAction")}
                </Button>
              </div>
            </SettingsCard>
          )}
          {openForm === null && endpoints.length > 0 && (
            <AddAnotherButton
              label={t("webhooks.addAction")}
              limitMessage={isAtCap ? t("webhooks.capReached", { count: cap }) : null}
              onClick={() => setOpenForm("new")}
            />
          )}

          <DeveloperGuideLink />
        </div>
      ))}
    </SettingsPage>
  );
}
