/**
 * @vitest-environment happy-dom
 *
 * Which day the Planner opens on.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { browserTimezone } from "@/lib/format/time";

import { Planner } from "./planner";

const { apiFetch, address } = vi.hoisted(() => ({ apiFetch: vi.fn(), address: { search: "", redraw: () => {} } }));

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (redraw: () => void) => {
    address.redraw = redraw;
    return () => {};
  };
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => address.search)) };
});
vi.mock("@/lib/url/search-state", () => ({
  replaceSearch: (search: string) => {
    address.search = search;
    address.redraw();
  },
}));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u1" }),
}));
vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask: vi.fn() }) }));

const daysFrom = (monday: string) => Array.from({ length: 14 }, (_, index) =>
  new Date(Date.parse(monday) + index * 86_400_000).toISOString().slice(0, 10));

/** Sunday, with nobody at work until Monday. */
function show(search = "", opensOn = "2026-12-28", timezone = "UTC") {
  address.search = search;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T18:00:00Z") });
  apiFetch.mockImplementation((path: string, options: { searchParams?: { day?: string } } = {}) => Promise.resolve(
    path === "/v1/planner"
      ? { today: "2026-12-27", opens_on: opensOn, days: daysFrom(options.searchParams?.day ?? ""), people: [], tasks: [], bookings: [], more_tasks: false }
      : { timezone },
  ));
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider><Planner /></TooltipProvider></QueryClientProvider>);
}

/** The day that is pressed in the row of days. */
const dayShown = async () => {
  await screen.findAllByRole("button", { pressed: false });
  return screen.getByRole("button", { pressed: true }).textContent;
};

/** The phone's. The computer's own is off while today is in the week shown. */
const pressToday = () => fireEvent.click(screen.getAllByRole("button", { name: "Today" })[1]);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  apiFetch.mockReset();
});

describe(Planner, () => {
  it("opens on the next day with work in it, and Today goes back", async () => {
    show();
    await expect(dayShown()).resolves.toBe("Mon 28");
    pressToday();
    await expect(dayShown()).resolves.toBe("Sun 27");
  });

  it("opens on today while today has work left", async () => {
    show("", "2026-12-27");
    await expect(dayShown()).resolves.toBe("Sun 27");
  });

  it("says whose times these are, only where the reader's clock says something else", async () => {
    show("", "2026-12-28", "Asia/Tokyo");
    await expect(screen.findByText("Japan Standard Time")).resolves.toBeInstanceOf(Element);
    cleanup();
    show("", "2026-12-28", browserTimezone() ?? "UTC");
    await dayShown();
    expect(screen.queryByText(/ Time$/)).toBeNull();
  });

  it("keeps the day that was asked for", async () => {
    show("?day=2026-12-23");
    await expect(dayShown()).resolves.toBe("Wed 23");
    pressToday();
    await expect(dayShown()).resolves.toBe("Sun 27");
  });
});
