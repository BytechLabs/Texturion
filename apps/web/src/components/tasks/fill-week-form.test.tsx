/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FillWeekForm } from "./fill-week-form";
import type { PlannerWeek } from "./planner-data";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }) }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));

const week: PlannerWeek = {
  today: "2026-12-07", days: Array.from({ length: 14 }, (_, day) => `2026-12-${String(7 + day).padStart(2, "0")}`), more_tasks: false, bookings: [],
  people: ["Mia", "Sam"].map((name) => ({ id: name.toLowerCase(), name, hours: {}, own_hours: false, time_off: [], days: {} })),
  tasks: ["paint", "sink"].map((id) => ({
    id, title: id, due: null, done: false, booked: false, repeats: false, repeat: null, minutes: null, assignee_ids: [],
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

function open(shown = week, onClose = vi.fn()) {
  const onBook = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FillWeekForm week={shown} from="2026-12-07" saving={false} onBook={onBook} onClose={onClose} />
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
    const lines = [...section.querySelectorAll("li div > span")].map((line) => line.textContent.replaceAll(/\s/gu, " "));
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

  it("leaves out what is unticked", async () => {
    const onBook = open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Fix the sink/ }));
    fireEvent.click(button("Book 1 visit"));
    expect(onBook).toHaveBeenCalledWith(
      { save: [saved("paint", "sam")], remove: [], texts: ["paint"] }, "1 visit booked.",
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

  describe("changing one before it is booked", () => {
    const working = { off: false, start: "08:00", end: "17:00", free: "08:00" };
    const planner: PlannerWeek = {
      ...week, people: week.people.map((person) => ({ ...person, days: Object.fromEntries(week.days.map((day) => [day, working])) })),
    };
    const day = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
    const inList = (name: string) => screen.findByRole("region", { name });
    const plain = (element: HTMLElement) => element.textContent.replaceAll(/\s/gu, " ");

    it("moves it to another day, at the time that is free beside the others", async () => {
      apiFetch.mockResolvedValue({ ...filled, visits: [filled.visits[0], { ...filled.visits[1], date: "2026-12-10", start: "08:00", end: "10:00", assignee_ids: ["sam"] }] });
      const onBook = open(planner);
      fireEvent.click(await screen.findByRole("button", { name: /Paint the hall/ }));
      // As it was worked out, until another day is pressed.
      expect(screen.getByLabelText<HTMLInputElement>("From").value).toBe("09:00");
      expect(screen.queryByLabelText("Repeat")).toBeNull();
      fireEvent.click(day("Thursday, December 10"));
      expect(screen.getByLabelText<HTMLInputElement>("From").value).toBe("10:00");
      fireEvent.click(button("Use this time"));
      expect(plain(await inList("Thursday, December 10"))).toContain("paint10 AM – 12 PM, Sam");
      expect(screen.queryByRole("region", { name: "Tuesday, December 8" })).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /paint/ })));
      // The second half of a double click on "Use this time", which stood in the same place.
      fireEvent.click(button("Book 2 visits"), { detail: 2 });
      expect(onBook).not.toHaveBeenCalled();
      fireEvent.click(button("Book 2 visits"), { detail: 1 });
      expect(onBook).toHaveBeenCalledWith({
        save: [saved("sink", "mia"), expect.objectContaining({ task_id: "paint", assignee_id: "sam", date: "2026-12-10", start: "10:00", end: "12:00" })],
        remove: [], texts: ["sink", "paint"],
      }, "2 visits booked.");
    });

    it("sends somebody else along, and says what is in the way", async () => {
      apiFetch.mockResolvedValue({ ...filled, left: 0 });
      open(planner);
      fireEvent.click(await screen.findByRole("button", { name: /Paint the hall/ }));
      fireEvent.click(button("Mia"));
      fireEvent.change(screen.getByLabelText("From"), { target: { value: "10:00" } });
      expect(screen.getByRole("status").textContent).toContain("sink");
      fireEvent.click(button("Use this time"));
      const list = plain(await inList("Tuesday, December 8"));
      expect(list).toContain("10 AM – 12 PM, Sam and Mia");
      expect(list).toContain("sink");
    });

    it("stays changed when the others are shared out again, and comes back when it was left out", async () => {
      const onBook = open(planner);
      fireEvent.click(await screen.findByRole("checkbox", { name: "Paint the hall" }));
      fireEvent.click(screen.getByRole("button", { name: /Paint the hall/ }));
      fireEvent.click(day("Friday, December 11"));
      fireEvent.click(button("Use this time"));
      fireEvent.click(await screen.findByRole("button", { name: "Mia" }));
      await waitFor(() => expect(button("Book 2 visits").hasAttribute("disabled")).toBe(false));
      expect(plain(await inList("Friday, December 11"))).toContain("paint");
      fireEvent.click(button("Book 2 visits"));
      expect(onBook).toHaveBeenCalledOnce();
    });

    it("leaves everything as it was when it is closed, and only then closes the list", async () => {
      const onClose = vi.fn();
      open(planner, onClose);
      fireEvent.click(await screen.findByRole("button", { name: /Paint the hall/ }));
      fireEvent.click(day("Friday, December 11"));
      fireEvent.click(button("Close"));
      await expect(screen.findByText("9 – 11 AM, Sam")).resolves.toBeDefined();
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.click(button("Close"));
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("finds a day by hand for what had no room", async () => {
      apiFetch.mockResolvedValue({ ...filled, visits: [filled.visits[0]], save: [filled.save[0]], texts: [] });
      const onBook = open(planner);
      fireEvent.click(await screen.findByRole("button", { name: /^sink/ }));
      fireEvent.click(day("Wednesday, December 9"));
      fireEvent.click(button("Use this time"));
      expect(plain(await inList("Wednesday, December 9"))).toContain("8 – 10 AMNobody yet");
      expect(screen.queryByText("No room")).toBeNull();
      fireEvent.click(button("Book 2 visits"));
      expect(onBook).toHaveBeenCalledWith(expect.objectContaining({ texts: ["sink"] }), "2 visits booked.");
    });

    it("keeps what a customer picked on its day, and says which time that was once it is another", async () => {
      apiFetch.mockResolvedValue({ ...filled, visits: [filled.visits[0]], save: [filled.save[0]], texts: [] });
      const picked = { picked_at: "2026-12-09T13:00:00Z", picked: { date: "2026-12-09", start: "13:00", end: "15:00" } };
      const [paint, sink] = planner.tasks;
      open({ ...planner, tasks: [paint, { ...sink, offer: picked, customer_text: { customer: "Priya" } }] });
      fireEvent.click(await screen.findByRole("button", { name: /^sink/ }));
      expect(screen.queryByText(/^Priya picked/)).toBeNull();
      fireEvent.click(day("Thursday, December 10"));
      expect(screen.getByText(/^Priya picked/).textContent).toContain("1\u00A0PM");
      fireEvent.click(button("Use this time"));
      const moved = await screen.findByRole("region", { name: "Thursday, December 10" });
      expect(plain(moved)).toMatch(/1 – 3 PMNobody yetPriya picked/);
    });

    it("books a job whose days differ as it is", async () => {
      const visits = [["2026-12-07", "08:00"], ["2026-12-08", "10:00"]].map(([date, start]) =>
        ({ ...filled.visits[0], date, start, end: "16:00", carried: true }));
      apiFetch.mockResolvedValue({ ...filled, visits });
      open(planner);
      await screen.findByText("Paint the hall");
      expect(screen.queryByRole("button", { name: /Paint the hall/ })).toBeNull();
    });
  });

  it("names what has no room, with nothing to tick", async () => {
    apiFetch.mockResolvedValue({ ...filled, visits: [filled.visits[0]] });
    open();
    await screen.findByText("No room");
    expect(screen.getByRole("region", { name: "No room" }).textContent).toContain("sink");
    expect(screen.queryByRole("checkbox", { name: /sink/ })).toBeNull();
  });

  it("says so when it can't be worked out, and tries again", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    open();
    await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeDefined();
    expect(button("Book 0 visits").hasAttribute("disabled")).toBe(true);
  });
});
