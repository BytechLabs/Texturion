/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlannerPerson, PlannerWeek } from "./planner-data";
import { DayList, ToBookLine, WeekGrid, WeekNav } from "./planner-views";

vi.mock("./task-clock", () => ({ useTaskClock: () => ({ now: new Date("2026-12-07T17:00:00Z"), timeZone: "UTC" }) }));

const DAYS = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const [MON, TUE, WED] = DAYS;
const SAT = "2026-12-12";

const person = (id: string, name: string, over: Partial<PlannerPerson> = {}): PlannerPerson => ({
  id, name, hours: {}, own_hours: false, time_off: [],
  days: Object.fromEntries(DAYS.map((date, index) => [date, { off: index % 7 > 4, start: "08:00", end: "17:00", free: "08:00" }])),
  ...over,
});
const task = (id: string, title: string, over: object = {}) => ({
  id, title, due: null, done: false, booked: true, repeats: false, repeat: null, minutes: null, assignee_ids: [], ...over,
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

/** Sam and Ali go to the same visit. */
const crew = { ...week, bookings: [visit("b1", "sam", TUE), visit("b2", "ali", TUE)] };

function actions() {
  return {
    canBook: true, onBook: vi.fn(), onOpen: vi.fn(), onMoveDay: vi.fn(), onLate: vi.fn(), canSetOff: () => true, onTimeOff: vi.fn(),
  };
}

/** Opens what can be done for somebody, and says what is there. */
function itemsBehind(name: RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

function choose(name: RegExp, item: string) {
  itemsBehind(name);
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

afterEach(cleanup);

describe("the week on screen", () => {
  it("always has the way back to today, which waits when it is on screen", () => {
    const onDate = vi.fn();
    const { rerender } = render(<WeekNav date={MON} today={MON} onDate={onDate} />);
    expect(screen.getByRole("button", { name: "Today" }).hasAttribute("disabled")).toBe(true);
    rerender(<WeekNav date={TUE} today={MON} isWholeWeek onDate={onDate} />);
    expect(screen.getByRole("button", { name: "Today" }).hasAttribute("disabled")).toBe(true);
    rerender(<WeekNav date={TUE} today={MON} onDate={onDate} />);
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(onDate).toHaveBeenCalledWith(MON);
  });
});

describe("a day on a phone", () => {
  it("draws a day off differently from a free day, and says which days", () => {
    const { container } = render(<DayList week={week} date={TUE} {...actions()} onDate={vi.fn()} />);
    const off = screen.getByText(/^Off Dec \d+ – 9$/);
    expect(off.closest(".app-hatch")).toBeInstanceOf(Element);
    expect(screen.getByText("Nothing booked").closest(".app-hatch")).toBeNull();
    expect(container.querySelectorAll("li .app-hatch")).toHaveLength(1);
  });

  it("books somebody from their name, moves what they have, and changes a day off from the day off", () => {
    const { onBook, onMoveDay, onTimeOff, ...rest } = actions();
    render(<DayList week={week} date={TUE} {...{ onBook, onMoveDay, onTimeOff }} {...rest} onDate={vi.fn()} />);
    choose(/^S Sam$|^Sam$/, "Move visits");
    expect(onMoveDay).toHaveBeenCalledWith([TUE], ["sam"]);
    choose(/Ali/, "Book a task");
    expect(onBook).toHaveBeenCalledWith(["ali"], TUE);
    choose(/Ali/, "Time off");
    expect(onTimeOff).toHaveBeenCalledWith(week.people[2]);
    expect(itemsBehind(/^M Mia$|^Mia$/)).toEqual(["Time off"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /Time off for Mia/ }));
    expect(onTimeOff).toHaveBeenLastCalledWith(week.people[1]);
  });

  it("puts a crew on the same visit in one row, and books or moves all of them", () => {
    const { onBook, onMoveDay, onTimeOff, ...rest } = actions();
    render(<DayList week={crew} date={TUE} {...{ onBook, onMoveDay, onTimeOff }} {...rest} onDate={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: /Paint the hall/ })).toHaveLength(1);
    choose(/^Sam, Ali$/, "Book a task");
    expect(onBook).toHaveBeenCalledWith(["sam", "ali"], TUE);
    choose(/^Sam, Ali$/, "Move visits");
    expect(onMoveDay).toHaveBeenCalledWith([TUE], ["sam", "ali"]);
    itemsBehind(/^Sam, Ali$/);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Time off" }), { key: "ArrowRight" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Ali" }));
    expect(onTimeOff).toHaveBeenCalledWith(week.people[2]);
  });

  it("opens somebody's own time off from a crew's row, with no list of the others", () => {
    const { onTimeOff, ...rest } = actions();
    render(<DayList week={crew} date={TUE} {...rest} onTimeOff={onTimeOff} canSetOff={({ id }) => id === "ali"} onDate={vi.fn()} />);
    choose(/^Sam, Ali$/, "Time off");
    expect(onTimeOff).toHaveBeenCalledWith(week.people[2]);
  });

  it("offers to push back what somebody still has today, and only today", () => {
    const late = { ...crew, today: TUE, can_run_late: ["sam", "ali"] };
    const { onLate, ...rest } = actions();
    render(<DayList week={late} date={TUE} {...rest} onLate={onLate} onDate={vi.fn()} />);
    choose(/^Sam, Ali$/, "Running late");
    expect(onLate).toHaveBeenCalledWith(["sam", "ali"]);
    cleanup();
    render(<DayList week={{ ...late, today: MON }} date={TUE} {...rest} onLate={onLate} onDate={vi.fn()} />);
    expect(itemsBehind(/^Sam, Ali$/)).not.toContain("Running late");
  });

  it("is only a name to somebody who can't change anything", () => {
    render(<DayList week={week} date={TUE} {...actions()} canBook={false} canSetOff={() => false} onDate={vi.fn()} />);
    expect(screen.getByText("Ali").closest("button")).toBeNull();
  });

  it("says whose a visit is and where", () => {
    const place = ["Maria Alvarez", "1214 Cypress Ave"];
    render(<DayList week={{ ...week, tasks: [{ ...week.tasks[0], place }] }} date={TUE} {...actions()} onDate={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Paint the hall/ }).textContent).toContain("Maria Alvarez, 1214 Cypress Ave");
  });

  it("says once that somebody is off with a visit to make, and moves their visits from there", () => {
    const booked = { ...week, bookings: [visit("b3", "mia", WED, { warning: { reason: "off" } })] };
    const { onMoveDay, ...rest } = actions();
    const { rerender } = render(<DayList week={booked} date={WED} {...rest} onMoveDay={onMoveDay} onDate={vi.fn()} />);
    expect(screen.getAllByText(/Day off/)).toHaveLength(1);
    expect(within(screen.getByRole("button", { name: /^Day off, Time off for Mia, Needs a look/ })).getByRole("img", { name: "Needs a look" })).toBeInstanceOf(Element);
    expect(within(screen.getByRole("button", { name: /Paint the hall/ })).queryByRole("img", { name: "Needs a look" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move visits" }));
    expect(onMoveDay).toHaveBeenCalledWith([WED], ["mia"]);
    // Nothing to move for somebody who can only look, or with nothing booked.
    rerender(<DayList week={booked} date={WED} {...rest} onMoveDay={onMoveDay} canBook={false} onDate={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Move visits" })).toBeNull();
    rerender(<DayList week={{ ...week, bookings: [] }} date={WED} {...rest} onMoveDay={onMoveDay} onDate={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Move visits" })).toBeNull();
    expect(screen.queryByRole("img", { name: "Needs a look" })).toBeNull();
  });

  it("folds the people who never work that day into one line, which opens to them", () => {
    const { onTimeOff, ...rest } = actions();
    render(<DayList week={week} date={SAT} {...rest} onTimeOff={onTimeOff} onDate={vi.fn()} />);
    expect(screen.queryByText("Nothing booked")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Not working: Sam, Mia, Ali" }));
    choose(/^(M )?Mia$/, "Time off");
    expect(onTimeOff).toHaveBeenCalledWith(week.people[1]);
  });

  it("leaves that line alone for somebody who can only look", () => {
    render(<DayList week={week} date={SAT} {...actions()} canBook={false} canSetOff={() => false} onDate={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Not working/ })).toBeNull();
    expect(screen.getByText("Not working: Sam, Mia, Ali").isConnected).toBe(true);
  });

  it("marks the days that need a look, such as a visit nobody is going to", () => {
    render(<DayList week={week} date={MON} {...actions()} onDate={vi.fn()} />);
    expect(within(screen.getByRole("button", { name: /^Wed/ })).getByRole("img", { name: "Needs a look" })).toBeInstanceOf(Element);
    expect(within(screen.getByRole("button", { name: /^Tue/ })).queryByRole("img")).toBeNull();
  });
});

describe("the week", () => {
  it("says a day off once, on its first day, and moves a day from its heading", () => {
    const { onMoveDay, ...rest } = actions();
    const { container } = render(<WeekGrid week={week} onMoveDay={onMoveDay} {...rest} onDropTask={vi.fn()} onMove={vi.fn()} />);
    // Two days off, and three people's weekends.
    expect(container.querySelectorAll("td.app-hatch")).toHaveLength(8);
    expect(screen.getAllByText(/Day off/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Tue 8, Move day" }));
    expect(onMoveDay).toHaveBeenCalledWith([TUE]);
    expect(screen.queryByRole("button", { name: "Mon 7, Move day" })).toBeNull();
  });

  it("says it again over visits that are still theirs later on, beside the way to move them", () => {
    const { onMoveDay, ...rest } = actions();
    const booked = { ...week, bookings: [visit("b3", "mia", WED, { warning: { reason: "off" } }), visit("b4", "mia", WED, { warning: { reason: "off" } })] };
    render(<WeekGrid week={booked} onMoveDay={onMoveDay} {...rest} onDropTask={vi.fn()} onMove={vi.fn()} />);
    expect(screen.getAllByText(/Day off/)).toHaveLength(2);
    expect(screen.getAllByRole("img", { name: "Needs a look" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Move visits" }));
    expect(onMoveDay).toHaveBeenCalledWith([WED], ["mia"]);
  });

  it("has one way to move them for all the days somebody is off in a row", () => {
    const { onMoveDay, ...rest } = actions();
    const booked = { ...week, bookings: [TUE, WED].map((day) => visit(day, "mia", day, { warning: { reason: "off" } })) };
    render(<WeekGrid week={booked} onMoveDay={onMoveDay} {...rest} onDropTask={vi.fn()} onMove={vi.fn()} />);
    expect(screen.getAllByText(/Day off/)).toHaveLength(2);
    expect(screen.getAllByRole("img", { name: "Needs a look" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Move visits" }));
    expect(onMoveDay).toHaveBeenCalledWith([TUE, WED], ["mia"]);
  });

  it("moves what somebody has on one of their days from their name", () => {
    const { onMoveDay, ...rest } = actions();
    render(<WeekGrid week={week} onMoveDay={onMoveDay} {...rest} onDropTask={vi.fn()} onMove={vi.fn()} />);
    expect(itemsBehind(/^A Ali$|^Ali$/)).toEqual(["Book a task", "Time off"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    choose(/^S Sam$|^Sam$/, "Move visits");
    expect(onMoveDay).toHaveBeenCalledWith([TUE], ["sam"]);
  });

  it("hands over every day that can still move, and none that has been", () => {
    const { onMoveDay, ...rest } = actions();
    const twice = { ...week, today: TUE, bookings: [visit("b0", "sam", MON), visit("b1", "sam", TUE), visit("b2", "sam", WED)] };
    render(<WeekGrid week={twice} onMoveDay={onMoveDay} {...rest} onDropTask={vi.fn()} onMove={vi.fn()} />);
    choose(/^S Sam$|^Sam$/, "Move visits");
    expect(onMoveDay).toHaveBeenCalledWith([TUE, WED], ["sam"]);
  });

  it("draws a crew's visit once, and drags all of them with it", () => {
    const { onBook, ...rest } = actions();
    const [onMove, onDropTask] = [vi.fn(), vi.fn()];
    render(<WeekGrid week={crew} onBook={onBook} {...rest} onDropTask={onDropTask} onMove={onMove} />);
    const card = screen.getByRole("button", { name: /Paint the hall/ });
    fireEvent.click(screen.getByRole("button", { name: "Book Sam, Ali on Thursday, December 10" }));
    expect(onBook).toHaveBeenCalledWith(["sam", "ali"], DAYS[3]);
    const held = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "", dropEffect: "", get types() { return [...held.keys()]; },
      setData: (type: string, value: string) => { held.set(type, value); }, getData: (type: string) => held.get(type) ?? "",
    };
    fireEvent.dragStart(card, { dataTransfer });
    const cell = screen.getByRole("button", { name: "Book Sam, Ali on Thursday, December 10" }).closest("td");
    expect(cell).toBeInstanceOf(HTMLElement);
    fireEvent.drop(cell as HTMLElement, { dataTransfer });
    expect(onMove).toHaveBeenCalledWith(["b1", "b2"], ["sam", "ali"], DAYS[3]);
    held.clear();
    held.set("application/x-loonext-task", "sink");
    fireEvent.drop(cell as HTMLElement, { dataTransfer });
    expect(onDropTask).toHaveBeenCalledWith("sink", ["sam", "ali"], DAYS[3]);
  });
});

describe("what waits for a day", () => {
  it("is one line, with the tasks behind it", () => {
    const onPick = vi.fn();
    const onBookAll = vi.fn();
    render(<ToBookLine week={week} onPick={onPick} onBookAll={onBookAll} />);
    expect(screen.queryByText("Fix the sink")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Book all" }));
    expect(onBookAll).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "2 tasks to book" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix the sink" }));
    expect(onPick).toHaveBeenCalledWith(week.tasks[1]);
  });

  it("shows a warning, folded or open, when one of them is late", () => {
    const late = { ...week, tasks: [task("sink", "Fix the sink", { booked: false, due: "2026-12-04" }), task("roof", "Patch the roof", { booked: false, due: WED })] };
    render(<ToBookLine week={late} onPick={vi.fn()} onBookAll={vi.fn()} />);
    const line = screen.getByRole("button", { name: "Needs a look 2 tasks to book" });
    fireEvent.click(line);
    expect(screen.getByText("Overdue since Fri, Dec 4").querySelector("svg")).toBeInstanceOf(Element);
    expect(screen.getByText("Due Wed, Dec 9").querySelector("svg")).toBeNull();
  });

  it("counts a job that goes on from the week before, with all its days in one press", () => {
    const onBookAll = vi.fn();
    const goes = task("roof", "Patch the roof", { booked: true, goes_on: true, last_day: "2026-12-04", due: WED });
    render(<ToBookLine week={{ ...week, tasks: [goes, task("sink", "Fix the sink", { booked: true })] }} onPick={vi.fn()} onBookAll={onBookAll} />);
    fireEvent.click(screen.getByRole("button", { name: "1 task to book" }));
    expect(screen.getByText("Last visit Fri, Dec 4").isConnected).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(onBookAll).toHaveBeenCalledOnce();
    cleanup();
    render(<ToBookLine week={{ ...week, tasks: [{ ...goes, last_day: WED }] }} onPick={vi.fn()} onBookAll={onBookAll} />);
    fireEvent.click(screen.getByRole("button", { name: "1 task to book" }));
    expect(screen.getByText("Booked until Wed, Dec 9").isConnected).toBe(true);
  });

  it("counts what a customer picked, keeps the ones who are still picking below, and opens the task itself", () => {
    const onPick = vi.fn();
    const heater = task("heater", "Replace the heater", { booked: false, due: "2026-12-04", offer: { picked_at: null, picked: null }, customer_text: { customer: "Maria Alvarez" } });
    const tap = task("tap", "Fix the tap", { booked: false, offer: { picked_at: "2026-12-10T13:00:00Z", picked: { date: "2026-12-10", start: "13:00", end: "15:00" } } });
    const both = { ...week, tasks: [heater, tap, ...week.tasks] };
    const { rerender } = render(<ToBookLine week={both} onPick={onPick} onBookAll={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Needs a look 3 tasks to book" }));
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent.replaceAll(/\s/gu, " "));
    expect(rows).toStrictEqual(["Fix the tapThey picked Thu 1 PM", "Fix the sink", "Patch the roof", "Replace the heaterMaria Alvarez is picking a time"]);
    fireEvent.click(screen.getByRole("button", { name: /Replace the heater/ }));
    expect(onPick).toHaveBeenCalledWith(heater);
    rerender(<ToBookLine week={{ ...week, tasks: [heater] }} onPick={onPick} onBookAll={vi.fn()} />);
    expect(screen.getByRole("button", { name: "1 customer is picking a time" }).isConnected).toBe(true);
    expect(screen.queryByRole("button", { name: /^Book/ })).toBeNull();
    const onBookAll = vi.fn();
    rerender(<ToBookLine week={{ ...week, tasks: [tap] }} onPick={onPick} onBookAll={onBookAll} />);
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(onBookAll).toHaveBeenCalledOnce();
  });

  it("books a single one directly, and isn't there with none", () => {
    const onPick = vi.fn();
    const { rerender, container } = render(<ToBookLine week={{ ...week, tasks: week.tasks.slice(0, 2) }} onPick={onPick} onBookAll={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(onPick).toHaveBeenCalledWith(week.tasks[1]);
    rerender(<ToBookLine week={{ ...week, tasks: week.tasks.slice(0, 1) }} onPick={onPick} onBookAll={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });
});
