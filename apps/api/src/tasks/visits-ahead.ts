/** The bookings of a task, as `booked`. Filter `booked.ends_at` to leave out the ones that are over. */
export const VISITS_EMBED = "booked:task_schedule_blocks(starts_at,member:company_members(deactivated_at))";

export interface BookedVisit {
  starts_at: string;
  /** Null when nobody is going yet. */
  member: { deactivated_at: string | null } | null;
}

/** When each visit starts, soonest first. A crew going together is one visit, and somebody who left goes to none. */
export function startsOf(booked: readonly BookedVisit[]): string[] {
  const starts = booked.filter((visit) => !visit.member?.deactivated_at).map((visit) => new Date(visit.starts_at).getTime());
  return [...new Set(starts)].toSorted((a, b) => a - b).map((start) => new Date(start).toISOString());
}
