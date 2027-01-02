/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";
import type { TaskRepeat } from "@/lib/api/types";
import { chooseOption } from "@/test/simple-select-driver";

import { BookingForm } from "./booking-form";
import type { BookingStart } from "./booking-form";
import type { PlannerBooking, PlannerTask, PlannerWeek } from "./planner-data";

const { apiFetch, company } = vi.hoisted(() => ({ apiFetch: vi.fn(), company: { data: undefined as { timezone: string } | undefined } }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => company }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }), useCompanyId: () => "co_1" }));

const DAYS = Array.from({ length: 14 }, (_, index) => `2026-12-${21 + index}`).map((date) =>
  date > "2026-12-31" ? `2027-01-0${Number(date.slice(-2)) - 31}` : date);
const usual = Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }]));
const booked = (id: string, date: string): PlannerBooking =>
  ({ id, task_id: "paint", assignee_id: "sam", date, start: "09:00", end: "11:00", warning: null });

const week: PlannerWeek = {
  today: "2026-12-22",
  days: DAYS,
  people: ["sam", "mia"].map((id) => ({ id, name: id === "sam" ? "Sam" : "Mia", hours: {}, own_hours: false, time_off: [], days: usual })),
  tasks: [{ id: "paint", title: "Paint the hall", due: null, done: false, booked: true, repeats: false, repeat: null, minutes: null, assignee_ids: ["mia"] }],
  bookings: [booked("b1", "2026-12-23"), booked("b2", "2026-12-24")],
  more_tasks: false,
};

const weekly: TaskRepeat = {
  id: "r1", kind: "schedule", unit: "week", every: 2, weekdays: null, month_day: null, nth: null, nth_weekday: null,
  ends: { kind: "never", on: null, after: null }, paused: false, stopped: false,
};

