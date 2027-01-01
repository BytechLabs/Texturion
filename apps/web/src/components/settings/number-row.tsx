"use client";

import { formatMoney, roleHasCapability } from "@loonext/shared";
import { Pause } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionNeededBadge } from "@/components/settings/warn-badge";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { ReinstateDialog } from "@/components/settings/held-numbers-card";
import { NumberAccessDialog } from "@/components/settings/number-access-dialog";
import { NumberHoursDialog } from "@/components/settings/number-hours-dialog";
import { NumberIdentityDialog } from "@/components/settings/number-identity-dialog";
import { NumberHealthNotice } from "@/components/settings/number-health-notice";
import type { NumberHoldState } from "@/components/settings/number-hold";
import { NumberHoldNote } from "@/components/settings/number-hold-note";
import { NumberSourceDialog, NumberSourceRow } from "@/components/settings/number-source";
import { mayReleaseNumber } from "@/components/settings/release-number";
import { ReleaseNumberDialog } from "@/components/settings/release-number-dialog";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import type { PhoneNumberSummary } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";

import { provisioningWaitCopy } from "@/components/registration/copy";
import { useNow } from "@/lib/use-now";

import { ChooseNumberDialog } from "./choose-number-dialog";
import { ringCeilingLine } from "./ring-ceiling";

/** A failed purchase the automatic retries can't finish, so somebody picks another number. */
export function needsNumberChoice(n: PhoneNumberSummary): boolean {
  return (
    n.status === "provision_failed" &&
    (n.failure_reason === "no_inventory" || (n.provision_attempts ?? 0) >= 5)
  );
}

/** Honest, reason-driven copy for a provision_failed number. */
function failedCopy(n: PhoneNumberSummary, t: Translate): string {
  if (!needsNumberChoice(n)) {
    return t("settingsMore.numberSetupSlow");
  }
  if (n.failure_reason === "timeout") {
    // A Telnyx order that stalled — nothing broke, and the paid slot is intact.
    return t("settingsMore.numberSetupStalled");
  }
  if (n.failure_reason === "no_inventory" && n.requested_area_code) {
    return t("settingsMore.numberAreaCodeEmpty", {
      code: n.requested_area_code,
    });
  }
  return t("settingsMore.numberSetupFailed");
}

/** Says something only when the number isn't simply working. */
function StatusBadge({ number }: { number: PhoneNumberSummary }) {
  const t = useT();
  if (number.status === "suspended") {
    return (
      <Badge variant="secondary">
        <Pause strokeWidth={1.75} aria-hidden />
        {t("settingsMore.numberStatusOnHold")}
      </Badge>
    );
  }
  if (needsNumberChoice(number)) {
    // An order that stalled is not a failure: nothing broke, a number is waiting to be picked.
    return number.failure_reason === "timeout" ? (
      <ActionNeededBadge />
    ) : (
      <Badge variant="outline" className="border-destructive text-foreground">
        {t("settingsMore.numberStatusSetupFailed")}
      </Badge>
    );
  }
  return number.status === "active" ? null : (
    <Badge variant="secondary">{t("settingsMore.numberStatusSettingUp")}</Badge>
  );
}

type Panel =
  | "menu"
  | "access"
  | "identity"
  | "hours"
  | "source"
  | "bringBack"
  | "release"
  | "choose";

