"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { API_KEY_SCOPES, apiKeyScopeLabelKey } from "@loonext/shared";
import type { ApiKeyScope } from "@loonext/shared";

import { AddAnotherButton } from "@/components/settings/add-another-button";
import { DeveloperGuideLink } from "@/components/settings/developer-guide-link";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { ShownOnceCard } from "@/components/settings/shown-once-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from "@/lib/api/api-keys";
import type { ApiKey } from "@/lib/api/api-keys";
import { ApiError } from "@/lib/api/error";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #243 — API keys. "Last used" is on each row, because the question here is whether a
 * key can be switched off safely.
 */

/** Reading only: what a key can do should be chosen, and most apps only read. */
const DEFAULT_SCOPES = API_KEY_SCOPES.filter((scope) => scope.endsWith(":read"));

function toastProblem(error: unknown, t: Translate) {
  toast.error(error instanceof ApiError ? error.message : t("appShell.saveFailed"));
}

function CreateForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (token: string) => void;
}) {
  const t = useT();
  const create = useCreateApiKey();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ApiKeyScope[]>(DEFAULT_SCOPES);

  return (
    <SettingsCard id="api-key-create" title={t("apiKeys.createTitle")}>
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(
            { name: name.trim(), scopes },
            {
              onError: (error) => toastProblem(error, t),
              onSuccess: (result) => onCreated(result.token_once),
            },
          );
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="api-key-name">{t("apiKeys.nameLabel")}</Label>
          <Input
            id="api-key-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("apiKeys.namePlaceholder")}
            autoComplete="off"
          />
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t("apiKeys.scopesLabel")}</legend>
          <p className="text-xs text-muted-foreground">{t("apiKeys.scopesHint")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {API_KEY_SCOPES.map((scope) => (
              <label
                key={scope}
                className="flex items-center gap-2 text-sm"
                htmlFor={`api-key-scope-${scope}`}
              >
                <Checkbox
                  id={`api-key-scope-${scope}`}
                  checked={scopes.includes(scope)}
                  onCheckedChange={(next) =>
                    setScopes((current) =>
                      next === true
                        ? [...current, scope]
                        : current.filter((value) => value !== scope),
                    )
                  }
                />
                {t(apiKeyScopeLabelKey(scope) as MessageKey)}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={create.isPending || name.trim() === "" || scopes.length === 0}
          >
            {create.isPending ? t("apiKeys.savingAction") : t("apiKeys.saveAction")}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("apiKeys.cancelAction")}
          </Button>
        </div>
      </form>
    </SettingsCard>
  );
}

/** One key. Pressing it opens what it can do, and Switch off. */
function KeyRow({ apiKey }: { apiKey: ApiKey }) {
  const t = useT();
  const revoke = useRevokeApiKey();
  const [panel, setPanel] = useState<"details" | "revoke" | null>(null);
  const lastUsed = apiKey.last_used_at && formatTimestamp(apiKey.last_used_at, { t });

  return (
    <>
      <ItemRow
        title={apiKey.name}
        detail={lastUsed ? t("apiKeys.lastUsed", { when: lastUsed }) : t("apiKeys.neverUsed")}
        onOpen={() => setPanel("details")}
      />
      <Dialog open={panel === "details"} onOpenChange={() => setPanel(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="px-4 leading-tight break-words sm:pr-6 sm:pl-0">
              {apiKey.name}
            </DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {apiKey.token_prefix}…
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 text-sm">
            {apiKey.scopes.map((scope) => (
              <li key={scope} className="flex items-center gap-2">
                <Check
                  className="size-4 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                  aria-hidden
                />
                {t(apiKeyScopeLabelKey(scope) as MessageKey)}
              </li>
            ))}
          </ul>
          <div className="border-t border-border-subtle">
            <ItemRow title={t("apiKeys.revokeAction")} onOpen={() => setPanel("revoke")} />
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={panel === "revoke"}
        onOpenChange={() => setPanel(null)}
        title={t("apiKeys.revokeTitle", { name: apiKey.name })}
        description={
          <>
            {t("apiKeys.revokeBody")}
            {lastUsed ? ` ${t("apiKeys.revokeUsedWarning", { when: lastUsed })}` : ""}
          </>
        }
        cancelLabel={t("apiKeys.keepIt")}
        confirmLabel={t("apiKeys.revokeConfirm")}
        pending={revoke.isPending}
        onConfirm={() =>
          revoke.mutate(apiKey.id, { onError: (error) => toastProblem(error, t) })
        }
      />
    </>
  );
}

/** Kept, because "what did we switch off, and when" gets asked after a leak. */
function SwitchedOffKeys({ apiKeys }: { apiKeys: ApiKey[] }) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <SettingsCard>
      <div className="divide-y divide-border-subtle">
        <ItemRow
          title={t("apiKeys.revoked")}
          isExpanded={isOpen}
          onOpen={() => setIsOpen(!isOpen)}
        />
        {isOpen &&
          apiKeys.map((apiKey) => (
            <ItemRow
              key={apiKey.id}
              title={apiKey.name}
              detail={<span className="font-mono text-xs">{apiKey.token_prefix}…</span>}
              value={
                <Timestamp
                  at={apiKey.revoked_at}
                  className="font-normal text-muted-foreground"
                />
              }
            />
          ))}
      </div>
    </SettingsCard>
  );
}

export default function ApiKeysPage() {
  const t = useT();
  const { data, isError, isPending, refetch } = useApiKeys();
  const [isCreating, setIsCreating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);

  const live = (data?.keys ?? []).filter((apiKey) => apiKey.revoked_at === null);
  const switchedOff = (data?.keys ?? []).filter((apiKey) => apiKey.revoked_at !== null);
  const cap = data?.cap ?? 0;
  const isAtCap = cap > 0 && live.length >= cap;

  return (
    <SettingsPage title={t("apiKeys.title")} description={t("apiKeys.intro")}>
      {isError ? (
        <LoadError message={t("apiKeys.loadFailed")} onRetry={() => void refetch()} />
      ) : (isPending ? (
        <Skeleton className="h-40 w-full rounded-lg" />
      ) : (
        <div className="space-y-4">
          {newToken && (
            <ShownOnceCard
              title={t("apiKeys.tokenTitle")}
              body={t("apiKeys.tokenBody")}
              secret={newToken}
              copyLabel={t("apiKeys.tokenCopy")}
              copiedLabel={t("apiKeys.tokenCopied")}
              doneLabel={t("apiKeys.tokenDone")}
              onDone={() => setNewToken(null)}
            />
          )}

          {live.length > 0 && (
            <SettingsCard>
              <div className="divide-y divide-border-subtle">
                {live.map((apiKey) => (
                  <KeyRow key={apiKey.id} apiKey={apiKey} />
                ))}
              </div>
            </SettingsCard>
          )}

          {isCreating && (
            <CreateForm
              onCancel={() => setIsCreating(false)}
              onCreated={(token) => {
                setIsCreating(false);
                setNewToken(token);
              }}
            />
          )}
          {!isCreating && live.length === 0 && (
            <SettingsCard>
              <div className="space-y-4">
                <h2 className="text-sm font-medium">{t("apiKeys.empty")}</h2>
                <Button type="button" onClick={() => setIsCreating(true)}>
                  {t("apiKeys.createAction")}
                </Button>
              </div>
            </SettingsCard>
          )}
          {!isCreating && live.length > 0 && (
            <AddAnotherButton
              label={t("apiKeys.createAction")}
              limitMessage={isAtCap ? t("apiKeys.capReached", { count: cap }) : null}
              onClick={() => setIsCreating(true)}
            />
          )}

          {switchedOff.length > 0 && <SwitchedOffKeys apiKeys={switchedOff} />}

          <DeveloperGuideLink />
        </div>
      ))}
    </SettingsPage>
  );
}
