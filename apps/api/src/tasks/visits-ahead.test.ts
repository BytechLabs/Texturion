import { describe, expect, it } from "vitest";

import { startsOf } from "./visits-ahead";

const here = { deactivated_at: null };

describe(startsOf, () => {
  it("lists each visit once, soonest first, however many are going", () => {
    expect(
      startsOf([
        { starts_at: "2026-12-29T16:00:00+00:00", member: here },
        { starts_at: "2026-12-28T16:00:00+00:00", member: here },
        { starts_at: "2026-12-28T16:00:00+00:00", member: here },
        { starts_at: "2026-12-30T16:00:00+00:00", member: null },
      ]),
    ).toStrictEqual(["2026-12-28T16:00:00.000Z", "2026-12-29T16:00:00.000Z", "2026-12-30T16:00:00.000Z"]);
  });

  it("leaves out the visits of somebody who left", () => {
    expect(startsOf([{ starts_at: "2026-12-28T16:00:00+00:00", member: { deactivated_at: "2026-12-01T00:00:00Z" } }])).toStrictEqual([]);
  });
});
