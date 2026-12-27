/** The bookings of a task, as `booked`. Filter `booked.ends_at` to leave out the ones that are over. */
export const VISITS_EMBED =
  "booked:task_schedule_blocks(id,assignee_id,starts_at,ends_at,member:company_members(deactivated_at))";

export interface TaskBooking {
  id: string;
  /** Null when nobody is going yet. */
  assignee_id: string | null;
  starts_at: string;
  ends_at: string;
  member: { deactivated_at: string | null } | null;
}

/** One visit to the customer, however many are going. */
export interface TaskVisit {
  /** One of its bookings. */
  id: string;
  starts_at: string;
  /** Empty when nobody is going yet. */
  assignee_ids: string[];
}

/** Soonest first. People booked for the same hours go together, and somebody who left goes to none. */
export function visitsOf(bookings: readonly TaskBooking[]): TaskVisit[] {
  const visits = new Map<string, TaskVisit>();
  for (const { id, assignee_id, starts_at, ends_at, member } of bookings) {
    if (member?.deactivated_at) continue;
    const together = `${starts_at} ${ends_at} ${assignee_id === null ? id : ""}`;
    const visit = visits.get(together) ?? { id, starts_at: new Date(starts_at).toISOString(), assignee_ids: [] };
    if (assignee_id !== null) visit.assignee_ids.push(assignee_id);
    visits.set(together, visit);
  }
  return [...visits.values()].toSorted((a, b) => a.starts_at.localeCompare(b.starts_at));
}
