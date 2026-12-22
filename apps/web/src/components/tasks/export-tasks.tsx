"use client";

import { FileDown } from "lucide-react";
import { toast } from "sonner";

import { capabilitiesOf } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import type { TaskListFilters } from "@/lib/api/task-filters";
import { useExportTasks } from "@/lib/api/tasks-export-hook";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * #745: the tasks in this view, as a file, at once.
 *
 * A click downloads a CSV of exactly what the list shows, with the tab and chips
 * already set. Nothing is queued and nothing lands in Settings: the data export
 * there is the workspace's regulatory copy, a different thing for a different
 * reader. The only toast is the one for a failure; a download that starts needs
 * no announcement.
 *
 * *Applying: Zen of Clarity (one quiet button, no second filter dialog) and
 * Prioritize Intent (the click does the thing).*
 *
 * Absent for anybody without `contacts.bulk`: every task names a customer.
 */
export function ExportTasks({ filters }: { filters: TaskListFilters }) {
  const t = useT();
  const { allowed, pending, run } = useTaskListExport(filters);
  if (!allowed) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="hidden md:inline-flex"
      disabled={pending}
      onClick={run}
      title={t("tasks.exportListNote")}
    >
      <FileDown className="size-3.5" strokeWidth={1.75} aria-hidden />
      {t("tasks.exportList")}
    </Button>
  );
}

/** The same action in the page's menu, where a phone shows it. */
export function ExportTasksMenuItem({ filters }: { filters: TaskListFilters }) {
  const t = useT();
  const { allowed, pending, run } = useTaskListExport(filters);
  if (!allowed) return null;
  return (
    <DropdownMenuItem disabled={pending} onSelect={run}>
      <FileDown strokeWidth={1.75} aria-hidden />
      {t("tasks.exportList")}
    </DropdownMenuItem>
  );
}

function useTaskListExport(filters: TaskListFilters) {
  const t = useT();
  const { role } = useActiveCompany();
  const download = useExportTasks();

  async function submit() {
    try {
      await download.mutateAsync(filters);
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : t("tasks.exportDownloadFailed"),
      );
    }
  }

  return {
    allowed: role ? capabilitiesOf(role).includes("contacts.bulk") : false,
    pending: download.isPending,
    run: () => void submit(),
  };
}
