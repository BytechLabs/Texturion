/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { chooseOption } from "@/test/simple-select-driver";

import { MoveDayForm } from "./move-day-form";
import type { PlannerWeek } from "./planner-data";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ companyId: "co_1" }) }));

const DAYS = Array.from({ length: 14 }, (_, index) => `2026-12-${String(7 + index).padStart(2, "0")}`);
const usual = Object.fromEntries(DAYS.map((date) => [date, { off: false, start: "08:00", end: "17:00", free: "08:00" }]));
const booked = (id: string, task_id: string, assignee_id: string) =>
  ({ id, task_id, assignee_id, date: "2026-12-08", start: "09:00", end: "11:00", warning: null });
const week: PlannerWeek = {
  today: "2026-12-07", days: DAYS, more_tasks: false,
  people: ["Mia", "Sam"].map((name) => ({ id: name.toLowerCase(), name, hours: {}, own_hours: false, time_off: [], days: usual })),
  tasks: Object.entries({ paint: "Paint the hall", sink: "Fix the sink", gate: "Hang the gate" }).map(([id, title]) => ({
    id, title, due: null, done: false, booked: true, repeats: false, repeat: null, minutes: null, assignee_ids: [],
  })),
  bookings: [booked("b1", "paint", "sam"), booked("b2", "sink", "mia")],
};
const save = [{ id: "b1", task_id: "paint", assignee_id: "sam", date: "2026-12-09", start: "09:00", end: "11:00" }];
const visit = { ids: ["b1"], task_id: "paint", title: "Paint the hall", date: "2026-12-09", start: "09:00", end: "11:00", was: null, assignee_ids: ["sam"], warning: null };
/** The sink finds its time taken. */
const sink = {
  ...visit, ids: ["b2"], task_id: "sink", title: "Fix the sink", start: "13:00", end: "15:00", was: { start: "09:00", end: "11:00" }, assignee_ids: ["mia"],
};
const saveSink = { id: "b2", task_id: "sink", assignee_id: "mia", date: "2026-12-09", start: "13:00", end: "15:00" };
const both = { to: "2026-12-09", visits: [visit, sink], save: [...save, saveSink], remove: [], texts: ["paint"] };

function open(shown = week, people?: string[], dates = ["2026-12-08"]) {
  const onMove = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MoveDayForm week={shown} dates={dates} people={people} saving={false} onMove={onMove} onClose={() => {}} />
    </QueryClientProvider>,
  );
  return onMove;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** What each visit says, its parts a space apart. */
const rows = () => screen.getAllByRole("listitem").map((row) => {
  const words = row.querySelector("[id^=visit-] > span") ?? row;
  return [...words.children].flatMap((line) => (line.matches(".flex.flex-wrap") ? [...line.children] : [line]))
    .map((part) => part.textContent.trim()).join(" ").replaceAll(/\s+/gu, " ");
});
const asked = () => apiFetch.mock.calls.map(([, options]) => (options as { searchParams: object }).searchParams).at(-1);

