"use client";

import { useState } from "react";
import { toast } from "sonner";

import { dayKey, shiftDay } from "@/components/tasks/day-keys";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n/provider";
import { useCustomerDocument } from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/error";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * One customer's texts, photos and calls as one page, for a dispute or an insurance claim.
 * An export by anybody else is reported to the owner, so the dialog says so first.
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
  const { role } = useActiveCompany();
  const customerDocument = useCustomerDocument(contactId);
  const [period, setPeriod] = useState<"all" | "dates">("all");
  const [from, setFrom] = useState(() => shiftDay(dayKey(new Date()), -30));
  const [to, setTo] = useState(() => dayKey(new Date()));

  async function exportHistory() {
    try {
      const { url } = await customerDocument.mutateAsync(period === "all" ? {} : { from, to });
      window.location.assign(url);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("contacts.exportFailed"));
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("contacts.exportHistoryAction")}
      description={t(role === "owner" ? "contacts.exportHistoryNote" : "contacts.exportHistoryNoteOwnerTold")}
      confirmLabel={t("contacts.exportStart")}
      confirmDisabled={period === "dates" && !(from && to)}
      pending={customerDocument.isPending}
      onConfirm={() => void exportHistory()}
      tone="default"
    >
      <SegmentedControl
        ariaLabel={t("contacts.exportPeriod")}
        value={period}
        onChange={setPeriod}
        fill
        options={[
          { value: "all", label: t("contacts.exportAll") },
          { value: "dates", label: t("contacts.exportDates") },
        ]}
      />
      {period === "dates" && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="export-from">{t("contacts.exportFrom")}</Label>
            <Input
              id="export-from"
              type="date"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="export-to">{t("contacts.exportTo")}</Label>
            <Input
              id="export-to"
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
        </div>
      )}
    </ConfirmDialog>
  );
}
