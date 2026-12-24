import type { TaskListFilters } from "@/lib/api/task-filters";
import type { TaskPriority } from "@/lib/api/types";

/** The priorities a row shows a flag for, so the only ones worth filtering by. */
export const FLAGGED_PRIORITIES = ["urgent", "high"] as const satisfies readonly TaskPriority[];

/** What the /tasks address holds. Unset is everyone's open tasks. */
export interface TaskPageState {
  /** `me` or a member's user id. */
  assignee?: string;
  unassigned?: boolean;
  /** Finished tasks are listed under the open ones. */
  done?: boolean;
  q?: string;
  priority?: TaskPriority[];
  tag?: string;
}

export function parseTaskSearchParams(params: URLSearchParams): TaskPageState {
  const state: TaskPageState = {};
  const assignee = params.get("assignee");
  if (assignee) state.assignee = assignee;
  else if (params.get("unassigned") === "1") state.unassigned = true;
  if (params.get("done") === "1") state.done = true;
  const q = params.get("q");
  if (q?.trim()) state.q = q;
  const asked = params.get("priority")?.split(",");
  const priority = FLAGGED_PRIORITIES.filter((value) => asked?.includes(value));
  if (priority.length > 0) state.priority = priority;
  const tag = params.get("tag");
  if (tag) state.tag = tag;
  return state;
}

/** The query string, or "" for the plain page. */
export function serializeTaskState(state: TaskPageState): string {
  const params = new URLSearchParams();
  if (state.assignee) params.set("assignee", state.assignee);
  else if (state.unassigned) params.set("unassigned", "1");
  if (state.done) params.set("done", "1");
  if (state.q?.trim()) params.set("q", state.q);
  if (state.priority?.length) params.set("priority", state.priority.join(","));
  if (state.tag) params.set("tag", state.tag);
  const query = params.toString();
  return query && `?${query}`;
}

/** What GET /v1/tasks is asked for, open and done alike. */
export function toTaskFilters(state: TaskPageState): TaskListFilters {
  return {
    ...(state.unassigned ? { unassigned: true } : { assigned_user_id: state.assignee ?? "all" }),
    q: state.q?.trim() || undefined,
    priority: state.priority,
    tag_id: state.tag,
  };
}

/** Whether anything narrows the list to fewer than all open tasks. */
export function isNarrowed(state: TaskPageState): boolean {
  return serializeTaskState({ ...state, done: undefined }) !== "";
}
