import type { TaskDetail, TaskVisit } from "@/lib/api/types";

import { sameCrew, taskAssigneeIds } from "./task-assignees";
import type { TaskClock } from "./task-clock";
import { hasVisitAhead } from "./task-when";

/** With more visits than this, only SHOWN_AT_FIRST of them show until the rest are asked for. */
const MOST_SHOWN = 4;
const SHOWN_AT_FIRST = 3;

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

/** The visits that show before the rest are asked for. The first one nobody is going to always does, where visits say who goes. */
export function visitsShownFirst(visits: readonly TaskVisit[], namesCrews: boolean): readonly TaskVisit[] {
  if (visits.length <= MOST_SHOWN) return visits;
  const missing = namesCrews ? visits.findIndex((visit) => visit.assignee_ids.length === 0) : -1;
  return visits.filter((_, index) => index < SHOWN_AT_FIRST || index === missing);
}

/** Whether everybody on the task is named by a visit that shows from the start. */
export function crewsNameEverybody(task: BookedTask, visits: readonly TaskVisit[]): boolean {
  const shown = visitsShownFirst(visits, true);
  return taskAssigneeIds(task).every((id) => shown.some((visit) => visit.assignee_ids.includes(id)));
}
