"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useExportContactHistory } from "@/lib/api/exports";

/**
 * #304: one customer's messages as a document, for a dispute or an insurance
 * claim. The dates only narrow it, so empty means everything. The owner is
 * told an export was taken, and the dialog says so before it happens.
 */
export function ExportHistoryDialog({
  contactId,
  open,
  onOpenChange,
}: {
  contactId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const request = useExportContactHistory(contactId);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  async function submit() {
    try {
      const result = await request.mutateAsync({
        // The last day runs to its end, so "the 1st to the 31st" has the 31st in it.
        from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
        to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
      });
      onOpenChange(false);
      toast.success(
        t(
          result.already_building
            ? "contacts.exportAlreadyBuilding"
            : "contacts.exportBuilding",
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : t("contacts.exportStartFailed"),
      );
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("contacts.exportHistoryAction")}
      description={t("contacts.exportHistoryNote")}
      confirmLabel={t("contacts.exportStart")}
      pending={request.isPending}
      onConfirm={() => void submit()}
      tone="default"
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="export-from">{t("contacts.exportFrom")}</Label>
          <Input
            id="export-from"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="export-to">{t("contacts.exportTo")}</Label>
          <Input
            id="export-to"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
      </div>
    </ConfirmDialog>
  );
}
