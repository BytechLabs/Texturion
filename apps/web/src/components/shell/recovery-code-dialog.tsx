"use client";

import { useState } from "react";

import { InsteadLink } from "@/components/ownership/handover-confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { useRecoverWithCode } from "@/lib/api/mfa";

/** For somebody asked for an authenticator they no longer have. Turns two-factor off. */
export function RecoveryCodeDialog({
  back,
  onRecovered,
  onBack,
  onCancel,
}: {
  /** What the link back to the question says. */
  back: MessageKey;
  onRecovered: () => void;
  onBack: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const recover = useRecoverWithCode();
  const [code, setCode] = useState("");

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-sm" asksForProof>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            recover.mutate(code.trim(), { onSuccess: onRecovered });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("onboarding.mfaRecoveryTitle")}</DialogTitle>
            <DialogDescription>{t("onboarding.mfaRecoveryBody")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="recovery-code">{t("onboarding.mfaRecoveryAria")}</Label>
            <Input
              id="recovery-code"
              autoComplete="off"
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- They just asked for this field.
              autoFocus
              maxLength={20}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                recover.reset();
              }}
              aria-invalid={recover.isError}
            />
            {recover.isError && (
              <p role="alert" className="text-sm text-destructive">{t(refusalKey(recover.error))}</p>
            )}
            <InsteadLink onClick={onBack} disabled={recover.isPending}>
              {t(back)}
            </InsteadLink>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!code.trim() || recover.isPending}>
              {t(recover.isPending ? "onboarding.checking" : "onboarding.mfaUseThisCode")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function refusalKey(error: unknown) {
  if (!(error instanceof ApiError)) return "onboarding.mfaNetwork";
  return error.code === "rate_limited" ? "onboarding.mfaRateLimited" : "onboarding.mfaCodeInvalid";
}
