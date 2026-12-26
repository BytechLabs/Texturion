/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";
import { chooseOption } from "@/test/simple-select-driver";

import type { PlannerWeek } from "./planner-data";
import { TimeOffForm } from "./time-off-form";

vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }) }));

const DAYS = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const booked = { id: "off-1", from: "2026-12-16", to: "2026-12-18" };
const week: PlannerWeek = {
  today: "2026-12-08", days: DAYS, more_tasks: false, tasks: [], bookings: [],
  people: [{
    id: "sam", name: "Sam", hours: {}, own_hours: false, time_off: [booked],
    days: Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }])),
  }],
};

function open(onHours?: () => void, people = week.people) {
  const onSave = vi.fn();
  const onRemove = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Dialog open><TimeOffForm week={week} people={people} startWith="sam" saving={false} onSave={onSave} onRemove={onRemove} onHours={onHours} /></Dialog>
    </QueryClientProvider>,
  );
  return { onSave, onRemove };
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("days off", () => {
  afterEach(cleanup);

  it("takes one day in two presses", () => {
    const { onSave } = open();
    press(/December 10/);
    press("Take Thu, Dec 10 off");
    expect(onSave).toHaveBeenCalledWith(week.people[0], "2026-12-10", "2026-12-10");
  });

  it("takes every day between the first and the last, and starts again on the next press", () => {
    const { onSave } = open();
    press(/December 10/);
    press(/December 14/);
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(5);
    press(/December 9/);
    press(/December 11/);
    press(/^Take .* off$/);
    expect(onSave).toHaveBeenCalledWith(week.people[0], "2026-12-09", "2026-12-11");
  });

  it("can't take a day that has passed, or save nothing", () => {
    open();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /December 7/ }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
  });

  it("asks whose days off only when there is a choice", () => {
    open();
    expect(screen.queryByLabelText("Who")).toBeNull();
    cleanup();
    const mia = { ...week.people[0], id: "mia", name: "Mia", time_off: [] };
    const { onSave } = open(undefined, [...week.people, mia]);
    chooseOption(screen.getByLabelText("Who"), "mia");
    expect(screen.queryByRole("list", { name: "Time off" })).toBeNull();
    press(/December 10/);
    press("Take Thu, Dec 10 off");
    expect(onSave).toHaveBeenCalledWith(mia, "2026-12-10", "2026-12-10");
  });

  it("leaves out days off that are over", () => {
    open(undefined, [{ ...week.people[0], time_off: [{ id: "old", from: "2026-12-07", to: "2026-12-07" }] }]);
    expect(screen.queryByRole("list", { name: "Time off" })).toBeNull();
  });

  it("removes days, and offers weekly hours only to somebody who can set them", () => {
    const { onRemove } = open();
    press(/^Remove /);
    expect(onRemove).toHaveBeenCalledWith(week.people[0], booked);
    expect(screen.queryByRole("button", { name: "Weekly hours" })).toBeNull();
    cleanup();
    open(vi.fn());
    expect(screen.getByRole("button", { name: "Weekly hours" })).toBeDefined();
  });
});
