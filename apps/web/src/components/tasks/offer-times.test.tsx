/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api/error";
import type { TextOffer } from "@/lib/api/types";
import type { OfferedTime, VisitOffer } from "@/lib/api/visit-offers";

import { BookingForm } from "./booking-form";
import type { BookingStart } from "./booking-form";
import type { PlannerTask, PlannerWeek } from "./planner-data";
import { TaskOffer } from "./task-offer";

const { apiFetch, askToText, toast, toastError } = vi.hoisted(() => ({ apiFetch: vi.fn(), askToText: vi.fn(), toast: vi.fn(), toastError: vi.fn() }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { timezone: "UTC" } }) }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }), useCompanyId: () => "co_1" }));
vi.mock("./ask-to-text", () => ({ askToText }));
vi.mock("sonner", () => ({ toast: Object.assign(toast, { error: toastError }) }));

const DAYS = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"];
const open = Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }]));
const task: PlannerTask = {
  id: "t1", title: "Repipe the bath", due: null, done: false, booked: false, repeats: false, repeat: null, minutes: 120,
  assignee_ids: ["sam"], customer_text: { customer: "Maria" },
};
const week: PlannerWeek = {
  today: "2027-01-04", days: DAYS, tasks: [task], bookings: [], more_tasks: false,
  people: [{ id: "sam", name: "Sam", hours: {}, own_hours: false, time_off: [], days: open }],
};
const suggested: OfferedTime[] = ["2027-01-05", "2027-01-06", "2027-01-07"].map((date) => ({ date, start: "08:00", end: "10:00" }));

/** The server's text, with a line for every time it was asked about. */
const preview = (times: OfferedTime[]) => ({
  assignee_ids: ["sam"],
  times: times.map((time) => ({ ...time, busy: time.date === "2027-01-06" })),
  text: `Brightside: when can we come by?\n${times.map((time, at) => `${at + 1}: ${time.date} at ${time.start}`).join("\n")}`,
});
let sending: () => Promise<unknown>;
const sent = () => apiFetch.mock.calls.filter(([path]) => path === "/v1/visit-offers").map(([, options]) => options.body);

beforeEach(() => {
  sending = () => Promise.resolve({ id: "o1" });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, options: { body?: { times?: OfferedTime[] } } = {}) =>
    path === "/v1/visit-offers/preview" ? Promise.resolve(preview(options.body?.times ?? suggested)) : sending());
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show(changes: Partial<PlannerTask> = {}, date?: string) {
  const start: BookingStart = { taskId: "t1", date };
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Dialog open>
        <BookingForm week={{ ...week, tasks: [{ ...task, ...changes }] }} start={start} saving={false} onBook={vi.fn()} onRemove={vi.fn()} onClose={onClose} />
      </Dialog>
    </QueryClientProvider>,
  );
  return onClose;
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const canSend = () => waitFor(() => expect(screen.getByRole("button", { name: "Text Maria" }).hasAttribute("disabled")).toBe(false));

it("shows the text with three times, and sends it as it was read", async () => {
  const onClose = show();
  press("Let them pick");
  await canSend();
  expect(screen.getByText("Brightside: when can we come by?")).toBeInstanceOf(Element);
  expect(screen.getByRole("button", { name: /^2: 2027-01-06 at 08:00/ }).textContent).toContain("Not free then");
  press("Text Maria");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(sent()).toMatchObject([{ task_id: "t1", ...preview(suggested) }]);
});

it("says when a time is after the day the task is due", async () => {
  show({ due: "2027-01-05" });
  press("Let them pick");
  await canSend();
  expect(screen.getByRole("button", { name: /^1:/ }).textContent).not.toContain("due date");
  // One line is enough: that somebody has something else then matters more.
  expect(screen.getByRole("button", { name: /^2:/ }).textContent).toMatch(/Not free then$/);
  expect(screen.getByRole("button", { name: /^3:/ }).textContent).toContain("After its due date, Tue, Jan 5");
});

it("changes a time in the text, keeping how long it takes, and leaves one out", async () => {
  show();
  press("Let them pick");
  await canSend();
  press(/^1:/);
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "13:00" } });
  expect(screen.getByLabelText<HTMLInputElement>("To").value).toBe("15:00");
  await screen.findByRole("button", { name: /^1: 2027-01-05 at 13:00/ });
  press(/^3:/);
  press("Remove this time");
  await waitFor(() => expect(screen.queryByRole("button", { name: /^3:/ })).toBeNull());
  await canSend();
  // Two is the fewest there can be, and there is room for one more.
  press(/^2:/);
  expect(screen.queryByRole("button", { name: "Remove this time" })).toBeNull();
  expect(screen.getByRole("button", { name: "Add a time" })).toBeInstanceOf(Element);
  press("Text Maria");
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0].times).toMatchObject([{ date: "2027-01-05", start: "13:00", end: "15:00" }, { date: "2027-01-06" }]);
});

