"use client";

import { FileDown } from "lucide-react";
import { toast } from "sonner";

import { capabilitiesOf } from "@loonext/shared";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import type { TaskListFilters } from "@/lib/api/task-filters";
import { useExportTasks } from "@/lib/api/tasks-export-hook";
import { useActiveCompany } from "@/lib/company/provider";

/** Taking customer data out needs `contacts.bulk`, and every task names a customer. */
export function useCanExportTasks(): boolean {
  const { role } = useActiveCompany();
  return role ? capabilitiesOf(role).includes("contacts.bulk") : false;
}

/**
 * #745: the tasks in this view, as a file, at once.
 *
 * A click downloads a CSV of exactly what the list shows, with the tab and chips
 * already set. Nothing is queued and nothing lands in Settings: the data export
 * there is the workspace's regulatory copy, a different thing for a different
 * reader. The only toast is the one for a failure; a download that starts needs
 * no announcement.
 */
export function ExportTasksMenuItem({ filters }: { filters: TaskListFilters }) {
  const t = useT();
  const download = useExportTasks();
  if (!useCanExportTasks()) return null;

  async function run() {
    try {
      await download.mutateAsync(filters);
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : t("tasks.exportDownloadFailed"),
      );
    }
  }

  return (
    <DropdownMenuItem
      disabled={download.isPending}
      onSelect={() => void run()}
      title={t("tasks.exportListNote")}
    >
      <FileDown strokeWidth={1.75} aria-hidden />
      {t("tasks.exportList")}
    </DropdownMenuItem>
  );
}