/** One number the workspace has. Pressing it opens what can be done with it. */
export function NumberRow({
  number,
  hold,
  subscriptionActive = false,
  offersOwnSettings,
  isOnlyNumber = false,
}: {
  number: PhoneNumberSummary;
  /** Why this number is suspended, when the caller was able to find out. */
  hold?: NumberHoldState | null;
  /**
   * Half of the release rule, see `mayReleaseNumber`. False unless the caller
   * says so, so a held number isn't offered a release it should not have.
   */
  subscriptionActive?: boolean;
  /**
   * Whether to offer this number's own greeting, hours and replies. With one
   * number they are the workspace's settings a second time.
   */
  offersOwnSettings: boolean;
  /** Every customer comes through the only number, so it isn't asked where they come from. */
  isOnlyNumber?: boolean;
}) {
  const t = useT();
  const { role } = useActiveCompany();
  const [panel, setPanel] = useState<Panel | null>(null);
  const now = useNow();
  const canManage = roleHasCapability(role, "numbers.manage");
  // Who may use it, how it answers and when it is open all describe a number
  // that is answering.
  const canConfigure = canManage && number.status === "active";
  const canChooseSource =
    roleHasCapability(role, "settings.manage") && number.status === "active";
  const canManageBilling = roleHasCapability(role, "billing.manage");
  const allowanceHold = hold?.kind === "over_allowance" && canManageBilling ? hold : null;
  const buyBackPrice = allowanceHold?.buyBack
    ? formatMoney(allowanceHold.buyBack.cents, allowanceHold.buyBack.currency, undefined, t.locale)
    : null;
  // One key until the number is back, so a retry after a lost answer isn't a second charge.
  const buyBackKey = useRef<string | null>(null);
  const canRelease =
    roleHasCapability(role, "workspace.own") &&
    mayReleaseNumber(number.status, number.number_e164, subscriptionActive);
  // #722: the server says whether this number may be remediated; an older one
  // falls back to the status and the role check.
  const canChoose =
    number.allowed_actions?.includes("remediate") ??
    (canManage && number.status === "provision_failed");

  let detail: string | null = null;
  if (number.status === "provisioning") {
    detail = provisioningWaitCopy(number.created_at, now, t);
  } else if (number.status === "provision_failed") {
    detail = failedCopy(number, t);
  } else if (number.status === "active" && number.health) {
    detail = t("settingsMore.numberHealthTitle");
  }

  let onOpen;
  if (canChoose) {
    onOpen = () => setPanel("choose");
  } else if (number.number_e164) {
    onOpen = () => setPanel("menu");
  }
  // One dialog at a time: opening the next one closes this one.
  const dialog = (which: Panel) => ({
    open: panel === which,
    onOpenChange: (open: boolean) => setPanel(open ? which : null),
  });
  const ringLimit = ringCeilingLine(number, t);

  return (
    <>
      <ItemRow
        title={
          <span className="tabular-nums">
            {number.number_e164
              ? formatPhone(number.number_e164)
              : t("settingsMore.numberAreaCode", {
                  code: number.requested_area_code ?? "–",
                })}
          </span>
        }
        detail={detail}
        state={<StatusBadge number={number} />}
        onOpen={onOpen}
      />
      {canChoose && <ChooseNumberDialog number={number} {...dialog("choose")} />}
      {number.number_e164 && (
        <Dialog {...dialog("menu")}>
          <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>
                <CopyablePhoneNumber
                  number={number.number_e164}
                  label={formatPhone(number.number_e164)}
                />
              </DialogTitle>
            </DialogHeader>
            {number.status === "active" && number.health && (
              <NumberHealthNotice health={number.health} />
            )}
            {number.status === "suspended" && (
              <NumberHoldNote hold={hold} canManageBilling={canManageBilling} />
            )}
            {ringLimit !== null && (
              <p className="text-sm text-muted-foreground">{ringLimit}</p>
            )}
            {number.status === "active" && number.source === "hosted" && (
              <p className="text-sm text-muted-foreground">
                {t("settingsMore.addNumberLandlineNote")}
              </p>
            )}
            {number.status === "suspended" &&
              canManageBilling &&
              (buyBackPrice === null ? (
                <Button asChild>
                  <Link href={allowanceHold ? "/settings/billing#held-numbers" : "/settings/billing"}>
                    {t("settingsMore.numberHoldSeeHow")}
                  </Link>
                </Button>
              ) : (
                <Button onClick={() => setPanel("bringBack")}>
                  {t("settings.heldBringBack", { price: buyBackPrice })}
                </Button>
              ))}
            {(canConfigure || canRelease) && (
              <div className="divide-y divide-border-subtle">
                {buyBackPrice !== null && allowanceHold?.canUpgrade && (
                  <ItemRow title={t("settings.planUpgradeAction")} href="/settings/billing" />
                )}
                {canConfigure && (
                  <ItemRow
                    title={t("settingsMore.numberWhoCanUseAction")}
                    onOpen={() => setPanel("access")}
                  />
                )}
                {canConfigure && offersOwnSettings && (
                  <>
                    <ItemRow
                      title={t("settingsMore.numberHowItAnswersAction")}
                      onOpen={() => setPanel("identity")}
                    />
                    <ItemRow
                      title={t("settingsMore.numberWhenOpenAction")}
                      onOpen={() => setPanel("hours")}
                    />
                  </>
                )}
                {canChooseSource && (
                  <NumberSourceRow
                    numberId={number.id}
                    isOnlyNumber={isOnlyNumber}
                    onOpen={() => setPanel("source")}
                  />
                )}
                {canRelease && (
                  <ItemRow
                    title={t("settingsMore.numberReleaseAction")}
                    onOpen={() => setPanel("release")}
                  />
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
      {canConfigure && number.number_e164 && (
        <>
          <NumberAccessDialog
            numberId={number.id}
            number={number.number_e164}
            {...dialog("access")}
          />
          <NumberIdentityDialog
            numberId={number.id}
            number={number.number_e164}
            {...dialog("identity")}
          />
          <NumberHoursDialog numberId={number.id} {...dialog("hours")} />
        </>
      )}
      {canChooseSource && <NumberSourceDialog numberId={number.id} {...dialog("source")} />}
      {buyBackPrice !== null && (
        <ReinstateDialog
          number={number}
          priceLabel={buyBackPrice}
          idempotencyKey={() => (buyBackKey.current ??= crypto.randomUUID())}
          onDone={() => {
            buyBackKey.current = null;
          }}
          {...dialog("bringBack")}
        />
      )}
      {canRelease && (
        <ReleaseNumberDialog
          number={number}
          /* A held number's confirmation would promise a free replacement it
             cannot deliver without this. */
          hold={hold}
          {...dialog("release")}
        />
      )}
    </>
  );
}
