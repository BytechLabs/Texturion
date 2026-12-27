import type { TaskDetail, TaskVisit } from "@/lib/api/types";

import { sameCrew, taskAssigneeIds } from "./task-assignees";
import type { TaskClock } from "./task-clock";
import { hasVisitAhead } from "./task-when";

/** With more visits than this, the page starts with a few of them. */
export const MOST_VISITS_SHOWN = 4;

export type BookedTask = Pick<TaskDetail, "assigned_user_id" | "assignee_ids" | "done" | "scheduled_at" | "visits">;

/** The visits still to come. A task that is done has none. */
export function visitsAhead(task: BookedTask, clock: TaskClock): TaskVisit[] {
  if (!task.scheduled_at || task.done || !hasVisitAhead(task, clock)) return [];
  return task.visits?.length ? task.visits : [{ starts_at: task.scheduled_at, assignee_ids: taskAssigneeIds(task) }];
}

/** Whether a visit has to say who goes: it isn't everybody on the task every time, or it is nobody. */
export function crewsDiffer(task: BookedTask, visits: readonly TaskVisit[]): boolean {
  const people = taskAssigneeIds(task);
  return visits.some((visit) => visit.assignee_ids.length === 0 || !sameCrew(visit.assignee_ids, people));
}

/** Whether everybody on the task is named by a visit that shows from the start. */
export function crewsNameEverybody(task: BookedTask, visits: readonly TaskVisit[]): boolean {
  return visits.length <= MOST_VISITS_SHOWN && taskAssigneeIds(task).every((id) => visits.some((visit) => visit.assignee_ids.includes(id)));
}
