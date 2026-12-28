/**
 * #523 — the one rule for giving a number up.
 *
 * THE RULE. Three clients answered one irreversible question three ways. Web's
 * was the loosest — any status with digits — so it offered "give it up for good"
 * to a workspace whose numbers are suspended because a card was declined, where
 * the answer is the card and the press cannot be undone. Web's was also, in a
 * different place, the tightest: a ported line never reaches this control at
 * all, which is what left a held ported number with no way out of a browser.
 *
 */
import { describe, expect, it } from "vitest";

import type { NumberStatus } from "@/lib/api/types";

import { mayReleaseNumber } from "./release-number";

const E164 = "+14155550142";

/**
 * Every status, and whether it may be released while the subscription is live.
 *
 * A `Record` keyed by the union rather than a list, so a new `NumberStatus`
 * cannot be added without someone deciding what happens to the one control on
 * this screen that cannot be taken back. A list would have silently defaulted it
 * to "not covered by any test".
 */
const RELEASABLE_ON_A_LIVE_SUBSCRIPTION: Record<NumberStatus, boolean> = {
  active: true,
  suspended: true,
  provisioning: false,
  provision_failed: false,
  released: false,
};

describe("mayReleaseNumber — one rule, three clients", () => {
  it("answers every status the same way on a live subscription", () => {
    for (const [status, expected] of Object.entries(
      RELEASABLE_ON_A_LIVE_SUBSCRIPTION,
    ) as [NumberStatus, boolean][]) {
      expect(mayReleaseNumber(status, E164, true), status).toBe(expected);
    }
  });

  it("lets an owner give up a HELD number — the D6 defect", () => {
    // Releasing is the only way to stop paying a held line's carrier rent, the
    // only way to free the Starter slot, and the only way through the
    // Pro-to-Starter downgrade gate. `DELETE /v1/numbers/:id` has always allowed
    // it.
    expect(mayReleaseNumber("suspended", E164, true)).toBe(true);
  });

  it("withholds it when the PAYMENT is the problem, not the plan", () => {
    // A past-due workspace has every number suspended and the fix is the card.
    // This is the clause web did not have and Android argued for.
    expect(mayReleaseNumber("suspended", E164, false)).toBe(false);
    // …and the clause is about the hold alone. A working number is still the
    // owner's to give up whatever the subscription is doing.
    expect(mayReleaseNumber("active", E164, false)).toBe(true);
  });

  it("refuses a row with no digits, whatever its status", () => {
    // More than cosmetic: the confirmation asks the reader to type the number
    // back, which nobody can do for a row that has none.
    for (const status of Object.keys(
      RELEASABLE_ON_A_LIVE_SUBSCRIPTION,
    ) as NumberStatus[]) {
      expect(mayReleaseNumber(status, null, true), status).toBe(false);
    }
  });
});
