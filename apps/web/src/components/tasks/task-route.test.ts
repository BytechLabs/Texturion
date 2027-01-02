import { expect, it } from "vitest";

import type { Task } from "@/lib/api/types";

import { MAX_ROUTE_STOPS, routeHref, routeStops } from "./task-route";

const at = (addr_street: string | null, addr_city: string | null = null) => ({ addr_street, addr_city }) as Task;

it("stops once at each address, in the list's order", () => {
  expect(routeStops([at("9 Mill Rd", "Napa"), at(null, "Napa"), at("88 Alder St"), at("9 Mill Rd", "Napa")]))
    .toEqual(["9 Mill Rd, Napa", "88 Alder St"]);
});

it("leaves out the door a colleague goes to", () => {
  const colleagues = { ...at("88 Alder St"), teammate_visit: { name: "Dana", starts_at: "2026-12-28T16:00:00Z" } };
  expect(routeStops([at("9 Mill Rd"), colleagues])).toEqual(["9 Mill Rd"]);
});

it("ends at the last stop and passes through the others", () => {
  const query = (stops: string[]) => new URL(routeHref(stops)).searchParams;
  expect(query(["9 Mill Rd"]).get("destination")).toBe("9 Mill Rd");
  expect(query(["9 Mill Rd"]).has("waypoints")).toBe(false);
  expect(query(["1 A St", "2 B St", "3 C St"]).get("waypoints")).toBe("1 A St|2 B St");
  expect(query(["1 A St", "2 B St", "3 C St"]).get("destination")).toBe("3 C St");
});

it("keeps to the number of stops Google Maps takes", () => {
  const stops = Array.from({ length: 12 }, (_, index) => `${index + 1} Main St`);
  const query = new URL(routeHref(stops)).searchParams;
  expect(query.get("destination")).toBe(`${MAX_ROUTE_STOPS} Main St`);
  expect(query.get("waypoints")?.split("|")).toHaveLength(MAX_ROUTE_STOPS - 1);
});
