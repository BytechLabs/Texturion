"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { formatBytes } from "@/components/thread/gallery-grouping";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { isBuilding, useDataExports, useExportLinks, useRequestDataExport } from "@/lib/api/exports";
import type { DataExport } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format/time";
import { cn } from "@/lib/utils";

/** Below this a size tells nobody anything, and the spreadsheets are not counted in it. */
const SIZE_WORTH_SAYING = 1_000_000;

/**
 * Taking a copy of the whole workspace, as one zip file. The row says where it stands,
 * and opens what can be done about it.
 */
export function ExportDataCard() {
  const t = useT();
  const latest = useDataExports("workspace").data?.data[0];
  const [open, setOpen] = useState(false);
  const isMaking = latest !== undefined && isBuilding(latest);

  return (
    <div id="export-data">
      <ItemRow
        title={t("settings.exportDataTitle")}
        detail={latest && <Standing latest={latest} />}
        onOpen={isMaking ? undefined : () => setOpen(true)}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <ExportDialog latest={latest} onStarted={() => setOpen(false)} />
      </Dialog>
    </div>
  );
}

/** Nothing for an export that has been deleted since: there is only a new one to make. */
function Standing({ latest }: { latest: DataExport }) {
  const t = useT();
  if (isBuilding(latest)) return <span role="status">{t("settings.exportDataBuilding")}</span>;
  if (latest.status === "failed") {
    return <span className="text-destructive">{t("settings.exportDataFailed")}</span>;
  }
  if (latest.files.length === 0 || !latest.completed_at || !latest.expires_at) return null;
  return t("settings.exportDataKept", {
    made: formatCalendarDate(latest.completed_at, t.locale),
    deleted: formatCalendarDate(latest.expires_at, t.locale),
  });
}

function ExportDialog({
  latest,
  onStarted,
}: {
  latest: DataExport | undefined;
  onStarted: () => void;
}) {
  const t = useT();
  const request = useRequestDataExport();
  const links = useExportLinks();
  const files = latest?.files ?? [];
  const hasFiles = files.length > 0;

  function start() {
    request.mutate(undefined, {
      onSuccess: onStarted,
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("settings.exportDataStartFailed")),
    });
  }

  function download(id: string, index: number) {
    links.mutate(id, {
      onSuccess: ({ files: linked }) => {
        const url = linked[index]?.url;
        if (url) window.location.assign(url);
        else toast.error(t("tasks.exportDownloadFailed"));
      },
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("tasks.exportDownloadFailed")),
    });
  }

  return (
    <DialogContent className="sm:max-w-md" {...(hasFiles && { "aria-describedby": undefined })}>
      <DialogHeader>
        <DialogTitle>{t("settings.exportDataTitle")}</DialogTitle>
        {!hasFiles && (
          <DialogDescription>{t("settings.exportDataDescription")}</DialogDescription>
        )}
      </DialogHeader>
      {files.map((file, index) => (
        <Button
          key={file.name}
          variant={files.length === 1 ? "default" : "outline"}
          disabled={links.isPending}
          onClick={() => latest && download(latest.id, index)}
        >
          <Download aria-hidden />
          {downloadLabel(file.size_bytes ?? 0, index + 1, files.length, t)}
        </Button>
      ))}
      {/* Under a line, so it doesn't read as one more download. */}
      <div className={cn("grid", hasFiles && "border-t pt-4")}>
        <Button variant={hasFiles ? "outline" : "default"} disabled={request.isPending} onClick={start}>
          {t(hasFiles ? "settings.exportDataAgain" : "settings.exportDataAction")}
        </Button>
      </div>
    </DialogContent>
  );
}

function downloadLabel(bytes: number, number: number, total: number, t: Translate): string {
  const size = formatBytes(bytes, t.locale) ?? "";
  if (total > 1) return t("settings.exportDataDownloadPart", { number, total, size });
  return bytes < SIZE_WORTH_SAYING
    ? t("settings.exportDataDownload")
    : t("settings.exportDataDownloadSize", { size });
}