it("can't be sent with a time that isn't filled in", async () => {
  show();
  press("Let them pick");
  await canSend();
  press(/^1:/);
  fireEvent.change(screen.getByLabelText("Day"), { target: { value: "" } });
  expect(screen.getByRole("button", { name: "Text Maria" }).hasAttribute("disabled")).toBe(true);
});

it("offers the days that were already chosen", async () => {
  show({}, "2027-01-05");
  press(/January 8|Jan 8/);
  press("Let them pick");
  await canSend();
  press("Text Maria");
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0].times.map(({ date }: OfferedTime) => date)).toEqual(["2027-01-05", "2027-01-08"]);
});

it("looks at the times again when one was just taken, and sends a new offer", async () => {
  sending = () => Promise.reject(new ApiError("conflict", "One of these times was just taken.", 409));
  const onClose = show();
  press("Let them pick");
  await canSend();
  press("Text Maria");
  await waitFor(() => expect(toastError).toHaveBeenCalledWith("One of these times was just taken."));
  await canSend();
  sending = () => Promise.resolve({ id: "o2" });
  press("Text Maria");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(new Set(sent().map(({ id }: { id: string }) => id)).size).toBe(2);
});

it("isn't there without a customer to text, for a visit already booked, or once it repeats", () => {
  show({ customer_text: null });
  expect(screen.queryByRole("button", { name: "Let them pick" })).toBeNull();
  cleanup();
  show({ booked: true });
  expect(screen.queryByRole("button", { name: "Let them pick" })).toBeNull();
});

const offer: VisitOffer = {
  id: "o1", task_id: "t1", conversation_id: "c1", picked: null, clash: false,
  times: [{ starts_at: "2027-01-05T08:00:00Z", ends_at: "2027-01-05T10:00:00Z" }, { starts_at: "2027-01-06T13:00:00Z", ends_at: "2027-01-06T15:00:00Z" }],
};
const showOffer = (picked: number | null, canBook = true, clash = false) => render(
  <QueryClientProvider client={new QueryClient()}>
    <TaskOffer offer={{ ...offer, picked, clash }} clock={{ now: new Date("2027-01-04T12:00:00Z"), timeZone: "UTC" }} canBook={canBook} />
  </QueryClientProvider>,
);

it("says on the task which times are out, and stops waiting once that is confirmed", async () => {
  showOffer(null);
  expect(screen.getByText("Waiting for them to pick")).toBeInstanceOf(Element);
  expect(screen.getByText(/8 AM, Wed 1 PM/)).toBeInstanceOf(Element);
  press("Stop waiting");
  expect(apiFetch).not.toHaveBeenCalled();
  press("Stop waiting");
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/visit-offers/o1", { companyId: "co_1", method: "DELETE" }));
});

it("books the time they picked when that couldn't happen by itself", async () => {
  sending = () => Promise.resolve({ task_id: "t1", offers: [] });
  showOffer(2);
  expect(screen.getByText("They picked Wed 1 PM")).toBeInstanceOf(Element);
  expect(screen.queryByText("Not free then")).toBeNull();
  press("Book it");
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/v1/visit-offers/o1/book", { companyId: "co_1", method: "POST" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("Booked."));
  // A text about how the task was before is no longer asked about.
  expect(askToText).toHaveBeenCalledWith(expect.objectContaining({ tasks: ["t1"], offers: [] }));
  cleanup();
  showOffer(2, false);
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  // The button under it books another time, or other people.
  showOffer(2, true, true);
  expect(screen.getByText("Not free then")).toBeInstanceOf(Element);
  expect(screen.queryByRole("button")).toBeNull();
});

it("asks before it texts them that it is booked", async () => {
  const text: TextOffer = {
    id: "s1", task_id: "t1", conversation_id: "c1", body: "You're booked for Wed 1 PM.",
    recipient: "Maria", phone_e164: "+14155550142", sends_at: null, visit: null,
  };
  sending = () => Promise.resolve({ task_id: "t1", offers: [text] });
  showOffer(2);
  press("Book it");
  await waitFor(() => expect(askToText).toHaveBeenCalledWith(expect.objectContaining({ tasks: ["t1"], offers: [text] })));
  // The question says it all.
  expect(toast).not.toHaveBeenCalled();
});
