// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { BookTaskDialog } from "./book-task-dialog";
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

function show() {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BookTaskDialog taskId="t1" onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

it("books the task where it was found, and closes once it is saved", async () => {
  const onClose = show();
  fireEvent.click(await screen.findByRole("button", { name: "Book" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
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

it("says so when the week can't be read, and tries again", async () => {
  apiFetch.mockImplementationOnce(() => Promise.resolve({ timezone: "UTC" }));
  let reads = 0;
  apiFetch.mockImplementation((path: string) => {
    if (path !== "/v1/planner") return Promise.resolve({ timezone: "UTC" });
    reads += 1;
    return reads === 1 ? Promise.reject(new ApiError("internal_error", "No", 500)) : Promise.resolve(week);
  });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Book" })).toBeInstanceOf(Element);
});
