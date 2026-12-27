"use client";

import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { useAskMoneyBack } from "@/lib/api/billing";
import { ApiError } from "@/lib/api/error";
import type { MoneyBack } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format/time";

/** The 30-day guarantee, where the plan is cancelled. Below that card, so leaving never moves. */
export function MoneyBackCard({ moneyBack }: { moneyBack: MoneyBack }) {
  const t = useT();
  const ask = useAskMoneyBack();
  const [confirming, setConfirming] = useState(false);

  if (moneyBack.asked_at !== null) {
    return (
      <SettingsCard id="money-back" title={t("settings.moneyBackTitle")}>
        <p className="text-sm">
          {t("settings.moneyBackAsked", { date: formatCalendarDate(moneyBack.asked_at, t.locale) })}
        </p>
      </SettingsCard>
    );
  }

  return (
    <SettingsCard id="money-back" title={t("settings.moneyBackTitle")}>
      <div className="space-y-3">
        <p className="text-sm">
          {t("settings.moneyBackOffer", { date: formatCalendarDate(moneyBack.until, t.locale) })}
        </p>
        <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
          {t("settings.moneyBackAction")}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("settings.moneyBackConfirmTitle")}
        description={t("settings.moneyBackConfirmBody")}
        confirmLabel={t("settings.moneyBackAction")}
        cancelLabel={t("thread.notNow")}
        pendingLabel={t("settings.moneyBackAsking")}
        pending={ask.isPending}
        tone="default"
        onConfirm={() =>
          ask.mutate(undefined, {
            onSuccess: () => setConfirming(false),
            onError: (cause) =>
              toast.error(cause instanceof ApiError ? cause.message : t("settings.moneyBackFailed")),
          })
        }
      />
    </SettingsCard>
  );
}
