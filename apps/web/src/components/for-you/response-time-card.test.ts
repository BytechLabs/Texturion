/**
 * #239 — the copy the card puts in front of the owner.
 *
 * Every case here is one where the easy sentence would be a flattering one. The
 * issue is explicit that the first disagreement with the crew's gut ends the
 * metric's usefulness, and a panel that only ever congratulates is the fastest
 * way there.
 */
import { describe, expect, it } from "vitest";

import { arcSentence, comparison, unansweredLine } from "./response-time-card";
import { makeTranslate } from "@/i18n/translate";
import type { ResponseTimeReport } from "@/lib/api/reports";

/**
 * #228: the sentences moved to `i18n/sections/inbox.ts`, so the expectations
 * below now assert what an ENGLISH reader is shown — read through the same
 * catalogue the component reads, rather than compared against a literal that
 * would go stale the moment the catalogue changed.
 */
const t = makeTranslate("en");

function report(over: Partial<ResponseTimeReport>): ResponseTimeReport {
  return {
    window: { days: 30, since: "", until: "" },
    leads: 10,
    answered: 8,
    unanswered: 2,
    median_seconds: 240,
    p90_seconds: 3600,
    business_hours: { leads: 6, answered: 5, median_seconds: 180 },
    after_hours: { leads: 4, answered: 3, median_seconds: 900 },
    by_number: [],
    by_member: null,
    per_member_enabled: false,
    baseline: null,
    baseline_unavailable: null,
    improved_by_seconds: null,
    split_truncated: false,
    split_row_limit: 5000,
    ...over,
  };
}

describe(arcSentence, () => {
  it("leads with the improvement, in the words a contractor repeats", () => {
    const sentence = arcSentence(
      report({
        median_seconds: 240,
        improved_by_seconds: 10_560,
        baseline: {
          since: "",
          until: "",
          leads: 5,
          answered: 5,
          median_seconds: 10_800,
        },
      }),
      t,
    );
    expect(sentence).toBe("Down from 3 hr when you started");
  });

  it("says so when the workspace got SLOWER", () => {
    // A metric that only reports improvement is one nobody believes. This is the
    // sentence that keeps the other one credible.
    const sentence = arcSentence(
      report({
        median_seconds: 10_800,
        improved_by_seconds: -10_560,
        baseline: {
          since: "",
          until: "",
          leads: 5,
          answered: 5,
          median_seconds: 240,
        },
      }),
      t,
    );
    expect(sentence).toBe("Up from 4 min when you started");
  });

  it("draws no arc without a baseline, whatever the delta claims", () => {
    expect(arcSentence(report({ improved_by_seconds: 9999 }), t)).toBeNull();
  });

  it("draws no arc for a sub-minute change", () => {
    expect(
      arcSentence(
        report({
          improved_by_seconds: 30,
          baseline: {
            since: "",
            until: "",
            leads: 5,
            answered: 5,
            median_seconds: 270,
          },
        }),
        t,
      ),
    ).toBeNull();
  });
});

describe(comparison, () => {
  const baseline = { since: "", until: "", leads: 5, answered: 5, median_seconds: 270 };

  it("says nothing while there is nothing to compare to", () => {
    for (const reason of ["too_new", "no_answered_leads", "collecting"] as const) {
      expect(comparison(report({ baseline_unavailable: reason }), t)).toBeNull();
    }
    expect(comparison(report({ baseline, median_seconds: null }), t)).toBeNull();
  });

  it("says flat is flat", () => {
    expect(comparison(report({ baseline }), t)).toBe("About the same as when you started");
  });
});

describe(unansweredLine, () => {
  it("names one lead in the singular, because it often is one", () => {
    // "1 new customers nobody answered" is the kind of thing that makes a careful reader
    // stop trusting the rest of the panel.
    expect(unansweredLine(1, t)).toBe("1 new customer nobody answered");
    expect(unansweredLine(2, t)).toBe("2 new customers nobody answered");
  });
});
