/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import type { CalendarAttentionItem } from "@/lib/api/calendar";
import { TZDATA_ERA, TZDATA_RELEASE } from "@/test/tzdata-era";

import { CalendarAttentionPanel } from "./calendar-attention-panel";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), complete: vi.fn(), toastError: vi.fn(), undoable: vi.fn() }));

vi.mock("@/lib/api/calendar", () => ({
  useResolveCalendarAttention: () => ({ isPending: false, mutate: mocks.resolve }),
}));
vi.mock("@/lib/api/for-you", () => ({
  useCompleteForYouTask: () => ({ isPending: false, mutate: mocks.complete }),
}));
vi.mock("@/components/ui/optimistic-undo", () => ({ undoableToast: mocks.undoable }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));

const TORONTO = "America/Toronto";

function attentionItem(patch: Partial<CalendarAttentionItem> = {}): CalendarAttentionItem {
  return {
    id: "link-1",
    state: "conflict",
    provider_condition: "conflict",
    task: { id: "task-1", title: "Furnace tune-up", due_at: "2026-10-30T14:00:00.000Z" },
    connection: { id: "calendar-1", provider: "google", calendar_label: "Field crew", time_zone: "America/Edmonton" },
    ours: {
      start: "2026-10-30T14:00:00.000Z",
      end: "2026-10-30T15:30:00.000Z",
      time_zone: TORONTO,
      title: "Furnace tune-up",
    },
    theirs: {
      start: "2026-10-31T16:00:00.000Z",
      end: "2026-10-31T17:00:00.000Z",
      time_zone: TORONTO,
      title: "Furnace tune-up",
    },
    differences: { start: true, end: true, time_zone: false, title: false, description: false },
    display_timestamps: { ours_changed_at: null, provider_observed_at: null, attention_at: "2026-10-26T14:01:00.000Z" },
    ours_changed_by: null,
    refusal: null,
    ...patch,
  };
}

function show(patch: Partial<CalendarAttentionItem> = {}, locale: "en" | "fr-CA" = "en") {
  return showAll([attentionItem(patch)], locale);
}

function showAll(items: CalendarAttentionItem[], locale: "en" | "fr-CA" = "en") {
  const clock = { now: new Date("2026-10-26T15:00:00.000Z"), timeZone: TORONTO };
  return render(
    <LocaleProvider userLocale={locale} deviceLocale="en" companyLocale="en">
      <CalendarAttentionPanel items={items} clock={clock} />
    </LocaleProvider>,
  );
}

/** The words on every answer, with the clock's no-break spaces read as spaces. */
const buttons = () => screen.queryAllByRole("button").filter((button) => !button.hasAttribute("aria-expanded")).map((button) => button.textContent?.replaceAll(/[\u00A0\u202F]/g, " "));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const expectAnswer = (resolution: object) =>
  expect(mocks.resolve).toHaveBeenCalledWith({ id: "link-1", resolution }, expect.anything());

const removed = (timeZone: string) => ({
  state: "event_removed" as const,
  provider_condition: "event_removed" as const,
  ours: { start: "2026-11-01T16:00:00.000Z", end: "2026-11-01T17:00:00.000Z", time_zone: timeZone, title: "Furnace tune-up" },
  theirs: null,
});

function submitMovedTime(timeZone: string, value: string) {
  show(removed(timeZone));
  press("It moved");
  fireEvent.change(screen.getByLabelText("New date and time"), { target: { value } });
  press("Save new time");
}

const expectMovedTo = (instant: string) => expectAnswer({ action: "moved", new_due_at: instant });

function expectRefused(message: RegExp) {
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(mocks.toastError).toHaveBeenCalledWith(expect.stringMatching(message));
}

const DST_GAP = /clocks go forward that night and skip this time/;
const DST_FOLD = /clocks go back that night, so this time happens twice/;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});
afterEach(cleanup);

describe("several at once", () => {
  const row = (name: RegExp) => screen.getByRole("button", { name });
  const second = () => {
    const { id, ...rest } = attentionItem(removed(TORONTO));
    return { ...rest, id: `${id}b`, task: { ...rest.task, title: "Fit the new pump" } };
  };

  it("opens one at a time", () => {
    showAll([attentionItem(), second()]);
    expect(buttons()).toEqual([]);

    fireEvent.click(row(/^Fit the new pump/));
    expect(buttons()).toEqual(["It moved", "It's cancelled"]);
    fireEvent.click(row(/^Furnace tune-up/));
    expect(buttons()).toHaveLength(2);
    expect(buttons()[0]).toMatch(/In Loonext$/);
    fireEvent.click(row(/^Furnace tune-up/));
    expect(buttons()).toEqual([]);
  });

  it("leaves the next one shut after an answer", () => {
    const clock = { now: new Date("2026-10-26T15:00:00.000Z"), timeZone: TORONTO };
    const panel = (items: CalendarAttentionItem[]) => (
      <LocaleProvider userLocale="en" deviceLocale="en" companyLocale="en">
        <CalendarAttentionPanel items={items} clock={clock} />
      </LocaleProvider>
    );
    const view = render(panel([attentionItem(), second()]));
    fireEvent.click(row(/^Furnace tune-up/));
    view.rerender(panel([second()]));
    expect(buttons()).toEqual([]);
  });
});