function open(start: BookingStart, repeats = false, more: PlannerTask[] = [], people = week.people) {
  const onBook = vi.fn();
  const onRemove = vi.fn();
  const onOpenTask = vi.fn();
  const onClose = vi.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Dialog open><BookingForm week={{ ...week, people, tasks: [{ ...week.tasks[0], repeats, repeat: repeats ? weekly : null }, ...more] }} start={start} saving={false} onBook={onBook} onRemove={onRemove} onOpenTask={onOpenTask} onClose={onClose} /></Dialog></QueryClientProvider>);
  return { onBook, onRemove, onOpenTask, onClose };
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** Something in the visit's own menu. */
function pick(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

afterEach(() => {
  cleanup();
  company.data = undefined;
});

describe("booking a task", () => {
  it("says right away that somebody is busy then", () => {
    open({ taskId: "order", assigneeIds: ["sam"], date: "2026-12-23" }, false, [{ ...week.tasks[0], id: "order", title: "Order paint" }]);
    expect(screen.getByRole("status").textContent).toBe("Overlaps Paint the hall");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "12:00" } });
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("offers who is free then, and keeps the time when they go instead", () => {
    const { onBook } = open({ taskId: "order", assigneeIds: ["sam"], date: "2026-12-23" }, false, [{ ...week.tasks[0], id: "order", title: "Order paint" }]);
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "10:30" } });
    press("Replace with Mia");
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByRole("button", { name: /^Replace/ })).toBeNull();
    expect(document.activeElement?.textContent).toBe("Mia");
    press("Book");
    expect(onBook).toHaveBeenCalledWith({ taskId: "order", assigneeIds: ["mia"], dates: ["2026-12-23"], start: "10:30", end: "12:30" }, expect.anything());
  });

  it("marks who can't go where several do, and replaces only them", () => {
    const ana = { ...week.people[1], id: "ana", name: "Ana" };
    const order = { ...week.tasks[0], id: "order", title: "Order paint", assignee_ids: [] };
    const { onBook } = open({ taskId: "order", assigneeIds: ["sam", "ana"], date: "2026-12-23" }, false, [order], [...week.people, ana]);
    expect(screen.getByRole("button", { name: /^Sam/ }).textContent).toBe("Sam");
    expect(screen.getAllByRole("img", { name: "Needs a look" })).toHaveLength(1);
    press("Replace Sam with Mia");
    press("Book");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ assigneeIds: ["mia", "ana"] }), expect.anything());
  });

  it("says whose times they are where the reader's clock says something else", () => {
    company.data = { timezone: "Asia/Tokyo" };
    open({ taskId: "paint" });
    expect(screen.getByText("Japan Standard Time")).toBeInstanceOf(Element);
  });

  it("is ready to book as soon as it opens", () => {
    const { onBook } = open({ taskId: "paint" });
    press("Book");
    expect(onBook).toHaveBeenCalledWith({ taskId: "paint", assigneeIds: ["mia"], dates: ["2026-12-22"], start: "08:00", end: "10:00" }, expect.anything());
  });

  it("offers what was typed when no task matches it", async () => {
    const { onBook } = open({ assigneeIds: ["sam"], date: "2026-12-23" });
    fireEvent.change(await screen.findByPlaceholderText("Search or type a new task"), { target: { value: "Hang the doors" } });
    fireEvent.click(screen.getByRole("option", { name: "Use “Hang the doors”" }));
    press("Book");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ taskId: "Hang the doors", assigneeIds: ["sam"], dates: ["2026-12-23"] }), expect.anything());
  });

  it("lists what is still to book, and finds the rest by name with the day it has", async () => {
    open({ assigneeIds: ["sam"], date: "2026-12-23" }, false, [{ ...week.tasks[0], id: "sink", title: "Fix the sink", booked: false }]);
    const search = await screen.findByPlaceholderText("Search or type a new task");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Fix the sink"]);
    fireEvent.change(search, { target: { value: "paint" } });
    expect(screen.getByRole("option", { name: /Paint the hall/ }).textContent).toBe("Paint the hallBooked Wed, Dec 23");
  });

  it("books a crew for several whole days", () => {
    const { onBook } = open({ taskId: "paint" });
    press("Sam");
    press(/December 23/);
    press(/December 24/);
    press("Book");
    expect(onBook).toHaveBeenCalledWith({
      taskId: "paint", assigneeIds: ["mia", "sam"], dates: ["2026-12-22", "2026-12-23", "2026-12-24"], start: "08:00", end: "17:00",
    }, expect.anything());
  });

  it("keeps the length when the start moves", () => {
    const { onBook } = open({ booking: week.bookings[0] });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "13:30" } });
    press("Save");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ start: "13:30", end: "15:30" }), expect.anything());
  });

  it("moves a visit with one press on the new day or person", () => {
    const { onBook } = open({ booking: week.bookings[0] });
    press(/December 29/);
    press("Mia");
    press("Save");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ assigneeIds: ["mia"], dates: ["2026-12-29"], start: "09:00", end: "11:00" }), expect.anything());
  });

  it("adds a day or person to a visit when asked to", () => {
    const { onBook } = open({ booking: week.bookings[0] });
    pick("Add a day or person");
    press(/December 29/);
    press("Mia");
    press("Save");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ assigneeIds: ["sam", "mia"], dates: ["2026-12-23", "2026-12-29"] }), expect.anything());
  });

  it("books weeks ahead, once those days are known", async () => {
    const later = Array.from({ length: 14 }, (_, index) => `2027-01-${String(4 + index).padStart(2, "0")}`);
    apiFetch.mockResolvedValue({ ...week, days: later, bookings: [], people: week.people.map((person) => ({
      ...person, days: Object.fromEntries(later.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "11:00" }])),
    })) });
    const { onBook } = open({ booking: week.bookings[0] });
    press("Later days");
    press(/January 14/);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.hasAttribute("disabled")).toBe(true);
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
    press("Save");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ dates: ["2027-01-14"] }), expect.objectContaining({ days: expect.arrayContaining(["2027-01-14"]) }));
  });

  it("says so when later days don't load, and tries again", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    open({ taskId: "paint" });
    press("Later days");
    await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeDefined();
  });

  it("can't book a day that has passed", () => {
    open({ taskId: "paint" });
    expect(screen.getByRole("button", { name: /December 21/ }).hasAttribute("disabled")).toBe(true);
  });

  it("books a day before anybody is chosen", () => {
    const { onBook } = open({ taskId: "paint" });
    press("Nobody yet");
    expect(screen.getByRole("button", { name: "Mia" }).getAttribute("aria-pressed")).toBe("false");
    press("Book");
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ assigneeIds: [], dates: ["2026-12-22"] }), expect.anything());
  });

  it("starts with nobody when it was made in that row, whoever is on the task", async () => {
    open({ assigneeIds: [], date: "2026-12-23" });
    fireEvent.click(await screen.findByRole("option", { name: /^Paint the hall/ }));
    expect(screen.getByRole("button", { name: "Nobody yet" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("removes one booking or all of them", () => {
    const { onRemove } = open({ booking: week.bookings[0] });
    pick("Remove this visit");
    expect(onRemove).toHaveBeenLastCalledWith([week.bookings[0]], false);
    pick("Remove all 2 visits");
    expect(onRemove).toHaveBeenLastCalledWith(week.bookings, false);
  });

  it("makes the task repeat from the visit, unless it already does", () => {
    const { onBook } = open({ booking: week.bookings[0] });
    press("Repeat");
    chooseOption(screen.getByLabelText("Repeat"), "tasks.everyTwoWeeks");
    press("Save");
    expect(onBook).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: "paint", repeat: expect.objectContaining({ unit: "week", every: 2 }) as unknown }), expect.anything(),
    );
    cleanup();
    const { onOpenTask } = open({ taskId: "paint" }, true);
    expect(screen.queryByLabelText("Repeat")).toBeNull();
    press("Repeats every 2 weeks");
    expect(onOpenTask).toHaveBeenCalledWith("paint");
  });

  it("leads to the task from its name", () => {
    const { onOpenTask } = open({ booking: week.bookings[0] });
    press(week.tasks[0].title);
    expect(onOpenTask).toHaveBeenCalledWith("paint");
    // Not while there is something to save, which would be lost.
    const from = screen.getByLabelText("From");
    const { value } = from as HTMLInputElement;
    fireEvent.change(from, { target: { value: "15:00" } });
    expect(screen.queryByRole("button", { name: week.tasks[0].title })).toBeNull();
    expect(screen.getByRole("heading", { name: week.tasks[0].title }).textContent).toBe(week.tasks[0].title);
    fireEvent.change(from, { target: { value } });
    expect(screen.queryByRole("button", { name: week.tasks[0].title })).not.toBeNull();
  });

  it("changes the visits after this one only when asked, and only for a task that repeats", () => {
    open({ booking: week.bookings[0] });
    expect(screen.queryByRole("checkbox")).toBeNull();
    cleanup();
    const { onBook, onRemove } = open({ booking: week.bookings[0] }, true);
    press("Save");
    expect(onBook.mock.lastCall?.[0]).not.toHaveProperty("later");
    fireEvent.click(screen.getByRole("checkbox", { name: "Change the later visits too" }));
    press("Save");
    expect(onBook).toHaveBeenLastCalledWith(expect.objectContaining({ later: true }), expect.anything());
    // Removing says which it means, whatever is ticked for saving.
    pick("Remove this visit");
    expect(onRemove).toHaveBeenLastCalledWith([week.bookings[0]], false);
    pick("Remove this and later visits");
    expect(onRemove).toHaveBeenLastCalledWith([week.bookings[0]], true);
  });
});
