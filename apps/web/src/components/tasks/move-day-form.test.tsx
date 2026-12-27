/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";
import { chooseOption } from "@/test/simple-select-driver";

import { MoveDayForm } from "./move-day-form";
import type { PlannerWeek } from "./planner-data";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }) }));

const DAYS = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const usual = Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }]));
const booked = (id: string, task_id: string, assignee_id: string) =>
  ({ id, task_id, assignee_id, date: "2026-12-08", start: "09:00", end: "11:00", warning: null });
const week: PlannerWeek = {
  today: "2026-12-07", days: DAYS, more_tasks: false,
  people: ["Mia", "Sam"].map((name) => ({ id: name.toLowerCase(), name, hours: {}, own_hours: false, time_off: [], days: usual })),
  tasks: ["paint", "sink"].map((id) => ({
    id, title: id, due: null, done: false, booked: true, repeats: false, repeat: null, minutes: null, assignee_ids: [], customer_text: null,
  })),
  bookings: [booked("b1", "paint", "sam"), booked("b2", "sink", "mia")],
};
const save = [{ id: "b1", task_id: "paint", assignee_id: "sam", date: "2026-12-09", start: "09:00", end: "11:00" }];
const visit = { task_id: "paint", title: "Paint the hall", date: "2026-12-09", start: "09:00", end: "11:00", was: null, assignee_ids: ["sam"], warning: null };

function open(shown = week, people?: string[], dates = ["2026-12-08"]) {
  const onMove = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Dialog open><MoveDayForm week={shown} dates={dates} people={people} saving={false} onMove={onMove} /></Dialog>
    </QueryClientProvider>,
  );
  return onMove;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const asked = () => apiFetch.mock.calls.map(([, options]) => (options as { searchParams: object }).searchParams).at(-1);

