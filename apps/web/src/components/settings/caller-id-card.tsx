"use client";

import { useState } from "react";
import type { SubmitEvent } from "react";
import { toast } from "sonner";

import { customMessage } from "@/components/settings/auto-message-field";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";

/** The carrier's limit on a caller ID name. */
const NAME_MAX_CHARS = 15;
const NAME_PATTERN = /^[A-Za-z0-9 ]+$/;

/** Carriers never say when a new name is live; it usually takes one to three days. */
const NAME_ROLLOUT_MS = 3 * 24 * 60 * 60 * 1000;

function isRollingOut(submittedAt: string | null): boolean {
  return submittedAt !== null && Date.now() - Date.parse(submittedAt) < NAME_ROLLOUT_MS;
}

/** Mirrors the server's company-name sanitizer (telnyx/voice.ts). */
function callerIdFromCompanyName(name: string): string {
  return name
    .replaceAll(/[^A-Za-z0-9 ]+/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX_CHARS)
    .trim();
}

/** #193: the name customers see when the business calls, and the lookup of who is calling. */
export function CallerIdCard({
  company,
  canEdit,
}: {
  company: CompanyView;
  canEdit: boolean;
}) {
  const t = useT();
  const update = useUpdateCompany();
  /** Null while the name is not being edited. */
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function save(patch: Parameters<typeof update.mutate>[0], onSaved?: () => void) {
    setError(null);
    update.mutate(patch, {
      onSuccess: onSaved,
      onError: (cause) =>
        setError(cause instanceof ApiError ? cause.message : t("appShell.saveFailed")),
    });
  }

  function saveName(event: SubmitEvent) {
    event.preventDefault();
    const name = customMessage(draft ?? "", callerIdFromCompanyName(company.name));
    if (name !== null && !NAME_PATTERN.test(name)) {
      setError(t("appShell.cnamInvalid"));
      return;
    }
    if (name === company.cnam_display_name) {
      closeEditor();
      return;
    }
    save({ cnam_display_name: name }, () => {
      closeEditor();
      toast.success(t("appShell.cnamSubmitted"));
    });
  }

  function closeEditor() {
    setDraft(null);
    setError(null);
  }

  return (
    <SettingsCard id="caller-id" title={t("appShell.cnamTitle")}>
      <div className="space-y-5">
        {draft === null ? (
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium">{t("appShell.cnamOutboundHeading")}</p>
              <p className="truncate text-sm text-muted-foreground">
                {company.caller_id_effective ?? t("appShell.cnamNoDisplayName")}
              </p>
              {isRollingOut(company.cnam_submitted_at) && (
                <p className="text-xs text-muted-foreground">{t("appShell.cnamPendingNotice")}</p>
              )}
            </div>
            {canEdit && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDraft(company.caller_id_effective ?? "")}
              >
                {t("appShell.cnamChange")}
              </Button>
            )}
          </div>
        ) : (
          <form className="space-y-2" onSubmit={saveName}>
            <Label htmlFor="cnam-name" className="text-sm font-medium">
              {t("appShell.cnamOutboundHeading")}
            </Label>
            <Input
              id="cnam-name"
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- The Change button opens this field.
              autoFocus
              value={draft}
              disabled={update.isPending}
              maxLength={NAME_MAX_CHARS}
              onChange={(event) => setDraft(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("appShell.cnamNewNameHint")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={update.isPending}>
                {update.isPending ? t("common.saving") : t("common.save")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={update.isPending}
                onClick={closeEditor}
              >
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        )}

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="cnam-lookup" className="text-sm font-medium">
              {t("appShell.cnamLookupLabel")}
            </Label>
            <p className="text-sm text-muted-foreground">{t("appShell.cnamLookupBody")}</p>
          </div>
          <Switch
            id="cnam-lookup"
            checked={company.caller_id_lookup}
            disabled={!canEdit || update.isPending}
            onCheckedChange={(next) => save({ caller_id_lookup: next })}
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!canEdit && (
          <p className="text-xs text-muted-foreground">{t("appShell.cnamOwnersOnly")}</p>
        )}
      </div>
    </SettingsCard>
  );
}
