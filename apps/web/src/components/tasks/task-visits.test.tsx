// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TaskVisits } from "./task-visits";
import { crewsDiffer, crewsNameEverybody, visitsAhead } from "./visits-ahead";

afterEach(cleanup);

const clock = { now: new Date("2026-12-28T12:00:00Z"), timeZone: "America/Los_Angeles" };
const morningOf = (day: number) => new Date(Date.UTC(2026, 11, day, 16)).toISOString();
const visitOn = (day: number, ...assignee_ids: string[]) => ({ id: `b${day}`, starts_at: morningOf(day), assignee_ids });

function show(days: number[], props: Partial<ComponentProps<typeof TaskVisits>> = {}) {
  const onBook = vi.fn();
  render(
    <TaskVisits
      task={{ scheduled_at: morningOf(days[0]), done: false }}
      visits={days.map((day) => visitOn(day, "sam"))}
      clock={clock}
      marks={<span>Confirmed</span>}
      onBook={onBook}
      {...props}
    />,
  );
  return onBook;
}

const lines = () => screen.getAllByRole("button").map((button) => button.textContent?.replaceAll("\u202F", " ").replace(" PST", ""));

describe(TaskVisits, () => {
  it("gives each visit still ahead a line that opens that visit", () => {
    const onBook = show([29, 30, 31]);
    expect(lines()).toStrictEqual(["Booked tomorrow 8 AM", "Wed 8 AM", "Thu 8 AM"]);
    fireEvent.click(screen.getByRole("button", { name: /^Wed/u }));
    expect(onBook).toHaveBeenCalledExactlyOnceWith({ id: "b30", date: "2026-12-30", time: "08:00" });
  });

  it("says who goes where that isn't the same people every time", () => {
    show([29], {
      visits: [visitOn(29, "sam", "dana"), visitOn(30, "dana"), visitOn(31)],
      crewText: (ids) => ids.join(" and ") || "nobody yet",
    });
    expect(lines()).toStrictEqual(["Booked tomorrow 8 AM, sam and dana", "Wed 8 AM, dana", "Thu 8 AM, nobody yet"]);
  });

  it("keeps a long job short until the rest is asked for", () => {
    show([28, 29, 30, 31, 32, 33]);
    expect(lines()).toStrictEqual(["Booked today 8 AM", "Tomorrow 8 AM", "Wed 8 AM", "Show 3 more"]);
    fireEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
    expect(lines()).toHaveLength(6);
  });

  it("never folds away the first visit nobody is going to", () => {
    const visits = [28, 29, 30, 31].map((day) => visitOn(day, "sam")).concat(visitOn(32), visitOn(33), visitOn(34, "sam"));
    show([28], { visits, crewText: (ids) => ids.join(" and ") || "nobody yet" });
    expect(lines()).toStrictEqual(["Booked today 8 AM, sam", "Tomorrow 8 AM, sam", "Wed 8 AM, sam", "Fri 8 AM, nobody yet", "Show 3 more"]);
  });

  it("offers another booking once the last visit is over", () => {
    const onBook = show([21], { visits: [] });
    fireEvent.click(screen.getByRole("button", { name: "Book again" }));
    expect(onBook).toHaveBeenCalledExactlyOnceWith();
  });

  it("can only be read by somebody who can't book", () => {
    show([29, 30], { onBook: undefined });
    expect(screen.queryAllByRole("button")).toStrictEqual([]);
    expect(screen.getByRole("list").textContent).toContain("Wed");
  });
});

const task = { scheduled_at: morningOf(29), done: false, assigned_user_id: "sam", assignee_ids: ["sam", "dana"] };

describe(visitsAhead, () => {
  it("knows the next visit when the server sends none, and none once the task is done or the day has passed", () => {
    expect(visitsAhead(task, clock)).toStrictEqual([{ starts_at: morningOf(29), assignee_ids: ["sam", "dana"] }]);
    expect(visitsAhead({ ...task, done: true, visits: [visitOn(29, "sam")] }, clock)).toStrictEqual([]);
    expect(visitsAhead({ ...task, scheduled_at: morningOf(21), visits: [] }, clock)).toStrictEqual([]);
  });
});

describe(crewsDiffer, () => {
  it("is so when somebody on the task misses a visit", () => {
    expect(crewsDiffer(task, [visitOn(29, "dana", "sam"), visitOn(30, "sam", "dana")])).toBe(false);
    expect(crewsDiffer(task, [visitOn(29, "dana", "sam"), visitOn(30, "sam")])).toBe(true);
    expect(crewsDiffer(task, [visitOn(29)])).toBe(true);
  });

  it("is so when nobody is going at all, which has to be said", () => {
    expect(crewsDiffer({ ...task, assigned_user_id: null, assignee_ids: [] }, [visitOn(29)])).toBe(true);
  });
});

describe(crewsNameEverybody, () => {
  it("is so when each person goes at least once, on a visit that shows", () => {
    expect(crewsNameEverybody(task, [visitOn(29, "sam"), visitOn(30, "dana")])).toBe(true);
    expect(crewsNameEverybody(task, [visitOn(29, "sam")])).toBe(false);
    const long = [28, 29, 30, 31, 32].map((day) => visitOn(day, "sam"));
    expect(crewsNameEverybody(task, [...long, visitOn(33, "dana")])).toBe(false);
    expect(crewsNameEverybody({ ...task, assignee_ids: ["sam"] }, [...long, visitOn(33)])).toBe(true);
  });
});
