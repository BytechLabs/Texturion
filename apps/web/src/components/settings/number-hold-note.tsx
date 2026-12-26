"use client";

import type { NumberHoldState } from "@/components/settings/number-hold";
import { useT } from "@/i18n/provider";

/**
 * #523: why a number is on hold, in two short sentences. No cause is named when the
 * server couldn't be asked: guessing once sent people to fix a card that worked. Somebody
 * who can't change billing reads who can instead.
 */
export function NumberHoldNote({
  hold,
  canManageBilling,
}: {
  hold: NumberHoldState | null | undefined;
  canManageBilling: boolean;
}) {
  const t = useT();
  const stillGets = t("settingsMore.numberHoldStillGets");
  let sentences = [stillGets];
  if (!canManageBilling) {
    sentences = [stillGets, t("settingsMore.numberHoldAskOwner")];
  } else if (hold?.kind === "over_allowance") {
    sentences = [t("settingsMore.numberHoldAllowance"), stillGets];
  } else if (hold?.kind === "subscription_inactive") {
    sentences = [
      t(hold.isCanceled ? "settingsMore.numberHoldCanceled" : "settingsMore.numberHoldPastDue"),
      stillGets,
    ];
  }
  return <p className="text-sm text-muted-foreground">{sentences.join(" ")}</p>;
}
