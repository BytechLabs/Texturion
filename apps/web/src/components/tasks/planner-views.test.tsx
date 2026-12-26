/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlannerPerson, PlannerWeek } from "./planner-data";
import { DayList, ToBookLine, WeekGrid } from "./planner-views";

const DAYS = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const [MON, TUE, WED] = DAYS;
const SAT = "2026-12-12";

const person = (id: string, name: string, over: Partial<PlannerPerson> = {}): PlannerPerson => ({
  id, name, hours: {}, own_hours: false, time_off: [],
  days: Object.fromEntries(DAYS.map((date, index) => [date, { off: index % 7 > 4, start: "08:00", end: "17:00", free: "08:00" }])),
  ...over,
});
const task = (id: string, title: string, over: object = {}) => ({
  id, title, due: null, done: false, booked: true, repeats: false, minutes: null, assignee_ids: [], customer_text: null, ...over,
});
const visit = (id: string, assignee_id: string | null, date: string, over: object = {}) =>
  ({ id, task_id: "paint", assignee_id, date, start: "09:00", end: "11:00", warning: null, ...over });

const mia = person("mia", "Mia", { time_off: [{ id: "off", from: TUE, to: WED }] });
const week: PlannerWeek = {
  today: MON, days: DAYS, more_tasks: false,
  people: [person("sam", "Sam"), { ...mia, days: { ...mia.days, [TUE]: { ...mia.days[TUE], off: true }, [WED]: { ...mia.days[WED], off: true } } }, person("ali", "Ali")],
  tasks: [task("paint", "Paint the hall", { repeats: true }), task("sink", "Fix the sink", { booked: false }), task("roof", "Patch the roof", { booked: false })],
  bookings: [visit("b1", "sam", TUE), visit("b2", null, WED)],
};

function actions() {
  return {
    canBook: true, onBook: vi.fn(), onOpen: vi.fn(), onMoveDay: vi.fn(), canSetOff: () => true, onTimeOff: vi.fn(),
  };
}

afterEach(cleanup);

describe("a day on a phone", () => {
  it("draws a day off differently from a free day, and says until when", () => {
    const { container } = render(<DayList week={week} date={TUE} {...actions()} onDate={vi.fn()} />);
    const off = screen.getByText("Day off until Wed, Dec 9");
    expect(off.closest(".app-hatch")).toBeInstanceOf(Element);
    expect(screen.getByText("Nothing booked").closest(".app-hatch")).toBeNull();
    expect(container.querySelectorAll("li .app-hatch")).toHaveLength(1);
  });

  it("books somebody from their name, and changes a day off from the day off", () => {
    const { onBook, onTimeOff, ...rest } = actions();
    render(<DayList week={week} date={TUE} onBook={onBook} onTimeOff={onTimeOff} {...rest} onDate={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Book Ali on/ }));
    expect(onBook).toHaveBeenCalledWith("ali", TUE);
    expect(screen.queryByRole("button", { name: /Book Mia on/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Time off for Mia/ }));
    expect(onTimeOff).toHaveBeenCalledWith(week.people[1]);
  });

  it("folds the people who never work that day into one line", () => {
    render(<DayList week={week} date={SAT} {...actions()} onDate={vi.fn()} />);
    expect(screen.getByText("Not working: Sam, Mia, Ali").isConnected).toBe(true);
    expect(screen.queryByText("Nothing booked")).toBeNull();
  });

  it("marks the days that need a look, such as a visit nobody is going to", () => {
    render(<DayList week={week} date={MON} {...actions()} onDate={vi.fn()} />);
    expect(within(screen.getByRole("button", { name: /^Wed/ })).getByRole("img", { name: "Needs a look" })).toBeInstanceOf(Element);
    expect(within(screen.getByRole("button", { name: /^Tue/ })).queryByRole("img")).toBeNull();
  });

  it("leaves out the name of the only person there is", () => {
    render(<DayList week={{ ...week, people: [week.people[0]] }} date={MON} {...actions()} onDate={vi.fn()} />);
    expect(screen.queryByText("Sam")).toBeNull();
    expect(screen.getByText("Nothing booked").isConnected).toBe(true);
  });
});

describe("the week", () => {
  it("says a day off once, on its first day, and moves a day from its heading", () => {
    const { onMoveDay, ...rest } = actions();
    const { container } = render(<WeekGrid week={week} onMoveDay={onMoveDay} {...rest} onDropTask={vi.fn()} onMove={vi.fn()} />);
    expect(container.querySelectorAll("td.app-hatch")).toHaveLength(2);
    expect(screen.getAllByText(/Day off/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Move Tuesday, December 8" }));
    expect(onMoveDay).toHaveBeenCalledWith(TUE);
    expect(screen.queryByRole("button", { name: "Move Monday, December 7" })).toBeNull();
  });
});

describe("what waits for a day", () => {
  it("is one line, with the tasks behind it", () => {
    const onPick = vi.fn();
    const onBookAll = vi.fn();
    render(<ToBookLine week={week} canBook onPick={onPick} onBookAll={onBookAll} />);
    expect(screen.queryByText("Fix the sink")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Book all" }));
    expect(onBookAll).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "2 tasks to book" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix the sink" }));
    expect(onPick).toHaveBeenCalledWith(week.tasks[1]);
  });

  it("books a single one directly, and isn't there with none", () => {
    const onPick = vi.fn();
    const { rerender, container } = render(<ToBookLine week={{ ...week, tasks: week.tasks.slice(0, 2) }} canBook onPick={onPick} onBookAll={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(onPick).toHaveBeenCalledWith(week.tasks[1]);
    rerender(<ToBookLine week={{ ...week, tasks: week.tasks.slice(0, 1) }} canBook onPick={onPick} onBookAll={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });
});
