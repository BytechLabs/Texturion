/**
 * @vitest-environment happy-dom
 *
 * A day nobody set hours for is drawn from midnight. On a phone only a third of
 * it fits, so the timeline has to open where the work is.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DispatchBlock } from "./dispatch-data";
import { DispatchSchedule } from "./dispatch-views";

vi.mock("next/dynamic", () => ({ default: () => "div" }));
vi.mock("./use-task-drawer", () => ({ useTaskDrawer: () => ({ openTask: vi.fn() }) }));

const NAME_COLUMN = 128;
const HOURS_WIDTH = 2400;

function scrolledTo(blocks: DispatchBlock[], hours: { opens_at: string | null; closes_at: string | null }) {
  const day = {
    date: "2026-12-21",
    start: "2026-12-21T00:00:00Z",
    end: "2026-12-22T00:00:00Z",
    closed: false,
    ...hours,
  };
  render(
    <DispatchSchedule
      plan={{
        revision: 1,
        timezone: "UTC",
        members: [{ id: "m1", name: "Dana" }],
        days: [day],
        tasks: [],
        blocks,
        queue_truncated: false,
      }}
      day={day}
      focused=""
      editable
      onSelect={vi.fn()}
      onStageBlock={vi.fn()}
    />,
  );
  return screen.getByRole("region", { name: "Schedule" }).scrollLeft;
}

const NO_HOURS = { opens_at: null, closes_at: null };

describe(DispatchSchedule, () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(NAME_COLUMN + HOURS_WIDTH);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("opens at 8 AM when no hours are set", () => {
    expect(scrolledTo([], NO_HOURS)).toBeCloseTo((8 / 24) * HOURS_WIDTH);
  });

  it("opens at an earlier booking", () => {
    const early: DispatchBlock = {
      id: "b1",
      task_id: "t1",
      assignee_id: "m1",
      starts_at: "2026-12-21T06:00:00Z",
      ends_at: "2026-12-21T07:00:00Z",
      locked: false,
      visit: false,
      address_confirmed: false,
    };
    expect(scrolledTo([early], NO_HOURS)).toBeCloseTo((6 / 24) * HOURS_WIDTH);
  });

  it("draws a worker's own Sunday shift when the business is closed", () => {
    const sunday = {
      date: "2026-12-27",
      start: "2026-12-27T00:00:00Z",
      end: "2026-12-28T00:00:00Z",
      closed: true,
      ...NO_HOURS,
    };
    const shift = { start: "2026-12-27T09:00:00Z", end: "2026-12-27T15:00:00Z", breaks: [] };
    render(
      <DispatchSchedule
        plan={{
          revision: 1,
          timezone: "UTC",
          members: [{ id: "m1", name: "Dana", availability: { [sunday.date]: shift } }],
          days: [sunday],
          tasks: [],
          blocks: [],
          queue_truncated: false,
        }}
        day={sunday}
        focused=""
        editable
        onSelect={vi.fn()}
        onStageBlock={vi.fn()}
      />,
    );
    expect(screen.queryByText("No working hours for this day.")).toBeNull();
    expect(screen.queryByText("9:00 AM")).not.toBeNull();
    expect(screen.queryByText("3:00 PM")).toBeNull();
  });

  it("stays at the start when the timeline already begins at opening time", () => {
    expect(
      scrolledTo([], { opens_at: "2026-12-21T09:00:00Z", closes_at: "2026-12-21T17:00:00Z" }),
    ).toBe(0);
  });
});
