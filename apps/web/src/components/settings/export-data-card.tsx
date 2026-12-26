"use client";

import { ChevronDown, Download } from "lucide-react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { formatBytes } from "@/components/thread/gallery-grouping";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HeaderMoreMenu } from "@/components/ui/header-more-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { isBuilding, useDataExports, useRequestDataExport } from "@/lib/api/exports";
import type { DataExport } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format/time";

/** Below this a size tells nobody anything, and the spreadsheets are not counted in it. */
const SIZE_WORTH_SAYING = 1_000_000;

/** Taking a copy of the whole workspace, as one zip file. */
export function ExportDataCard() {
  const t = useT();
  const exports = useDataExports("workspace");
  const latest = exports.data?.data[0];

  return (
    <SettingsCard
      id="export-data"
      title={t("settings.exportDataTitle")}
      description={t("settings.exportDataDescription")}
    >
      {exports.isPending ? <Skeleton className="h-9 w-40" /> : <LatestExport latest={latest} />}
    </SettingsCard>
  );
}

function LatestExport({ latest }: { latest: DataExport | undefined }) {
  const t = useT();
  if (latest && isBuilding(latest)) {
    return (
      <p role="status" className="flex min-h-9 items-center text-sm">
        {t("settings.exportDataBuilding")}
      </p>
    );
  }
  if (latest?.files.length) return <ReadyExport row={latest} />;
  return (
    <div className="space-y-3">
      {latest?.status === "failed" && (
        <p className="text-sm text-destructive">{t("settings.exportDataFailed")}</p>
      )}
      <StartExport />
    </div>
  );
}

function ReadyExport({ row }: { row: DataExport }) {
  const t = useT();
  const { start, isPending } = useStartExport();
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <DownloadFiles files={row.files} />
        <HeaderMoreMenu>
          <DropdownMenuItem disabled={isPending} onSelect={start}>
            {t("settings.exportDataAgain")}
          </DropdownMenuItem>
        </HeaderMoreMenu>
      </div>
      {row.completed_at && row.expires_at && (
        <p className="text-xs text-muted-foreground">
          {t("settings.exportDataKept", {
            made: formatCalendarDate(row.completed_at, t.locale),
            deleted: formatCalendarDate(row.expires_at, t.locale),
          })}
        </p>
      )}
    </div>
  );
}

/** One button. A workspace too big for one zip opens a menu of its parts. */
function DownloadFiles({ files }: { files: DataExport["files"] }) {
  const t = useT();
  const [first] = files;
  if (files.length === 1) {
    return (
      <Button asChild variant="outline" size="sm">
        <a href={first.url} download={first.name}>
          <Download aria-hidden />
          {downloadLabel(first.size_bytes ?? 0, 1, 1, t)}
        </a>
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Download aria-hidden />
          {t("settings.exportDataDownload")}
          <ChevronDown strokeWidth={1.75} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {files.map((file, index) => (
          <DropdownMenuItem asChild key={file.name}>
            <a href={file.url} download={file.name}>
              {downloadLabel(file.size_bytes ?? 0, index + 1, files.length, t)}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useStartExport() {
  const t = useT();
  const request = useRequestDataExport();
  const start = () =>
    request.mutate(undefined, {
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("settings.exportDataStartFailed")),
    });
  return { start, isPending: request.isPending };
}

function StartExport() {
  const t = useT();
  const { start, isPending } = useStartExport();
  return (
    <Button variant="outline" size="sm" disabled={isPending} onClick={start}>
      {t("settings.exportDataAction")}
    </Button>
  );
}

function downloadLabel(bytes: number, number: number, total: number, t: Translate): string {
  const size = formatBytes(bytes) ?? "";
  if (total > 1) return t("settings.exportDataDownloadPart", { number, total, size });
  return bytes < SIZE_WORTH_SAYING
    ? t("settings.exportDataDownload")
    : t("settings.exportDataDownloadSize", { size });
}