describe("a task changed here and in the calendar", () => {
  it("asks which time is right, and each time is the button that keeps it", () => {
    show();
    expect(screen.getByText("Different in Google Calendar. Which one is right?")).toBeInstanceOf(Element);
    expect(screen.getAllByText(/No reminders go out for these/)).toHaveLength(1);
    const [ours, theirs] = buttons();
    expect(ours).toMatch(/^Fri 10 AM to 11:30 AM.*In Loonext$/);
    expect(theirs).toMatch(/^Sat 12 PM to 1 PM.*In Google Calendar$/);
    expect(buttons()).toHaveLength(2);

    press(/In Google Calendar/);
    expectAnswer({ action: "use_calendar" });
    press(/In Loonext/);
    expectAnswer({ action: "use_app" });
  });

  it("has a way to the task", () => {
    show();
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href")).toBe("/tasks?task=task-1");
  });

  it("shows both names and mentions the notes only when those differ", () => {
    show();
    expect(screen.getAllByText("Furnace tune-up")).toHaveLength(1);
    expect(screen.queryByText(/notes differ/)).toBeNull();
    cleanup();

    const item = attentionItem();
    show({
      theirs: item.theirs && { ...item.theirs, title: "Boiler tune-up" },
      differences: { ...item.differences, title: true, description: true },
    });
    expect(screen.getAllByText("Furnace tune-up")).toHaveLength(2);
    expect(screen.getByText("Boiler tune-up")).toBeInstanceOf(Element);
    expect(screen.getByText(/notes differ too\. Only the ones with the time you pick are kept/)).toBeInstanceOf(Element);
  });

  it("names both days when it runs past midnight", () => {
    const item = attentionItem();
    show({ ours: item.ours && { ...item.ours, end: "2026-10-31T15:00:00.000Z" } });
    expect(buttons()[0]).toMatch(/^Fri 10 AM to Sat 11 AM/);
  });

  it.each([
    ["event_removed", /removed from Google Calendar/],
    ["refused", /in a way we can't follow/],
  ] as const)("offers only what is left to do after %s", (condition, explanation) => {
    show({
      provider_condition: condition,
      refusal: condition === "refused" ? { code: "all_day", detail: null } : null,
    });
    expect(screen.getByText(explanation)).toBeInstanceOf(Element);
    expect(buttons()).toEqual(["Put it back in Google Calendar"]);
    press("Put it back in Google Calendar");
    expectAnswer({ action: "use_app" });
  });

  it("offers nothing the server does not allow", () => {
    show({ allowed_actions: [] });
    expect(buttons()).toEqual([]);
  });
});

describe("a task whose event was removed", () => {
  it("says when it was, with the two answers", () => {
    show(removed(TORONTO));
    expect(screen.getByText(/^Removed from Google Calendar\. It was Sun 11.AM to 12.PM( EST)?\.$/)).toBeInstanceOf(Element);
    expect(buttons()).toEqual(["It moved", "It's cancelled"]);
    press("It's cancelled");
    expectAnswer({ action: "cancelled" });
  });

  it("marks a cancelled one done, with a way back", () => {
    show(removed(TORONTO));
    press("It's cancelled");
    expect(mocks.undoable).not.toHaveBeenCalled();
    mocks.resolve.mock.calls[0]?.[1].onSuccess();
    const [said] = mocks.undoable.mock.calls[0] ?? [];
    expect(said).toMatchObject({ message: "Cancelled, and marked done.", undoLabel: "Undo" });
    said.onUndo();
    expect(mocks.complete).toHaveBeenCalledWith(
      { task: { task_id: "task-1", message_id: null }, done: false },
      expect.anything(),
    );
  });

  it("has a way back from picking a new time", () => {
    show(removed(TORONTO));
    press("It moved");
    expect(buttons()).toEqual(["Save new time", "Back"]);
    press("Back");
    expect(buttons()).toEqual(["It moved", "It's cancelled"]);
  });

  it("requires and submits a new instant, and says which clock it is on", () => {
    // Etc/GMT+6 is UTC-6 by definition (POSIX sign), so no tzdata release can
    // move the instant this test expects.
    submitMovedTime("Etc/GMT+6", "2026-11-03T09:30");
    expectMovedTo("2026-11-03T15:30:00.000Z");
    expect(screen.getByText(/^This time is in GMT-0?6/)).toBeInstanceOf(Element);
  });

  it("starts from the time it had, and asks for one when that is cleared", () => {
    show(removed(TORONTO));
    press("It moved");
    const field = screen.getByLabelText("New date and time");
    expect(field).toHaveProperty("value", "2026-11-01T11:00");
    fireEvent.change(field, { target: { value: "" } });
    press("Save new time");
    expectRefused(/Choose the new date and time first/);
  });

  // Every tzdata release in use agrees on these zones' 2026 transitions.
  // Alberta does not, which is why it has its own era-aware block below.
  it.each([
    ["America/New_York", "2026-03-01T09:30", "2026-03-01T14:30:00.000Z"],
    ["America/New_York", "2026-07-01T09:30", "2026-07-01T13:30:00.000Z"],
    ["America/Toronto", "2026-03-01T09:30", "2026-03-01T14:30:00.000Z"],
    ["America/Toronto", "2026-07-01T09:30", "2026-07-01T13:30:00.000Z"],
  ])("submits a moved time at the offset in force on that date in %s (%s)", (zone, value, instant) => {
    submitMovedTime(zone, value);
    expectMovedTo(instant);
  });

  it.each([
    ["America/New_York", "2026-03-08T02:30", DST_GAP],
    ["America/New_York", "2026-11-01T01:30", DST_FOLD],
    ["America/Toronto", "2026-03-08T02:30", DST_GAP],
    ["America/Toronto", "2026-11-01T01:30", DST_FOLD],
  ])("refuses a DST-invalid moved wall clock in %s (%s)", (zone, value, message) => {
    submitMovedTime(zone, value);
    expectRefused(message);
  });

  describe(`Alberta (America/Edmonton) on tzdata ${TZDATA_RELEASE ?? "unknown"}, era ${TZDATA_ERA ?? "unclassified"}`, () => {
    const zone = "America/Edmonton";

    it("runs on a tzdata release whose Alberta rules this suite knows", () => {
      expect(
        TZDATA_ERA,
        `process.versions.tz is ${String(TZDATA_RELEASE)}`,
      ).not.toBeNull();
    });

    it("refuses 2026-03-08T02:30, which spring-forward skipped in every era", () => {
      submitMovedTime(zone, "2026-03-08T02:30");

      expectRefused(DST_GAP);
    });

    it.runIf(TZDATA_ERA === "pre-2026c")("pre-2026c: refuses 2026-11-01T01:30, which fall-back repeats", () => {
      submitMovedTime(zone, "2026-11-01T01:30");

      expectRefused(DST_FOLD);
    });

    it.runIf(TZDATA_ERA === "pre-2026c")("pre-2026c: submits a January 2027 time at UTC-7", () => {
      submitMovedTime(zone, "2027-01-15T09:30");

      expectMovedTo("2027-01-15T16:30:00.000Z");
    });

    it.runIf(TZDATA_ERA === "2026c+")("2026c+: submits 2026-11-01T01:30 as its only instant, as Alberta no longer falls back", () => {
      submitMovedTime(zone, "2026-11-01T01:30");

      expectMovedTo("2026-11-01T07:30:00.000Z");
    });

    it.runIf(TZDATA_ERA === "2026c+")("2026c+: submits a January 2027 time at UTC-6", () => {
      submitMovedTime(zone, "2027-01-15T09:30");

      expectMovedTo("2027-01-15T15:30:00.000Z");
    });
  });
});

describe("an event we can't follow", () => {
  it.each([
    ["all_day", /all-day event in Google Calendar now\. Give it a start time/],
    ["invalid_time", /Check the start and end/],
    ["invalid_title", /empty or over 500 characters/],
    ["unknown_time_zone", /time zone in Google Calendar/],
    ["description_too_long", /over 5,000 characters/],
    ["outside_sync_window", /within a year/],
    ["unsafe_meeting", /guests or an online meeting/],
    ["recurrence", /Make it a single event/],
    ["future_provider_code", /in a way we can't follow/],
  ])("says what puts %s right, and guesses at nothing", (code, instruction) => {
    show({ state: "refused", provider_condition: "refused", ours: null, theirs: null, refusal: { code, detail: null } });
    expect(screen.getByText(instruction)).toBeInstanceOf(Element);
    expect(buttons()).toEqual([]);
  });
});

it("asks in French Canadian too", () => {
  show({}, "fr-CA");
  expect(screen.getByText(/Différente dans Google Agenda\. Laquelle est la bonne/)).toBeInstanceOf(Element);
  expect(buttons()[0]).toMatch(/ à .*Dans Loonext$/);
});
