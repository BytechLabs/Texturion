// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { TaskVisits } from "./task-visits";

afterEach(cleanup);

const clock = { now: new Date("2026-12-28T12:00:00Z"), timeZone: "America/Los_Angeles" };
const morningOf = (day: number) => new Date(Date.UTC(2026, 11, day, 16)).toISOString();

function show(days: number[], props: Partial<ComponentProps<typeof TaskVisits>> = {}) {
  const onBook = vi.fn();
  const visits = days.map((day) => morningOf(day));
  render(<TaskVisits task={{ scheduled_at: visits[0], visits, done: false }} clock={clock} marks={<span>Confirmed</span>} onBook={onBook} {...props} />);
  return onBook;
}

const lines = () => screen.getAllByRole("button").map((button) => button.textContent?.replaceAll("\u202F", " ").replace(" PST", ""));

it("gives each visit still ahead a line that opens that visit", () => {
  const onBook = show([29, 30, 31]);
  expect(lines()).toStrictEqual(["Booked tomorrow 8 AM", "Wed 8 AM", "Thu 8 AM"]);
  fireEvent.click(screen.getByRole("button", { name: /^Wed/u }));
  expect(onBook).toHaveBeenCalledExactlyOnceWith({ date: "2026-12-30", time: "08:00" });
});

it("keeps a long job short until the rest is asked for", () => {
  show([28, 29, 30, 31, 32, 33]);
  expect(lines()).toStrictEqual(["Booked today 8 AM", "Tomorrow 8 AM", "Wed 8 AM", "Show 3 more"]);
  fireEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
  expect(lines()).toHaveLength(6);
});

it("shows the next visit when the server sends no others", () => {
  show([], { task: { scheduled_at: morningOf(30), done: false } });
  expect(lines()).toStrictEqual(["Booked Wed 8 AM"]);
});

it("offers another booking once the last visit is over", () => {
  const onBook = show([], { task: { scheduled_at: morningOf(21), visits: [], done: false } });
  fireEvent.click(screen.getByRole("button", { name: "Book again" }));
  expect(onBook).toHaveBeenCalledExactlyOnceWith();
});

it("can only be read by somebody who can't book", () => {
  show([29, 30], { onBook: undefined });
  expect(screen.queryAllByRole("button")).toStrictEqual([]);
  expect(screen.getByRole("list").textContent).toContain("Wed");
});
