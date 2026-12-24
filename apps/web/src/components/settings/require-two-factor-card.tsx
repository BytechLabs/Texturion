"use client";

import { SimpleSelect } from "@/components/ui/simple-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useSetWorkspaceMfa } from "@/lib/api/mfa";
import { useActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { formatAbsoluteDateTime, formatCalendarDate } from "@/lib/format/time";

/**
 * #314 — the owner requires a second factor for the whole crew.
 *
 * The grace window is the entire safety of this control, so it is chosen
 * BEFORE the switch flips rather than tucked in afterwards: enforcement that
 * starts the instant somebody toggles a setting is how a security feature
 * becomes a crew standing in a customer's kitchen unable to open the app.
 *
 * Once set, the deadline never moves: the server refuses to extend it on a
 * later save, so an owner who tells their crew "you have until the 12th" is right.
 */
export function RequireTwoFactorCard({
  required,
  graceUntil,
  ownerHasIt,
  progress,
}: {
  required: boolean;
  graceUntil: string | null;
  ownerHasIt: boolean;
  progress?: { enrolled: number; total: number } | null;
}) {
  const t = useT();
  const setMfa = useSetWorkspaceMfa();
  // #537 audit: turning this OFF lowers the whole crew's protection in one silent
  // save, which is the first move somebody makes with a session they stole. Turning
  // it ON asks for nothing — friction belongs on the door that opens.
  const gate = useActionConfirmation();
  const [confirming, setConfirming] = useState(false);
  const [graceDays, setGraceDays] = useState("14");

  const isWaiting = graceUntil !== null && Date.parse(graceUntil) > Date.now();
  const whenItStarts = isWaiting
    ? t("settingsMore.mfaRequiredFrom", { when: formatCalendarDate(graceUntil, t.locale) })
    : t("settingsMore.mfaInForce");
  const teamProgress = progress ? ` ${t("settingsMore.mfaTeamProgress", progress)}` : "";

  function apply(nextRequired: boolean, code?: string) {
    setMfa.mutate(
      nextRequired
        ? { required: true, graceDays: Number(graceDays) }
        : { required: false, code },
      {
        onSuccess: (result) => {
          gate.handleDismiss();
          setConfirming(false);
          toast.success(
            nextRequired
              ? (result.grace_until
                ? t("settingsMore.mfaOnWithDeadline", {
                    when: formatAbsoluteDateTime(result.grace_until, undefined, t.locale),
                  })
                : t("settingsMore.mfaOn"))
              : t("settingsMore.mfaOff"),
          );
        },
        onError: (error) => {
          if (
            gate.demanded(error, "relax_mfa", (digits) =>
              apply(nextRequired, digits),
            )
          ) {
            return;
          }
          gate.handleDismiss();
          toast.error(
            error instanceof ApiError
              ? error.message
              : t("settingsMore.saveThatFailedRetry"),
          );
        },
      },
    );
  }

  return (
    <SettingsCard id="require-two-factor"
      title={t("settingsMore.mfaTitle")}
    >
      <div className="flex items-center justify-between gap-4">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {required ? whenItStarts + teamProgress : t("settingsMore.mfaOffBody")}
        </p>
        <Switch
          className="tap-target"
          checked={required}
          disabled={setMfa.isPending}
          aria-label={t("settingsMore.mfaTitle")}
          onCheckedChange={(next) => {
            if (next) setConfirming(true);
            else apply(false);
          }}
        />
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="default"
        title={t("settingsMore.mfaConfirmTitle")}
        description={t("settingsMore.mfaConfirmBody")}
        confirmLabel={t("settingsMore.mfaRequireIt")}
        pending={setMfa.isPending}
        onConfirm={() => apply(true)}
      >
        <div className="space-y-1.5">
          <span className="text-sm font-medium">
            {t("settingsMore.mfaGraceLabel")}
          </span>
          <SimpleSelect
            className="w-full sm:w-56"
            value={graceDays}
            onValueChange={setGraceDays}
            // Two weeks by default: long enough to catch somebody on holiday, short
            // enough to still mean something.
            options={[
              { value: "7", label: t("settingsMore.mfaGrace7") },
              { value: "14", label: t("settingsMore.mfaGrace14") },
              { value: "30", label: t("settingsMore.mfaGrace30") },
              { value: "0", label: t("settingsMore.mfaGrace0") },
            ]}
          />
          {graceDays === "0" && (
            <p className="text-sm text-amber-600 dark:text-amber-500">
              {t("settingsMore.mfaGrace0Warning")}
              {ownerHasIt ? null : ` ${t("settingsMore.mfaGrace0You")}`}
            </p>
          )}
        </div>
      </ConfirmDialog>

      {/* #537 audit: the proof the server asks for before this comes off. Never
          reached on the way on — that call is not gated. */}
      <HandoverConfirmDialog
        kind={gate.kind}
        pending={setMfa.isPending || gate.requesting}
        rejected={gate.rejected}
        onConfirm={gate.handleConfirm}
        onResend={gate.handleResend}
        onCancel={gate.handleDismiss}
      />
    </SettingsCard>
  );
}
