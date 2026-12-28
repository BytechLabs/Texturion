"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useTakeBackNumber } from "@/lib/api/numbers";
import type { PhoneNumberSummary } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";
import { formatCalendarDate } from "@/lib/format/time";

/** A released number that the owner can still take back. */
export function KeptNumberRow({ number, until }: { number: PhoneNumberSummary; until: string }) {
  const t = useT();
  const takeBack = useTakeBackNumber();
  const [isOpen, setIsOpen] = useState(false);
  const display = formatPhone(number.number_e164 ?? "");

  return (
    <>
      <ItemRow
        title={<span className="tabular-nums text-muted-foreground">{display}</span>}
        detail={t("settingsMore.releasedUntil", { date: formatCalendarDate(until, t.locale) })}
        onOpen={() => {
          takeBack.reset();
          setIsOpen(true);
        }}
      />
      <ConfirmDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        tone="default"
        title={t("settingsMore.takeBackTitle", { number: display })}
        description={t(number.comes_back_on_hold ? "settingsMore.takeBackBodyOnHold" : "settingsMore.takeBackBody")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("settingsMore.takeBackConfirm")}
        pendingLabel={t("settingsMore.takeBackPending")}
        pending={takeBack.isPending}
        onConfirm={() =>
          takeBack.mutate(number.id, {
            onSuccess: ({ status }) => {
              setIsOpen(false);
              toast.success(
                t(status === "active" ? "settingsMore.takeBackDone" : "settingsMore.takeBackDoneOnHold", {
                  number: display,
                }),
              );
            },
          })
        }
      >
        {takeBack.error && (
          <p role="alert" className="text-sm text-destructive">
            {takeBack.error instanceof ApiError
              ? takeBack.error.message
              : t("settingsMore.takeBackFailed")}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
