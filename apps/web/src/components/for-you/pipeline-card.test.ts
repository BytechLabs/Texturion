/**
 * #354 — the pipeline panel's one piece of local arithmetic.
 *
 * Everything else on the card is computed server-side on purpose: a win rate
 * computed twice is a win rate that can disagree with itself, and this one is a
 * claim about the customer's own business.
 */
import { describe, expect, it } from "vitest";

import { rateBefore, showsRate } from "./pipeline-card";

describe(rateBefore, () => {
  it("says what it was, when that is something else", () => {
    expect(rateBefore(75, 60)).toBe(60);
  });

  it("says nothing when it is the same, or a side is missing", () => {
    expect(rateBefore(75, 75)).toBeNull();
    expect(rateBefore(75, null)).toBeNull();
    expect(rateBefore(null, 60)).toBeNull();
  });
});

describe("#540 showsRate", () => {
  it("withholds the figure whenever the sentence was withheld", () => {
    // `pipelineInsight` says nothing below five decided jobs, on the stated
    // grounds that a rate off two quotes is "noise presented as an
    // achievement". This card printed that rate at 24px beside its own words
    // saying it was too early to call — the panel contradicting itself.
    expect(showsRate(33, null)).toBe(false);
    expect(showsRate(100, null)).toBe(false);
  });

  it("shows it when the server stands behind it", () => {
    // The other half, without which the assertion above passes just as well on
    // a card that never shows a rate at all.
    expect(showsRate(67, "You win 67% of the quotes that get an answer.")).toBe(true);
  });

  it("shows nothing when there is no rate, whatever the sentence says", () => {
    expect(showsRate(null, "anything")).toBe(false);
    expect(showsRate(null, null)).toBe(false);
  });
});