describe("moving a day", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({ to: "2026-12-09", visits: [visit], save, remove: [], texts: ["paint"] });
  });
  afterEach(cleanup);

  it("names the days only when the visits land on more than one, with the changed times first", async () => {
    apiFetch.mockResolvedValue({
      to: "2026-12-09", save, remove: [], texts: [],
      visits: [visit, { ...visit, task_id: "sink", title: "Fix the sink", start: "13:00", end: "15:00", was: { start: "09:00", end: "11:00" } }, { ...visit, title: "Paint again", date: "2026-12-10" }],
    });
    open();
    await expect(screen.findByText("Was 9 – 11 AM")).resolves.toBeDefined();
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Wed, Dec 9", "Thu, Dec 10"]);
    expect(screen.getAllByRole("listitem").map((row) => row.querySelector("p")?.textContent)).toEqual(["Fix the sink", "Paint the hall", "Paint again"]);
  });

  it("names the day when it isn't the one marked, or is past the days on screen", async () => {
    apiFetch.mockResolvedValue({ to: "2026-12-09", visits: [{ ...visit, date: "2026-12-11" }], save, remove: [], texts: [] });
    open();
    await expect(screen.findByRole("heading", { name: "Fri, Dec 11" })).resolves.toBeDefined();
    cleanup();
    apiFetch.mockResolvedValue({ to: "2026-12-21", visits: [{ ...visit, date: "2026-12-21" }], save, remove: [], texts: [] });
    open();
    await expect(screen.findByRole("heading", { name: "Mon, Dec 21" })).resolves.toBeDefined();
  });

  it("asks which of several days to move, and shows which are taken", async () => {
    const sam = (id: string, date: string) => ({ ...booked(id, "paint", "sam"), date });
    apiFetch.mockResolvedValue({ to: "2026-12-09", visits: [visit], save, remove: [], texts: [], full: ["2026-12-10"] });
    open({ ...week, bookings: [sam("b1", "2026-12-08"), sam("b2", "2026-12-10")] }, ["sam"], ["2026-12-08", "2026-12-10"]);
    await screen.findByText("Paint the hall");
    // One without room can't be chosen.
    expect((button("Thursday, December 10, already booked") as HTMLButtonElement).disabled).toBe(true);
    expect(button("Wednesday, December 9")).toBeDefined();
    fireEvent.click(button("Friday, December 11"));
    chooseOption(screen.getByLabelText("Day to move"), "2026-12-10");
    // The day chosen for the other one doesn't count for this one.
    await waitFor(() => { expect(asked()).toEqual({ from: "2026-12-10", to: undefined, person: "sam", give_to: undefined }); });
  });

  it("puts a visit with something wrong, or with nobody going, before the rest", async () => {
    apiFetch.mockResolvedValue({
      to: "2026-12-09", save, remove: [], texts: [],
      visits: [visit, { ...visit, task_id: "gate", title: "Hang the gate", assignee_ids: [] }, { ...visit, task_id: "roof", title: "Patch the roof", warning: { reason: "off" } }],
    });
    open();
    await screen.findByText("Patch the roof");
    expect(screen.getAllByRole("listitem").map((row) => row.querySelector("p")?.textContent)).toEqual(["Hang the gate", "Patch the roof", "Paint the hall"]);
  });

  it("shows where the visits go, then moves them in one press", async () => {
    const onMove = open();
    expect((await screen.findByText("9 – 11 AM")).parentElement?.textContent.replaceAll(/\s/gu, " ")).toBe("9 – 11 AM, Sam");
    expect(button(/December 9/).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith({ save, remove: [], texts: ["paint"] }, "Moved to Wed, Dec 9.");
  });

  it("starts with the person it was opened from", async () => {
    open(week, ["sam"]);
    await waitFor(() => expect(asked()).toMatchObject({ from: "2026-12-08", person: "sam" }));
    expect(screen.getByRole("heading", { name: "Move Sam's visits" }).nextElementSibling?.textContent).toBe("Tuesday, December 8");
    expect(screen.queryByLabelText("Whose visits")).toBeNull();
    // The name chosen above isn't said again on each visit.
    await expect(screen.findByText("9 – 11 AM")).resolves.toBeDefined();
  });

  it("moves a crew together, with nothing to choose but the day", async () => {
    const onIt = { ...week, bookings: [booked("b1", "paint", "sam"), booked("b2", "paint", "mia")] };
    apiFetch.mockResolvedValue({ to: "2026-12-09", visits: [{ ...visit, assignee_ids: ["mia", "sam"] }], save, remove: [], texts: [] });
    open(onIt, ["mia", "sam"]);
    expect(screen.getByRole("heading", { name: "Move visits" }).nextElementSibling?.textContent).toBe("Mia, Sam");
    expect(screen.queryByRole("combobox")).toBeNull();
    // They all have the same visits, so asking for one of them answers for all.
    await waitFor(() => expect(asked()).toMatchObject({ person: "mia" }));
    await expect(screen.findByText("9 – 11 AM")).resolves.toBeDefined();
  });

  it("asks again for another day, and can leave the customers alone", async () => {
    const onMove = open();
    await screen.findByText("Paint the hall");
    fireEvent.click(button(/December 11/));
    await waitFor(() => expect(asked()).toMatchObject({ from: "2026-12-08", to: "2026-12-11" }));
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(button("Move").hasAttribute("disabled")).toBe(false));
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith({ save, remove: [], reminders: [{ task_id: "paint", on: false }] }, expect.any(String));
  });

  it("gives one person's day to somebody else", async () => {
    const onMove = open();
    await screen.findByText("Paint the hall");
    chooseOption(screen.getByLabelText("Whose visits"), "sam");
    chooseOption(screen.getByLabelText("Who goes"), "mia");
    await waitFor(() => expect(asked()).toMatchObject({ person: "sam", give_to: "mia" }));
    await waitFor(() => expect(button("Give to Mia").hasAttribute("disabled")).toBe(false));
    fireEvent.click(button("Give to Mia"));
    expect(onMove).toHaveBeenCalledWith(expect.anything(), "Mia has these visits now.");
  });

  it("puts the visits whose time changes first, and says what it was", async () => {
    apiFetch.mockResolvedValue({
      to: "2026-12-09", save, remove: [], texts: [],
      visits: [visit, { ...visit, task_id: "sink", title: "Fix the sink", start: "13:00", end: "15:00", was: { start: "09:00", end: "11:00" }, assignee_ids: ["mia"] }],
    });
    open();
    await screen.findByText("Fix the sink");
    const rows = screen.getByRole("list", { name: "New times" }).textContent ?? "";
    expect(rows.indexOf("Fix the sink")).toBeLessThan(rows.indexOf("Paint the hall"));
    expect(screen.getAllByText("Was 9 – 11 AM")).toHaveLength(1);
  });

  it("says so when it can't be worked out, and tries again", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    open();
    await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeDefined();
    expect(button("Move").hasAttribute("disabled")).toBe(true);
  });
});
