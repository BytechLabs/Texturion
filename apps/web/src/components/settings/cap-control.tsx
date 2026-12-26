"use client";

import { companySettingDefault } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";
import { useId, useState } from "react";
import { toast } from "sonner";

import { CallEffectNote } from "@/components/settings/call-effect-note";
import { SettingChoiceNote } from "@/components/settings/setting-choice-note";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { capSegments, MAX_CAP_MULTIPLIER } from "@/lib/settings/cap-control";
import { ownMoney } from "@/lib/settings/own-money";

/** Below the included messages, sending would pause before the plan is used up. */
const MIN_CAP_MULTIPLIER = 1;
const CAP_STEP = 0.5;

interface CapProps {
  current: number;
  includedMessages: number;
  /** Null when calling has no cap. */
  includedMinutes: number | null;
  /** What a whole extra allowance costs, in cents. Null when the server doesn't say. */
  allowanceCost: number | null;
  currency: BillingCurrency | undefined;
}

/** The spending cap, opened from its row on Usage. */
export function CapDialog({
  open,
  onOpenChange,
  ...cap
}: CapProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <CapForm {...cap} onSaved={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Moving the slider shows where sending would pause and what that could cost. Nothing is saved until
 * "Save cap": this is money.
 */
function CapForm({
  current,
  includedMessages,
  includedMinutes,
  allowanceCost,
  currency,
  onSaved,
}: CapProps & { onSaved: () => void }) {
  const t = useT();
  const update = useUpdateCompany();
  const sliderId = useId();
  const [proposed, setProposed] = useState(current);
  const [error, setError] = useState<string | null>(null);

  const messagesAt = (multiplier: number) =>
    t("settingsMore.usageMessagesCount", {
      count: capSegments(includedMessages, multiplier).toLocaleString(t.locale),
    });

  function save() {
    setError(null);
    update.mutate(
      { overage_cap_multiplier: proposed },
      {
        onSuccess: () => {
          toast.success(
            t("settingsMore.usageCapSaved", {
              count: capSegments(includedMessages, proposed).toLocaleString(t.locale),
            }),
          );
          onSaved();
        },
        onError: (cause) =>
          setError(cause instanceof ApiError ? cause.message : t("settings.capSaveFailed")),
      },
    );
  }

  const fillPercent =
    ((proposed - MIN_CAP_MULTIPLIER) / (MAX_CAP_MULTIPLIER - MIN_CAP_MULTIPLIER)) * 100;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("appShell.usageSpendingCapTitle")}</DialogTitle>
        <DialogDescription>{t("settingsMore.usageCapNote")}</DialogDescription>
      </DialogHeader>

      <div>
        <label htmlFor={sliderId} aria-live="polite">
          <span className="block text-sm text-muted-foreground">
            {t("settingsMore.usagePausesAt")}
          </span>
          <span className="block text-2xl font-semibold tabular-nums">{messagesAt(proposed)}</span>
          {includedMinutes !== null && (
            <span className="mt-1 block text-sm text-muted-foreground">
              {t("settingsMore.usageCallsPauseAt", {
                count: capSegments(includedMinutes, proposed).toLocaleString(t.locale),
              })}
            </span>
          )}
        </label>

        <input
          id={sliderId}
          type="range"
          min={MIN_CAP_MULTIPLIER}
          max={MAX_CAP_MULTIPLIER}
          step={CAP_STEP}
          value={proposed}
          onChange={(event) => setProposed(Number(event.target.value))}
          disabled={update.isPending}
          aria-valuetext={messagesAt(proposed)}
          style={{ "--cap-fill": `${fillPercent}%` } as React.CSSProperties}
          className="cap-slider mt-4"
        />
        <div className="flex justify-between text-xs tabular-nums text-muted-foreground" aria-hidden>
          <span>{capSegments(includedMessages, MIN_CAP_MULTIPLIER).toLocaleString(t.locale)}</span>
          <span>{capSegments(includedMessages, MAX_CAP_MULTIPLIER).toLocaleString(t.locale)}</span>
        </div>

        {allowanceCost !== null && (
          <p className="mt-3 text-sm tabular-nums">
            {t("settingsMore.usageCapMostExtra", {
              amount: ownMoney(allowanceCost * (proposed - 1), currency, t.locale),
            })}
          </p>
        )}
        <SettingChoiceNote
          settingKey="overage_cap_multiplier"
          defaultLabel={messagesAt(companySettingDefault("overage_cap_multiplier"))}
        />
        <CallEffectNote reason="over_cap" />
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>

      <DialogFooter>
        <Button disabled={update.isPending || proposed === current} onClick={save}>
          {update.isPending ? t("common.saving") : t("settings.capSave")}
        </Button>
      </DialogFooter>
    </>
  );
}
