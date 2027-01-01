import { describe, expect, it } from "vitest";

import { visitsOf } from "./visits-ahead";
import type { TaskBooking } from "./visits-ahead";

const booking = (id: string, day: number, assignee_id: string | null, more: Partial<TaskBooking> = {}): TaskBooking => ({
  id,
  assignee_id,
  starts_at: `2026-11-${day}T16:00:00+00:00`,
  ends_at: `2026-11-${day}T18:00:00+00:00`,
  member: assignee_id ? { deactivated_at: null } : null,
  ...more,
});
const eight = (day: number) => `2026-11-${day}T16:00:00.000Z`;

describe(visitsOf, () => {
  it("lists each visit once, soonest first, with everybody who is going", () => {
    expect(visitsOf([booking("b3", 29, "sam"), booking("b1", 28, "sam"), booking("b2", 28, "dana")])).toStrictEqual([
      { id: "b1", starts_at: eight(28), assignee_ids: ["sam", "dana"] },
      { id: "b3", starts_at: eight(29), assignee_ids: ["sam"] },
    ]);
  });

  it("keeps people apart who don't work the same hours, and visits nobody is going to yet", () => {
    const visits = visitsOf([
      booking("b1", 28, "sam"),
      booking("b2", 28, "dana", { ends_at: "2026-11-28T20:00:00+00:00" }),
      booking("b3", 28, null),
      booking("b4", 28, null),
    ]);
    expect(visits.map(({ id, assignee_ids }) => [id, ...assignee_ids])).toStrictEqual([["b1", "sam"], ["b2", "dana"], ["b3"], ["b4"]]);
  });

  it("leaves out the visits of somebody who left", () => {
    expect(visitsOf([booking("b1", 28, "sam", { member: { deactivated_at: "2026-12-01T00:00:00Z" } })])).toStrictEqual([]);
  });
});
