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
  today: "2026-12-07", days: ["2026-12-07", "2026-12-08"], more_tasks: false, bookings: [],
  people: ["Mia", "Sam"].map((name) => ({ id: name.toLowerCase(), name, hours: {}, own_hours: false, time_off: [], days: {} })),
  tasks: ["paint", "sink"].map((id) => ({
    id, title: id, due: null, done: false, booked: false, repeats: false, minutes: null, assignee_ids: [], customer_text: null,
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
    await expect(screen.findAllByText("Tue, Dec 8, 9 – 11 AM")).resolves.toHaveLength(2);
    expect(asked()).toEqual({ from: "2026-12-07", people: undefined });
    expect(screen.getByText("1 task has no room in these two weeks.").isConnected).toBe(true);
    fireEvent.click(button("Book 2 visits"));
    expect(onBook).toHaveBeenCalledWith({ save: filled.save, remove: [], texts: ["paint", "sink"] }, "2 visits booked.");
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
    await waitFor(() => expect(asked()).toEqual({ from: "2026-12-07", people: "sam,mia" }));
  });

  it("doesn't ask who goes when every task has somebody", async () => {
    apiFetch.mockResolvedValue({ ...filled, people: null });
    open();
    await screen.findByText("Paint the hall");
    expect(screen.queryByText("Who does the tasks nobody is on")).toBeNull();
  });

  it("says so when it can't be worked out, and tries again", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    open();
    await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeDefined();
    expect(button("Book 0 visits").hasAttribute("disabled")).toBe(true);
  });
});
