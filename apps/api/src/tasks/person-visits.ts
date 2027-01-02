import type { SupabaseClient } from "@supabase/supabase-js";

import { unwrap } from "../routes/core/http";

interface ListedTask {
  id: string;
  scheduled_at?: string | null;
  /** Who goes on that day, when it isn't the person whose list this is. */
  teammate_visit?: { name: string | null; starts_at: string } | null;
}

interface VisitAhead {
  task_id: string;
  assignee_id: string;
  starts_at: string;
}

/**
 * One person's task list goes by the visits they go to themselves. A colleague may be on the
 * same work a day before, and a list that says that day sends the wrong person to the door.
 */
export async function goByPersonsVisits(
  db: SupabaseClient, companyId: string, personId: string, tasks: ListedTask[],
): Promise<void> {
  const ids = tasks.filter((task) => task.scheduled_at).map((task) => task.id);
  if (ids.length === 0) return;
  const ahead = () => db
    .from("task_schedule_blocks")
    .select("task_id,assignee_id,starts_at,member:company_members!inner()")
    .eq("company_id", companyId)
    .in("task_id", ids)
    .gt("ends_at", new Date().toISOString())
    .is("member.deactivated_at", null)
    .order("starts_at");
  const [ownRead, othersRead] = await Promise.all([
    ahead().eq("assignee_id", personId),
    ahead().neq("assignee_id", personId),
  ]);
  const own = firstOfEach(unwrap<VisitAhead[]>(ownRead, "visits of one person"));
  const others = firstOfEach(unwrap<VisitAhead[]>(othersRead, "visits of their colleagues"));
  const instead = tasks.flatMap((task) => {
    const visit = own.has(task.id) ? undefined : others.get(task.id);
    // A visit nobody is on yet can come before the colleague's.
    return visit && Date.parse(visit.starts_at) === Date.parse(task.scheduled_at ?? "") ? [{ task, visit }] : [];
  });
  const names = await displayNames(db, instead.map(({ visit }) => visit.assignee_id));
  for (const task of tasks) task.scheduled_at = own.get(task.id)?.starts_at ?? task.scheduled_at;
  for (const { task, visit } of instead) {
    task.teammate_visit = { name: names.get(visit.assignee_id) ?? null, starts_at: visit.starts_at };
  }
}

/** The soonest visit of each task, from visits in order. */
function firstOfEach(visits: VisitAhead[]): Map<string, VisitAhead> {
  return new Map(visits.toReversed().map((visit) => [visit.task_id, visit]));
}

async function displayNames(db: SupabaseClient, userIds: string[]): Promise<Map<string, string | null>> {
  if (userIds.length === 0) return new Map();
  const profiles = unwrap<{ user_id: string; display_name: string | null }[]>(
    await db.from("profiles").select("user_id,display_name").in("user_id", [...new Set(userIds)]),
    "names of who goes",
  );
  return new Map(profiles.map((profile) => [profile.user_id, profile.display_name]));
}
