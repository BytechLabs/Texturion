/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";

import { FillWeekForm } from "./fill-week-form";
import type { PlannerWeek } from "./planner-data";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }) }));

const week: PlannerWeek = {
  today: "2026-12-07", days: Array.from({ length: 14 }, (_, day) => `2026-12-${String(7 + day).padStart(2, "0")}`), more_tasks: false, bookings: [],
  people: ["Mia", "Sam"].map((name) => ({ id: name.toLowerCase(), name, hours: {}, own_hours: false, time_off: [], days: {} })),
  tasks: ["paint", "sink"].map((id) => ({
    id, title: id, due: null, done: false, booked: false, repeats: false, repeat: null, minutes: null, assignee_ids: [], customer_text: null,
  })),
};
const saved = (task_id: string, assignee_id: string) =>
  ({ id: `b-${task_id}`, task_id, assignee_id, date: "2026-12-08", start: "09:00", end: "11:00" });
const visit = (task_id: string, title: string, person: string) =>
  ({ task_id, title, date: "2026-12-08", start: "09:00", end: "11:00", assignee_ids: [person] });
const filled = {
  people: ["sam"], visits: [visit("paint", "Paint the hall", "sam"), visit("sink", "Fix the sink", "mia")],
  save: [saved("paint", "sam"), saved("sink", "mia")], texts: ["paint", "sink"], left: 1,
};

function open() {
  const onBook = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Dialog open><FillWeekForm week={week} from="2026-12-07" saving={false} onBook={onBook} /></Dialog>
    </QueryClientProvider>,
  );
  return onBook;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const asked = () => apiFetch.mock.calls.map(([, options]) => (options as { searchParams: object }).searchParams).at(-1);

describe("booking everything that waits", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue(filled);
  });
  afterEach(cleanup);

  it("shows when each visit is and who goes, then books them in one press", async () => {
    const onBook = open();
    await expect(screen.findByText("Tue, Dec 8")).resolves.toBeDefined();
    expect(asked()).toEqual({ from: "2026-12-07", people: undefined, carry: true });
    expect(screen.getByText("9 – 11 AM, Sam").isConnected).toBe(true);
    fireEvent.click(button("Book 2 visits"));
    expect(onBook).toHaveBeenCalledWith({ save: filled.save, remove: [], texts: ["paint", "sink"] }, "2 visits booked.");
  });

  it("puts a job that goes on first, as one line for days alike, and leaves out all of it at once", async () => {
    const day = (date: string, ...assignee_ids: string[]) =>
      ({ task_id: "house", title: "Paint the house", date, start: "08:00", end: "16:00", assignee_ids, carried: true });
    const visits = [day("2026-12-07", "mia", "sam"), day("2026-12-08", "mia", "sam"), day("2026-12-09", "sam"), day("2026-12-11", "sam")];
    const save = visits.map(({ date }) => ({ ...saved("house", "sam"), id: date, date }));
    apiFetch.mockResolvedValue({ ...filled, visits: [...visits, ...filled.visits], save: [...save, ...filled.save] });
    const onBook = open();
    const section = await screen.findByRole("region", { name: /^Dec 7\s–\s11, same as the week before$/ });
    const lines = [...section.querySelectorAll("label span span")].map((line) => line.textContent.replaceAll(/\s/gu, " "));
    expect(lines).toStrictEqual(["Paint the house", "Mon – Tue, 8 AM – 4 PM, Mia and Sam", "Wed and Fri, 8 AM – 4 PM, Sam"]);
    expect(button("Book 6 visits").isConnected).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Paint the house/ }));
    fireEvent.click(button("Book 2 visits"));
    expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ save: filled.save }), "2 visits booked.");
  });

  it("says what only fits in the week after, before and after it is booked", async () => {
    const later = { ...filled.visits[0], date: "2026-12-15" };
    apiFetch.mockResolvedValue({ ...filled, visits: [filled.visits[1], later] });
    const onBook = open();
    const section = await screen.findByRole("region", { name: "Dec 15, the week after" });
    expect(section.textContent.replaceAll(/\s/gu, " ")).toContain("Paint the hallTue, 9 – 11 AM, Sam");
    fireEvent.click(button("Book 2 visits"));
    expect(onBook).toHaveBeenLastCalledWith(expect.anything(), "2 visits booked, 1 of them the week after.");
    fireEvent.click(screen.getByRole("checkbox", { name: /Fix the sink/ }));
    fireEvent.click(button("Book 1 visit"));
    expect(onBook).toHaveBeenLastCalledWith(expect.anything(), "1 visit booked for the week after.");
  });

  it("leaves out what is unticked, and can leave the customers alone", async () => {
    const onBook = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Fix the sink/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Text the customers about their visit" }));
    fireEvent.click(button("Book 1 visit"));
    expect(onBook).toHaveBeenCalledWith(
      { save: [saved("paint", "sam")], remove: [], reminders: [{ task_id: "paint", on: false }] }, "1 visit booked.",
    );
  });

  it("shares the tasks nobody is on between the people chosen, always at least one", async () => {
    open();
    await screen.findByText("Paint the hall");
    expect(button("Sam").getAttribute("aria-pressed")).toBe("true");
    expect(button("Sam").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Mia"));
    await waitFor(() => expect(asked()).toEqual({ from: "2026-12-07", people: "sam,mia", carry: true }));
  });

  it("doesn't ask who goes when every task has somebody", async () => {
    apiFetch.mockResolvedValue({ ...filled, people: null });
    open();
    await screen.findByText("Paint the hall");
    expect(screen.queryByText("Share the tasks nobody is on between")).toBeNull();
  });

  it("names what has no room, with nothing to tick", async () => {
    apiFetch.mockResolvedValue({ ...filled, visits: [filled.visits[0]] });
    open();
    await screen.findByText("No room in these two weeks");
    expect(screen.getByRole("region", { name: "No room in these two weeks" }).textContent).toContain("sink");
    expect(screen.queryByRole("checkbox", { name: /sink/ })).toBeNull();
  });

  it("says so when it can't be worked out, and tries again", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    open();
    await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeDefined();
    expect(button("Book 0 visits").hasAttribute("disabled")).toBe(true);
  });
});
