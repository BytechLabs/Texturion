"use client";

import { Download } from "lucide-react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { formatBytes } from "@/components/thread/gallery-grouping";
import { Button } from "@/components/ui/button";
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
  const isReady = latest !== undefined && latest.files.length > 0;
  if (isReady) return <ReadyExport row={latest} />;
  return (
    <div className="space-y-3">
      {latest?.status === "failed" && (
        <p className="text-sm text-destructive">{t("settings.exportDataFailed")}</p>
      )}
      <StartExport label={t("settings.exportDataAction")} variant="outline" />
    </div>
  );
}

function ReadyExport({ row }: { row: DataExport }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {row.files.map((file, index) => (
          <Button asChild variant="outline" size="sm" key={file.name}>
            <a href={file.url} download={file.name}>
              <Download aria-hidden />
              {downloadLabel(file.size_bytes ?? 0, index + 1, row.files.length, t)}
            </a>
          </Button>
        ))}
        <StartExport label={t("settings.exportDataAgain")} variant="ghost" />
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

function StartExport({ label, variant }: { label: string; variant: "outline" | "ghost" }) {
  const t = useT();
  const request = useRequestDataExport();
  return (
    <Button
      variant={variant}
      size="sm"
      disabled={request.isPending}
      onClick={() =>
        request.mutate(undefined, {
          onError: (cause) =>
            toast.error(
              cause instanceof ApiError ? cause.message : t("settings.exportDataStartFailed"),
            ),
        })
      }
    >
      {label}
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
