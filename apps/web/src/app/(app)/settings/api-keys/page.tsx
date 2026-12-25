"use client";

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
import { Input } from "@/components/ui/input";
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
 * #243 — API keys. "Last used" is the fact each card leads with, because the
 * question here is whether a key can be switched off safely.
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

function KeyCard({ apiKey }: { apiKey: ApiKey }) {
  const t = useT();
  const revoke = useRevokeApiKey();
  const [isConfirming, setIsConfirming] = useState(false);
  const lastUsed = apiKey.last_used_at && formatTimestamp(apiKey.last_used_at, { t });

  return (
    <SettingsCard>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm font-medium">{apiKey.name}</h2>
          <p className="font-mono text-xs text-muted-foreground">{apiKey.token_prefix}…</p>
          <p className="text-xs text-muted-foreground">
            {lastUsed ? t("apiKeys.lastUsed", { when: lastUsed }) : t("apiKeys.neverUsed")}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => setIsConfirming(true)}
        >
          {t("apiKeys.revokeAction")}
        </Button>
      </div>

      <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
        {apiKey.scopes.map((scope) => (
          <li key={scope}>{t(apiKeyScopeLabelKey(scope) as MessageKey)}</li>
        ))}
      </ul>

      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={t("apiKeys.revokeTitle")}
        description={
          <>
            {t("apiKeys.revokeBody")}
            {lastUsed ? ` ${t("apiKeys.revokeUsedWarning", { when: lastUsed })}` : ""}
          </>
        }
        cancelLabel={t("apiKeys.keepIt")}
        confirmLabel={t("apiKeys.revokeConfirm")}
        onConfirm={() => {
          revoke.mutate(apiKey.id, { onError: (error) => toastProblem(error, t) });
          setIsConfirming(false);
        }}
      />
    </SettingsCard>
  );
}

/** Kept, because "what did we switch off, and when" gets asked after a leak. */
function SwitchedOffKeys({ apiKeys }: { apiKeys: ApiKey[] }) {
  const t = useT();
  return (
    <SettingsCard>
      <h2 className="text-sm font-medium">{t("apiKeys.revoked")}</h2>
      <ul className="mt-2 divide-y divide-border-subtle">
        {apiKeys.map((apiKey) => (
          <li key={apiKey.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
            <div className="min-w-0">
              <p>{apiKey.name}</p>
              <p className="font-mono text-xs text-muted-foreground">{apiKey.token_prefix}…</p>
            </div>
            <Timestamp
              at={apiKey.revoked_at}
              className="shrink-0 text-xs text-muted-foreground"
            />
          </li>
        ))}
      </ul>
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

          {live.map((apiKey) => (
            <KeyCard key={apiKey.id} apiKey={apiKey} />
          ))}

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
