import { useMutation } from "@tanstack/react-query";

import { useLocale } from "@/i18n/provider";
import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { triggerBlobDownload } from "./contacts-export";
import type { TaskListFilters } from "./task-filters";
import { fetchTasksExport } from "./tasks-export";

/** #745: download the tasks matching `filters` now. Creates no data export. */
export function useExportTasks() {
  const companyId = useCompanyId();
  const { locale } = useLocale();
  return useMutation({
    mutationFn: async (filters: TaskListFilters) => {
      const { blob, filename } = await fetchTasksExport(apiFetch, companyId, filters, locale);
      triggerBlobDownload(blob, filename);
      return { filename };
    },
  });
}
