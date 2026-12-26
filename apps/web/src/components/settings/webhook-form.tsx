"use client";

import { WEBHOOK_EVENT_TYPES, webhookEventLabelKey } from "@loonext/shared";
import type { WebhookEventType } from "@loonext/shared";
import { TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useCreateWebhookEndpoint, useUpdateWebhookEndpoint } from "@/lib/api/webhooks";
import type { WebhookEndpoint } from "@/lib/api/webhooks";

/** The rule an address broke, when that is why we stopped. Only a new address fixes it. */
export function refusedAddressKey(endpoint: WebhookEndpoint): MessageKey | null {
  return !endpoint.active && endpoint.disabled_reason?.startsWith("webhooks.urlError.")
    ? (endpoint.disabled_reason as MessageKey)
    : null;
}

/** The API answers a refused address with the catalogue key of the reason. */
function refusalOf(error: unknown): MessageKey | null {
  return error instanceof ApiError && error.message.startsWith("webhooks.")
    ? (error.message as MessageKey)
    : null;
}

export function toastWebhookProblem(error: unknown, t: Translate) {
  if (!(error instanceof ApiError)) {
    toast.error(t("appShell.saveFailed"));
    return;
  }
  const refusal = refusalOf(error);
  toast.error(refusal ? t(refusal) : error.message);
}

/** Adds a connection, or edits `endpoint` when there is one. */
export function WebhookFormDialog({
  endpoint,
  open,
  onOpenChange,
  onCancel,
  onCreated,
}: {
  endpoint?: WebhookEndpoint;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where Cancel goes, when it isn't out of the dialog. */
  onCancel?: () => void;
  /** Hands over the signing key of a new connection. It is only ever sent once. */
  onCreated?: (secret: string) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[85vh] flex-col sm:max-w-md"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{t(endpoint ? "webhooks.editTitle" : "webhooks.addTitle")}</DialogTitle>
        </DialogHeader>
        <WebhookForm
          endpoint={endpoint}
          onCancel={onCancel ?? (() => onOpenChange(false))}
          onSaved={(secret) => {
            onOpenChange(false);
            if (secret) onCreated?.(secret);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function WebhookForm({
  endpoint,
  onCancel,
  onSaved,
}: {
  endpoint?: WebhookEndpoint;
  onCancel: () => void;
  onSaved: (secret?: string) => void;
}) {
  const t = useT();
  const id = useId();
  const create = useCreateWebhookEndpoint();
  const update = useUpdateWebhookEndpoint();
  const wasEverything = !endpoint || endpoint.events.length === WEBHOOK_EVENT_TYPES.length;

  const [url, setUrl] = useState(endpoint?.url ?? "");
  const [refusal, setRefusal] = useState(endpoint ? refusedAddressKey(endpoint) : null);
  const [name, setName] = useState(endpoint?.description ?? "");
  const [showsChoices, setShowsChoices] = useState(false);
  const [sendsEverything, setSendsEverything] = useState(wasEverything);
  const [picked, setPicked] = useState<WebhookEventType[]>(wasEverything ? [] : endpoint.events);
  const urlField = useRef<HTMLInputElement>(null);

  const events = WEBHOOK_EVENT_TYPES.filter((type) => sendsEverything || picked.includes(type));
  const isSaving = create.isPending || update.isPending;

  // After the sentence is on the page, so a screen reader reads it with the field.
  useEffect(() => {
    if (refusal) urlField.current?.focus();
  }, [refusal]);

  async function save() {
    setRefusal(null);
    const input = { url: url.trim(), description: name.trim(), events };
    try {
      if (!endpoint) {
        const created = await create.mutateAsync(input);
        onSaved(created.secret_once);
        return;
      }
      const saved = await update.mutateAsync({ id: endpoint.id, ...input });
      toast.success(
        t(saved.endpoint.active && !endpoint.active ? "webhooks.savedAndOn" : "webhooks.saved"),
      );
      onSaved();
    } catch (error) {
      const refused = refusalOf(error);
      if (refused) setRefusal(refused);
      else toastWebhookProblem(error, t);
    }
  }

  return (
    <form
      className="flex min-h-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {/* Only this part scrolls, so Save stays in view under the open choices. The padding
          leaves room for the focus ring. */}
      <div className="-mx-6 -my-1 min-h-0 space-y-5 overflow-y-auto px-6 py-1">
        <div className="space-y-2">
          <Label htmlFor={`${id}-url`}>{t("webhooks.urlLabel")}</Label>
          <Input
            ref={urlField}
            id={`${id}-url`}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setRefusal(null);
            }}
            placeholder="https://"
            inputMode="url"
            autoComplete="off"
            aria-invalid={refusal ? true : undefined}
            aria-describedby={refusal ? `${id}-refusal` : undefined}
          />
          {refusal && (
            <p
              id={`${id}-refusal`}
              className="flex items-start gap-1.5 text-[13px] text-destructive"
            >
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              {t(refusal)}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>{t("webhooks.nameLabel")}</Label>
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("webhooks.namePlaceholder")}
            autoComplete="off"
          />
        </div>

        <div>
          <ItemRow
            title={t("webhooks.eventsLabel")}
            value={
              events.length === WEBHOOK_EVENT_TYPES.length
                ? t("webhooks.everything")
                : t("webhooks.eventsSome", {
                    count: events.length,
                    total: WEBHOOK_EVENT_TYPES.length,
                  })
            }
            isExpanded={showsChoices}
            onOpen={() => setShowsChoices(!showsChoices)}
          />
          {showsChoices && (
            <div className="space-y-2 pt-1">
              <div className="flex min-h-[44px] items-center justify-between gap-4">
                <Label htmlFor={`${id}-everything`}>{t("webhooks.sendEverything")}</Label>
                <Switch
                  id={`${id}-everything`}
                  checked={sendsEverything}
                  onCheckedChange={setSendsEverything}
                />
              </div>
              {!sendsEverything && (
                <fieldset aria-label={t("webhooks.eventsLabel")}>
                  {WEBHOOK_EVENT_TYPES.map((type) => (
                    <label
                      key={type}
                      className="flex min-h-[44px] items-center gap-3 text-sm sm:min-h-9"
                      htmlFor={`${id}-${type}`}
                    >
                      <Checkbox
                        id={`${id}-${type}`}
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
                </fieldset>
              )}
            </div>
          )}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("webhooks.cancelAction")}
        </Button>
        <Button type="submit" disabled={isSaving || url.trim() === "" || events.length === 0}>
          {t(isSaving ? "webhooks.savingAction" : "webhooks.saveAction")}
        </Button>
      </DialogFooter>
    </form>
  );
}
