"use client";

import { useState } from "react";
import { toast } from "sonner";

import {
  capabilitiesOf,
  EXPORT_USAGE_ACTION,
  EXPORT_USAGE_NOTE,
  lastCompleteMonth,
  USAGE_EXPORT_CAPABILITY,
} from "@loonext/shared";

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
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useDataExports, useExportUsage } from "@/lib/api/exports";
import type { DataExport } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * #304: this workspace's metered usage for a period, as a file for whoever does
 * the books. `billing.manage` and not `contacts.bulk`: the file holds no
 * customer data, and the bookkeeper only has the first (#315).
 */
export function ExportUsage() {
  const t = useT();
  const { role } = useActiveCompany();
  const [open, setOpen] = useState(false);

  if (!role || !capabilitiesOf(role).includes(USAGE_EXPORT_CAPABILITY)) return null;

  return (
    <div id="usage-export">
      <ItemRow title={t(EXPORT_USAGE_ACTION)} onOpen={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(EXPORT_USAGE_ACTION)}</DialogTitle>
            <DialogDescription>{t(EXPORT_USAGE_NOTE)}</DialogDescription>
          </DialogHeader>
          <ExportUsageForm />
          <UsageExportDownloads />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ExportUsageForm() {
  const t = useT();
  const request = useExportUsage();
  // Year and month rather than a Date: the rule is shared with the phones, and
  // this machine's time zone should not cross that boundary.
  const today = new Date();
  const initial = lastCompleteMonth(today.getFullYear(), today.getMonth() + 1);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);

  async function submit() {
    try {
      const result = await request.mutateAsync({
        // The end of the last day, so "the 1st to the 30th" includes the 30th.
        from: new Date(`${from}T00:00:00`).toISOString(),
        to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
      });
      toast.success(
        result.already_building
          ? t("settings.exportUsageAlready")
          : t("settings.exportUsageStarted"),
      );
    } catch (error) {
      toast.error(
        error instanceof ApiError
          ? error.message
          : t("settings.exportUsageFailed"),
      );
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="usage-export-from">{t("settings.exportUsageFrom")}</Label>
          <Input
            id="usage-export-from"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="usage-export-to">{t("settings.exportUsageTo")}</Label>
          <Input
            id="usage-export-to"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button
          disabled={request.isPending || from === ""}
          onClick={() => void submit()}
        >
          {t("settings.exportUsageStart")}
        </Button>
      </DialogFooter>
    </>
  );
}

function UsageExportDownloads() {
  const { data, isError, refetch } = useDataExports("usage_summary");
  const rows = data?.data.filter((row) => row.kind === "usage_summary") ?? [];

  if (isError && rows.length === 0) {
    return <LoadError variant="inline" onRetry={() => { void refetch(); }} />;
  }
  if (rows.length === 0) return null;

  return (
    <ul className="divide-y divide-border-subtle border-t border-border-subtle">
      {rows.map((row) => <UsageExportDownload key={row.id} row={row} />)}
    </ul>
  );
}

function UsageExportDownload({ row }: { row: DataExport }) {
  const t = useT();
  const canDownload = row.allowed_actions?.includes("download") ?? true;
  let content;
  if (row.status === "pending" || row.status === "running") {
    content = <p>{t("settings.exportUsageBuilding")}</p>;
  } else if (row.status === "failed") {
    content = <p className="text-destructive">{t("settings.exportUsageBuildFailed")}</p>;
  } else if (!canDownload || row.files.length === 0) {
    content = <p>{t("settings.exportUsageExpired")}</p>;
  } else {
    content = (
      <div className="flex flex-wrap gap-2">
        {row.files.map((file) => (
          <Button asChild variant="outline" size="sm" key={file.name}>
            <a href={file.url} download={file.name} aria-describedby={`usage-export-${row.id}`}>
              {file.name}
            </a>
          </Button>
        ))}
      </div>
    );
  }

  return (
    <li className="space-y-2 py-3 text-sm">
      <p id={`usage-export-${row.id}`} className="text-muted-foreground">
        <Timestamp at={row.requested_at} style="long" />
      </p>
      {content}
    </li>
  );
}
