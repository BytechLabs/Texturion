import type { Task } from "@/lib/api/types";

/** Google Maps drops anything past this many stops. */
export const MAX_ROUTE_STOPS = 9;

function taskAddress(task: Task): string {
  if (!task.addr_street) return "";
  return [task.addr_street, task.addr_city, task.addr_state, task.addr_postal_code, task.addr_country]
    .filter(Boolean)
    .join(", ");
}

/** Every different address they go to themselves, in the order the tasks are listed. */
export function routeStops(tasks: readonly Task[]): string[] {
  return [...new Set(tasks.filter((task) => !task.teammate_visit).map(taskAddress).filter(Boolean))];
}

export function routeHref(stops: readonly string[]): string {
  const waypoints = stops.slice(0, MAX_ROUTE_STOPS);
  const destination = waypoints.pop() ?? "";
  const query = new URLSearchParams({ api: "1", destination });
  if (waypoints.length > 0) query.set("waypoints", waypoints.join("|"));
  return `https://www.google.com/maps/dir/?${query}`;
}
