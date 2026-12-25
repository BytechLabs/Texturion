"use client";

import { useState } from "react";
import { toast } from "sonner";

import { isFullNumber, NumberPicker } from "@/components/numbers/number-picker";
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
import { ApiError } from "@/lib/api/error";
import { useProvisionNumber } from "@/lib/api/numbers";
import type { Country } from "@/lib/api/types";

/**
 * Another number (SPEC §7 POST /v1/numbers/provision): owner/admin picks a
 * SPECIFIC number from the shared NumberPicker before we ever order — the user
 * is given agency to choose their number, never auto-assigned a random one
 * (issue #75). A full E.164 pick (US, and any revealed number) is ordered
 * exactly; a masked/CA area-code pick assigns a number in that area code. This
 * mirrors the choose-your-number remediation dialog.
 */
export function ProvisionNumberDialog({
  country,
  monthlyPrice,
  open,
  onOpenChange,
}: {
  country: Country;
  /** What the number adds to the bill, or null when the plan includes it. */
  monthlyPrice: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const provision = useProvisionNumber();
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset(next: boolean) {
    if (!next) {
      setPicked(null);
      setError(null);
    }
    onOpenChange(next);
  }

  function submit() {
    if (!picked) return;
    setError(null);
    provision.mutate(
      isFullNumber(picked)
        ? { chosen_number_e164: picked }
        : { requested_area_code: picked },
      {
        onSuccess: () => {
          reset(false);
          toast.success(t("settingsMore.provisionStarted"));
        },
        onError: (cause) =>
          setError(
            cause instanceof ApiError
              ? cause.message
              : t("settingsMore.provisionFailed"),
          ),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("settingsMore.addNumberNew")}</DialogTitle>
          <DialogDescription>
            {t("settingsMore.provisionDescription")}
          </DialogDescription>
        </DialogHeader>
        <NumberPicker country={country} selected={picked} onSelect={setPicked} />
        {monthlyPrice !== null && (
          <p className="text-sm text-muted-foreground">
            {t("settingsMore.addNumberPaidNote", { price: monthlyPrice })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => reset(false)}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!picked || provision.isPending} onClick={submit}>
            {provision.isPending
              ? t("settingsMore.provisionSettingUp")
              : t("settingsMore.provisionAddAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
