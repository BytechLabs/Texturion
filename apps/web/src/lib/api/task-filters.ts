import type { TaskPriority, TaskStatus } from "./types";

/**
 * GET /v1/tasks defaults to the caller's open work when no filters are sent.
 */
export interface TaskListFilters {
  /** Derived status filter, applied on the joined messages.done_at. */
  status?: TaskStatus;
  /** A user ID, `me` for the caller, or `all` to include every assignee and unassigned work. */
  assigned_user_id?: string;
  /** Only unassigned tasks. */
  unassigned?: boolean;
  /** Scope to one conversation (the checklist uses its own endpoint instead). */
  conversation_id?: string;
  /** One customer's, whichever conversation they came from. */
  contact_id?: string;
  /** ISO instants the due date falls between. */
  due_before?: string;
  due_after?: string;
  /** Title, notes, address, customer or task number. */
  q?: string;
  /** #693: any of these priorities. */
  priority?: TaskPriority[];
  /** #693: tasks carrying this workspace tag. */
  tag_id?: string;
}
