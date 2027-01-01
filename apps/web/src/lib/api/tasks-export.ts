import { fetchCsv } from "./contacts-export";
import type { ApiRequest } from "./core";
import type { TaskListFilters } from "./task-filters";
import { taskSearchParams } from "./task-params";

/**
 * #745: the tasks in the current view, as a download. The server takes the list's own query
 * string and answers with the file, so nothing is queued and nothing appears under Settings.
 */
export const fetchTasksExport = (
  request: ApiRequest,
  companyId: string,
  filters: TaskListFilters,
  lang: string,
) =>
  fetchCsv(request, "/v1/tasks/export.csv", {
    companyId,
    searchParams: { ...taskSearchParams(filters, undefined), lang },
  }, "tasks.csv");
