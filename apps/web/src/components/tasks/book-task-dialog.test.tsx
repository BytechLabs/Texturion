// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { BookTaskDialog, visitAhead } from "./book-task-dialog";
import { dayKey, mondayOf, shiftDay, todayInZone } from "./day-keys";

const { apiFetch, openTask, toastError } = vi.hoisted(() => ({ apiFetch: vi.fn(), openTask: vi.fn(), toastError: vi.fn() }));

vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "co-1",
  useActiveCompany: () => ({ companyId: "co-1", userId: "dana", role: "owner" }),
}));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError, dismiss: vi.fn(), custom: vi.fn() }) }));

const today = dayKey(todayInZone(new Date(), "UTC"));
const days = Array.from({ length: 14 }, (_, index) => shiftDay(mondayOf(today), index));
const open = { off: false, start: "08:00", end: "17:00", free: "08:00" };
const week = {
  today,
  days,
  people: ["Dana", "Sam"].map((name) => ({
    id: name.toLowerCase(), name, hours: {}, own_hours: false, time_off: [], days: Object.fromEntries(days.map((day) => [day, open])),
  })),
  tasks: [{ id: "t1", title: "Repipe the bath", due: null, done: false, booked: false, minutes: null, assignee_ids: ["sam"], customer_text: null, repeats: false, repeat: null }],
  bookings: [],
};

let saving: () => Promise<unknown>;

beforeEach(() => {
  saving = () => Promise.resolve({ week, undo: { save: [], remove: ["b1"] } });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, options: { method?: string } = {}) => {
    if (options.method === "PUT") return saving();
    return Promise.resolve(path === "/v1/planner" ? week : { timezone: "UTC" });
  });
});
afterEach(() => {
  cleanup();
  toastError.mockReset();
});

function show(props: Partial<ComponentProps<typeof BookTaskDialog>> = {}) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BookTaskDialog taskId="t1" {...props} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

it("books the task where it was found, and closes once it is saved", async () => {
  const onClose = show();
  fireEvent.click(await screen.findByRole("button", { name: "Book" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  const [, sent] = apiFetch.mock.calls.find(([, options]) => options?.method === "PUT") ?? [];
  expect(sent.body.save).toMatchObject([{ task_id: "t1", assignee_id: "sam" }]);
});

it("keeps what was chosen when it can't be saved", async () => {
  saving = () => Promise.reject(new ApiError("internal_error", "Couldn't save that.", 500));
  const onClose = show();
  fireEvent.click(await screen.findByRole("button", { name: "Book" }));
  await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't save that."));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Book" })).toBeInstanceOf(Element);
});

describe("a visit that is booked", () => {
  const visit = { date: shiftDay(today, 1), time: "13:00" };
  const booking = { id: "b1", task_id: "t1", assignee_id: "sam", date: visit.date, start: "13:00", end: "15:00", warning: null };
  const morning = { ...booking, id: "b0", start: "08:00", end: "09:00" };
  const bookedWeek = { ...week, tasks: [{ ...week.tasks[0], booked: true }], bookings: [morning, booking] };

  function answer(planned: object) {
    apiFetch.mockImplementation((path: string, options: { method?: string } = {}) => {
      if (options.method === "PUT") return saving();
      return Promise.resolve(path === "/v1/planner" ? planned : { timezone: "UTC" });
    });
  }
  const sentBody = () => {
    const [, sent] = apiFetch.mock.calls.find(([, options]) => options?.method === "PUT") ?? [];
    return sent.body;
  };

  it("is changed, not booked a second time", async () => {
    answer(bookedWeek);
    const onClose = show({ visit });
    fireEvent.click(await screen.findByRole("button", { name: "Dana" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(sentBody()).toMatchObject({ save: [{ id: "b1", assignee_id: "dana", start: "13:00" }], remove: [] });
  });

  it("can be taken off", async () => {
    answer(bookedWeek);
    const onClose = show({ visit });
    fireEvent.keyDown(await screen.findByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove this visit" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(sentBody()).toMatchObject({ save: [], remove: ["b1"] });
  });

  it("stays the one being changed when the week no longer has it", async () => {
    answer(bookedWeek);
    saving = () => new Promise(() => {});
    show({ visit });
    fireEvent.click(await screen.findByRole("button", { name: "Dana" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "15:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sentBody()).toMatchObject({ save: [{ id: "b1", start: "15:00" }] }));
    expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
  });

  it("is booked again when somebody else took it off in the meantime", async () => {
    answer({ ...week });
    show({ visit });
    await expect(screen.findByRole("button", { name: "Book" })).resolves.toBeInstanceOf(Element);
  });

  it("gets another day after the last one: the same people and hours, on a day they work", async () => {
    // Off the day after, and a day of rest after that.
    const [off, rest, free] = [1, 2, 3].map((later) => shiftDay(visit.date, later));
    const sam = { ...week.people[1], days: { ...week.people[1].days, [off]: { ...open, off: true }, [rest]: { ...open, rest: true }, [free]: open } };
    answer({ ...bookedWeek, days: [...new Set([...days, off, rest, free])], people: [week.people[0], sam] });
    show({ after: visit });
    const book = await screen.findByRole("button", { name: "Book" });
    // It is one more day of the same job.
    expect(screen.queryByLabelText("Repeat")).toBeNull();
    fireEvent.click(book);
    await waitFor(() => expect(sentBody()).toMatchObject({ save: [{ task_id: "t1", assignee_id: "sam", date: free, start: "13:00", end: "15:00" }], remove: [] }));
    expect(["b0", "b1"]).not.toContain(sentBody().save[0].id);
  });

  it("only takes another person on the task's own page, which adds the day itself", async () => {
    answer(bookedWeek);
    show({ visit, isOnItsPage: true });
    fireEvent.keyDown(await screen.findByRole("button", { name: "More actions" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Add a person" }));
    fireEvent.click(screen.getByRole("button", { name: "Dana" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sentBody().save.map((saved: { assignee_id: string }) => saved.assignee_id).toSorted()).toEqual(["dana", "sam"]));
  });

  it("leads to its page only when that isn't right behind it", async () => {
    answer(bookedWeek);
    show({ visit, isOnItsPage: true });
    await screen.findByRole("button", { name: "Save" });
    expect(screen.queryByRole("button", { name: "Repipe the bath" })).toBeNull();
    cleanup();
    show({ visit });
    fireEvent.click(await screen.findByRole("button", { name: "Repipe the bath" }));
    expect(openTask).toHaveBeenCalledWith("t1");
  });

  it.each([
    ["one still to come", { scheduled_at: "2026-12-28T21:00:00Z", done: false }, { date: "2026-12-28", time: "13:00" }],
    ["one that is over", { scheduled_at: "2026-12-26T21:00:00Z", done: false }, undefined],
    ["one on a task that is done", { scheduled_at: "2026-12-28T21:00:00Z", done: true }, undefined],
    ["no visit", { scheduled_at: null, done: false }, undefined],
  ])("is on the business's clock: %s", (_, task, expected) => {
    expect(visitAhead(task, { now: new Date("2026-12-27T20:00:00Z"), timeZone: "America/Los_Angeles" })).toEqual(expected);
  });
});

it("says so when the week can't be read, and tries again", async () => {
  let reads = 0;
  apiFetch.mockImplementation((path: string) => {
    if (path !== "/v1/planner") return Promise.resolve({ timezone: "UTC" });
    reads += 1;
    return reads === 1 ? Promise.reject(new ApiError("internal_error", "No", 500)) : Promise.resolve(week);
  });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await expect(screen.findByRole("button", { name: "Book" })).resolves.toBeInstanceOf(Element);
});