describe("moving a day", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({ to: "2026-12-09", visits: [visit], save, remove: [], texts: ["paint"] });
  });
  afterEach(cleanup);

  it("keeps the order of the day, and names a day only where it is another one than the marked day", async () => {
    apiFetch.mockResolvedValue(both);
    open();
    await expect(screen.findByText("Was 9 – 11 AM")).resolves.toBeDefined();
    expect(rows()).toEqual(["Paint the hall 9 – 11 AM, Sam", "Fix the sink 1 – 3 PM Was 9 – 11 AM Mia"]);
    cleanup();
    apiFetch.mockResolvedValue({ ...both, visits: [{ ...visit, date: "2026-12-10" }, { ...sink, was: null }] });
    open();
    await expect(screen.findByText("Thu, Dec 10, 9 – 11 AM")).resolves.toBeDefined();
    expect(rows()).toEqual(["Paint the hall Thu, Dec 10, 9 – 11 AM, Sam", "Fix the sink 1 – 3 PM, Mia"]);
  });

  it("names the day when it isn't the one marked, or is past the days on screen", async () => {
    apiFetch.mockResolvedValue({ to: "2026-12-09", visits: [{ ...visit, date: "2026-12-11" }], save, remove: [], texts: [] });
    open();
    await expect(screen.findByText("Fri, Dec 11, 9 – 11 AM")).resolves.toBeDefined();
    cleanup();
    apiFetch.mockResolvedValue({ to: "2026-12-21", visits: [{ ...visit, date: "2026-12-21" }], save, remove: [], texts: [] });
    open();
    await expect(screen.findByText("Mon, Dec 21, 9 – 11 AM")).resolves.toBeDefined();
  });

  it("leaves a visit where it is when its tick goes, and asks again without it", async () => {
    apiFetch.mockImplementation((_path, { searchParams: { keep } }: { searchParams: { keep?: string } }) =>
      Promise.resolve(keep === "b2" ? { ...both, visits: [visit], save } : both));
    const onMove = open();
    await screen.findByText("Was 9 – 11 AM");
    fireEvent.click(screen.getByRole("checkbox", { name: "Fix the sink" }));
    // It keeps its place in the list, and says so at once.
    expect(rows()[1]).toBe("Fix the sink Stays 9 – 11 AM, Mia");
    await waitFor(() => expect(button("Move").hasAttribute("disabled")).toBe(false));
    expect(asked()).toMatchObject({ keep: "b2" });
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith({ save, remove: [], texts: ["paint"] }, "Moved to Wed, Dec 9.");
    fireEvent.click(screen.getByRole("checkbox", { name: "Fix the sink" }));
    await waitFor(() => expect(rows()[1]).toBe("Fix the sink 1 – 3 PM Was 9 – 11 AM Mia"));
  });

  it("has nothing to leave out when there is one visit", async () => {
    open({ ...week, bookings: week.bookings.slice(0, 1) });
    await screen.findByText("9 – 11 AM");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("gives one visit another day, and leaves the rest where they were", async () => {
    apiFetch.mockResolvedValue(both);
    const onMove = open();
    fireEvent.click(await screen.findByRole("button", { name: /Fix the sink/ }));
    // It opens where the visit would go, with nothing to take off or to repeat.
    expect(button("Wednesday, December 9").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText<HTMLInputElement>("From").value).toBe("13:00");
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
    expect(screen.queryByLabelText("Repeat")).toBeNull();
    fireEvent.click(button("Friday, December 11"));
    // Where nothing is in the way it keeps the time the customer knows.
    fireEvent.click(button("Use this time"));
    await waitFor(() => expect(rows()).toEqual(["Paint the hall 9 – 11 AM, Sam", "Fix the sink Fri, Dec 11, 9 – 11 AM, Mia"]));
    expect(document.activeElement?.textContent).toContain("Fix the sink");
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith({
      save: [...save, { ...saveSink, date: "2026-12-11", start: "09:00", end: "11:00" }], remove: [], texts: ["paint", "sink"],
    }, expect.stringMatching(/^Moved to Dec 9\s–\s11\.$/u));
  });

  it("leaves a visit that is put back where it was", async () => {
    apiFetch.mockResolvedValue(both);
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Paint the hall/ }));
    fireEvent.click(button("Tuesday, December 8, already booked"));
    fireEvent.click(button("Use this time"));
    await waitFor(() => expect(rows()[0]).toBe("Paint the hall Stays 9 – 11 AM, Sam"));
    expect(screen.getByRole("checkbox", { name: "Paint the hall" }).getAttribute("aria-checked")).toBe("false");
  });

  it("says what a visit chosen here is in the way of, and takes along one that was to stay", async () => {
    apiFetch.mockResolvedValue(both);
    const onMove = open();
    await screen.findByText("Was 9 – 11 AM");
    fireEvent.click(screen.getByRole("checkbox", { name: "Fix the sink" }));
    fireEvent.click(button(/Fix the sink/));
    fireEvent.click(button("Wednesday, December 9"));
    fireEvent.click(button("Sam"));
    fireEvent.click(button("Mia"));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "10:00" } });
    expect(screen.getByText("Overlaps Paint the hall")).toBeDefined();
    fireEvent.click(button("Use this time"));
    await waitFor(() => expect(rows()[1]).toBe("Fix the sink 10 AM – 12 PM Was 9 – 11 AM Sam Overlaps Paint the hall"));
    await waitFor(() => expect(button("Move").hasAttribute("disabled")).toBe(false));
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({
      save: [...save, { ...saveSink, assignee_id: "sam", start: "10:00", end: "12:00" }],
    }), "Moved to Wed, Dec 9.");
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

  it("says what is wrong on a visit, or that nobody is going", async () => {
    apiFetch.mockResolvedValue({ ...both, visits: [{ ...visit, assignee_ids: [] }, { ...sink, was: null, warning: { reason: "off" } }] });
    open();
    await screen.findByText("Nobody yet");
    expect(rows()).toEqual(["Paint the hall 9 – 11 AM Nobody yet", "Fix the sink 1 – 3 PM, Mia Not working that day"]);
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

  it("asks again for another day", async () => {
    const onMove = open();
    await screen.findByText("Paint the hall");
    fireEvent.click(button(/December 11/));
    await waitFor(() => expect(asked()).toMatchObject({ from: "2026-12-08", to: "2026-12-11" }));
    await waitFor(() => expect(button("Move").hasAttribute("disabled")).toBe(false));
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith({ save, remove: [], texts: ["paint"] }, expect.any(String));
  });

  it("shares the visits of somebody who is off between whoever is free, unless somebody else is chosen", async () => {
    const away = { ...week, people: week.people.map((one) => (one.id === "sam" ? { ...one, time_off: [{ id: "o1", from: "2026-12-08", to: "2026-12-08" }] } : one)) };
    const given = [{ ...save[0], assignee_id: "mia", date: "2026-12-08" }];
    apiFetch.mockResolvedValue({ to: "2026-12-08", visits: [{ ...visit, date: "2026-12-08", assignee_ids: ["mia"] }], save: given, remove: [], texts: [] });
    const onMove = open(away, ["sam"]);
    await waitFor(() => expect(asked()).toMatchObject({ person: "sam", share: true, give_to: undefined }));
    expect(screen.getByLabelText("Who goes").textContent).toBe("Whoever is free");
    await screen.findByText("Paint the hall");
    expect(rows()).toEqual(["Paint the hall 9 – 11 AM, Mia"]);
    fireEvent.click(button("Move"));
    expect(onMove).toHaveBeenCalledWith({ save: given, remove: [], texts: [] }, "Saved");
    chooseOption(screen.getByLabelText("Who goes"), "sam");
    await waitFor(() => expect(asked()).not.toHaveProperty("share"));
  });

  it("starts with the day they are off, and with them when nobody else works then", async () => {
    const off = [{ id: "o1", from: "2026-12-10", to: "2026-12-10" }];
    const people = week.people.map((one) => (one.id === "sam"
      ? { ...one, time_off: off } : { ...one, days: { ...usual, "2026-12-10": { ...usual["2026-12-10"], off: true } } }));
    open({ ...week, people, bookings: [booked("b1", "paint", "sam"), { ...booked("b2", "sink", "sam"), date: "2026-12-10" }] }, ["sam"], ["2026-12-08", "2026-12-10"]);
    await waitFor(() => expect(asked()).toEqual({ from: "2026-12-10", to: undefined, person: "sam", give_to: undefined }));
    expect(screen.getByLabelText("Who goes").textContent).toBe("Sam");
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

  it("saves instead of giving once one of them goes to somebody else again", async () => {
    const onMove = open(week, ["sam"]);
    await screen.findByText("Paint the hall");
    chooseOption(screen.getByLabelText("Who goes"), "mia");
    await waitFor(() => expect(button("Give to Mia").hasAttribute("disabled")).toBe(false));
    fireEvent.click(button(/Paint the hall/));
    fireEvent.click(button("Nobody yet"));
    fireEvent.click(button("Use this time"));
    fireEvent.click(button("Save"));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ save: [{ ...save[0], assignee_id: null }] }), "Saved");
  });

  it("says so when it can't be worked out, and tries again", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    open();
    await expect(screen.findByRole("button", { name: "Try again" })).resolves.toBeDefined();
    expect(button("Move").hasAttribute("disabled")).toBe(true);
  });
});
