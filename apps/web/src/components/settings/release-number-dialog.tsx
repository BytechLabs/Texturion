"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { NumberHoldState } from "@/components/settings/number-hold";
import { releaseNumberBody } from "@/components/settings/release-number";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useReleaseNumber } from "@/lib/api/numbers";
import { useActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import type { PhoneNumberSummary } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";

/** Typed-confirmation release (G8): the owner types the number to confirm. */
export function ReleaseNumberDialog({
  number,
  hold,
  open,
  onOpenChange,
}: {
  number: PhoneNumberSummary;
  /**
   * #523: whether this number is on hold, and why — because the paragraph below
   * is FALSE under a hold. See `releaseNumberBody`. Told rather than re-derived
   * here: the words and the control that opens them have to be about the same
   * state, and the one thing worse than no Release button on a held number is
   * one whose confirmation describes a different number.
   */
  hold?: NumberHoldState | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const release = useReleaseNumber();
  // #537 audit: permanent, and whoever holds this number next receives the texts
  // this business's customers send it. Typing the number guards against a slip; it
  // is no guard at all against somebody who is not the owner.
  const gate = useActionConfirmation();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  // A landline stays with its own carrier: releasing it only takes texting off.
  const words =
    number.source === "hosted"
      ? ({
          title: "settingsMore.hostedRemoveTitle",
          body: t("settingsMore.hostedRemoveBody"),
          keep: "settingsMore.hostedKeepTexting",
          confirm: "settingsMore.hostedRemoveTexting",
          done: "settingsMore.hostedTextingRemoved",
        } as const)
      : ({
          title: "settingsMore.releaseTitle",
          body: releaseNumberBody(hold, t),
          keep: "settingsMore.releaseKeep",
          confirm: "settingsMore.releaseConfirm",
          done: "settingsMore.releaseDone",
        } as const);

  /** One attempt. The number is closed over, so a retry releases the same one. */
  function attempt(code?: string) {
    setError(null);
    release.mutate(
      { numberId: number.id, code },
      {
        onSuccess: () => {
          gate.handleDismiss();
          close(false);
          toast.success(t(words.done, { number: display }));
        },
        onError: (cause) => {
          if (gate.demanded(cause, "release_number", (digits) => attempt(digits))) {
            return;
          }
          gate.handleDismiss();
          setError(
            cause instanceof ApiError
              ? cause.message
              : t("settingsMore.releaseFailed"),
          );
        },
      },
    );
  }

  const display = number.number_e164 ? formatPhone(number.number_e164) : "";
  const expectedDigits = (number.number_e164 ?? "").replaceAll(/\D/g, "");
  const typedDigits = typed.replaceAll(/\D/g, "");
  const matches =
    expectedDigits !== "" &&
    (typedDigits === expectedDigits || `1${typedDigits}` === expectedDigits);

  function close(next: boolean) {
    if (!next) {
      setTyped("");
      setError(null);
    }
    onOpenChange(next);
  }

  return (
    <>
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      title={t(words.title, { number: display })}
      description={words.body}
      cancelLabel={t(words.keep)}
      confirmLabel={t(words.confirm)}
      pendingLabel={t("settingsMore.releasing")}
      pending={release.isPending}
      confirmDisabled={!matches}
      onConfirm={() => attempt()}
    >
      <div className="space-y-1.5">
        <Label htmlFor="release-confirm">
          {t("settingsMore.releaseTypeToConfirm", { number: display })}
        </Label>
        <Input
          id="release-confirm"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={display}
          autoComplete="off"
          inputMode="tel"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>

    {/* #537 audit: the proof the server asks for before the number is gone for
        good. A sibling rather than a child, so it stacks over this dialog and
        outlives it — a Radix root expects triggers and portals as children. */}
    <HandoverConfirmDialog
      kind={gate.kind}
      pending={release.isPending || gate.requesting}
      rejected={gate.rejected}
      onConfirm={gate.handleConfirm}
      onResend={gate.handleResend}
      onCancel={gate.handleDismiss}
    />
    </>
  );
}
