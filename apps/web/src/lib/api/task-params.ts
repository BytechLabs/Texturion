import type { TaskListFilters } from "./task-filters";

/**
 * A GET /v1/tasks request: the filters plus an optional page size. The route
 * takes 1 to 100 and answers 25 without one (routes/tasks.ts).
 */
export type TaskListRequest = TaskListFilters & {
  limit?: number;
};

/**
 * Drop filter values the request omits so equal queries share one cache entry.
 */
export function taskListKeyFilters(request: TaskListRequest): TaskListRequest {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(request)) {
    if (value === undefined || value === false) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

export function taskSearchParams(
  filters: TaskListRequest,
  cursor: string | undefined,
): Record<string, string | number | boolean | undefined> {
  return {
    status: filters.status,
    assigned_user_id: filters.assigned_user_id,
    unassigned: filters.unassigned ? true : undefined,
    conversation_id: filters.conversation_id,
    contact_id: filters.contact_id,
    due_before: filters.due_before,
    due_after: filters.due_after,
    q: filters.q,
    priority:
      filters.priority && filters.priority.length > 0
        ? filters.priority.join(",")
        : undefined,
    tag_id: filters.tag_id,
    limit: filters.limit,
    cursor,
  };
}
