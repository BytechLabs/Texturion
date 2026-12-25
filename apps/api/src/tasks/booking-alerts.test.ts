import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { deliverPush } from "../notifications/deliver";
import { tellBooked } from "./booking-alerts";
import type { UpcomingBooking } from "./booking-alerts";
import { filterToTaskViewers } from "./notify";

vi.mock("../notifications/deliver", () => ({ deliverPush: vi.fn() }));
vi.mock("./notify", () => ({ filterToTaskViewers: vi.fn((_db, _company, _conversation, ids: string[]) => Promise.resolve(ids)) }));

const booking = (assignee_id: string, starts_at: string, task_id = "paint"): UpcomingBooking => ({
  task_id, assignee_id, starts_at,
  ends_at: new Date(Date.parse(starts_at) + 7_200_000).toISOString(),
});

function tell(before: UpcomingBooking[], after: UpcomingBooking[]) {
  return tellBooked({ APP_ORIGIN: "https://app.test" } as Env, {} as SupabaseClient, {
    companyId: "company", actorId: "dana", timezone: "America/Los_Angeles",
    tasks: [
      { id: "paint", title: "Paint the hall", conversation_id: null }, { id: "sink", title: "Fix the sink", conversation_id: null },
    ], before, after,
  });
}

function told() {
  return vi.mocked(deliverPush).mock.calls.map((call) => call[2]).map((alert) => ({
    userIds: alert.userIds, title: alert.web("en").title, body: alert.web("en").body,
  }));
}

describe("telling people they're booked", () => {
  beforeEach(() => {
    vi.mocked(deliverPush).mockReset();
    vi.mocked(filterToTaskViewers).mockClear();
  });

  it("sends one alert per person with their first time, and none to the person booking", async () => {
    await tell([], [
      booking("sam", "2026-12-24T21:00:00Z"), booking("sam", "2026-12-28T16:00:00Z"), booking("sam", "2026-12-29T16:00:00Z"),
      booking("dana", "2026-12-24T21:00:00Z"),
    ]);
    expect(told()).toEqual([
      { userIds: ["sam"], title: "You're booked Thu, Dec 24, 1:00 PM and 2 more times", body: "Paint the hall" },
    ]);
  });

  it("tells somebody who was taken off, and stays quiet when nothing of theirs changed", async () => {
    const mia = booking("mia", "2026-12-24T21:00:00Z");
    await tell([booking("sam", "2026-12-24T21:00:00Z"), mia], [mia]);
    expect(told()).toEqual([{ userIds: ["sam"], title: "You're no longer booked", body: "Paint the hall" }]);
  });

  it("sends one alert when a whole day moves, and opens the first new day", async () => {
    await tell([booking("sam", "2026-12-24T21:00:00Z"), booking("sam", "2026-12-24T23:00:00Z", "sink")],
      [booking("sam", "2026-12-29T01:00:00Z"), booking("sam", "2026-12-29T18:00:00Z", "sink")]);
    expect(told()).toEqual([{ userIds: ["sam"], title: "Your schedule changed", body: "Paint the hall and Fix the sink" }]);
    expect(vi.mocked(deliverPush).mock.calls[0][2].web("en").url).toBe("https://app.test/tasks/planner?day=2026-12-28");
  });

  it("says nothing when Undo has already put everything back", async () => {
    const same = [booking("sam", "2026-12-24T21:00:00Z")];
    await tell(same, same);
    expect(told()).toEqual([]);
  });
});
