/**
 * #129/#133 pure call-display helpers: talk-time formatting and the
 * direction-aware outcome line, including the in-flight (null-outcome)
 * labels — the bare "Call" placeholder must never render.
 */
import { CALL_END_REASONS } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import {
  callEndReason,
  callerName,
  callOutcomeLabel,
  callsToReturn,
  foldCalls,
  formatCallDuration,
  isNewVoicemail,
  isStillMissed,
  knownCaller,
} from "./call";

describe(formatCallDuration, () => {
  it("renders seconds-only under a minute", () => {
    expect(formatCallDuration(58)).toBe("58s");
    expect(formatCallDuration(0)).toBe("0s");
  });

  it("renders whole minutes without a dangling 0s", () => {
    expect(formatCallDuration(120)).toBe("2m");
  });

  it("renders minutes and seconds", () => {
    expect(formatCallDuration(272)).toBe("4m 32s");
  });

  it("clamps negatives to zero", () => {
    expect(formatCallDuration(-5)).toBe("0s");
  });

  it("rolls over to hours (#570)", () => {
    // Before this a three-hour call read "183m 12s". Nothing caps talk time —
    // the call code's timeouts bound RINGING and a transfer, not a connected
    // call — so a crew member who leaves one open produces it today.
    expect(formatCallDuration(3 * 3600 + 3 * 60 + 12)).toBe("3h 3m");
    expect(formatCallDuration(3600)).toBe("1h");
    // The hour boundary in both directions, which is where an off-by-one lives.
    expect(formatCallDuration(3599)).toBe("59m 59s");
    expect(formatCallDuration(3601)).toBe("1h");
  });

  it("drops the seconds past an hour, and keeps them under one", () => {
    // "3h 3m 12s" is three facts where the reader wanted one. Under an hour the
    // seconds are exactly what somebody is scanning for.
    expect(formatCallDuration(3600 + 59)).toBe("1h");
    expect(formatCallDuration(59)).toBe("59s");
  });
});

describe(callOutcomeLabel, () => {
  it("uses the Canadian French outcome, reason and elapsed units", () => {
    const t = makeTranslate("fr-CA");
    expect(
      callOutcomeLabel({ outcome: "missed", forward_seconds: 0, ended_reason: "caller_hung_up" }, t),
    ).toBe("Manqué. L'appelant a raccroché");
    expect(
      callOutcomeLabel({ outcome: "voicemail", forward_seconds: 0, ended_reason: "no_answer_in_time" }, t),
    ).toBe("Message vocal");
    expect(
      callOutcomeLabel({ outcome: "answered", forward_seconds: 66, answered_by_name: "Sam" }, t),
    ).toBe("Pris par Sam, 1 min 6 s");
    expect(
      callOutcomeLabel({ outcome: "answered", forward_seconds: 3666, direction: "outbound", answered_by_name: "Sam" }, t),
    ).toBe("Sam a appelé, 1 h 1 min");
  });

  it("inbound misses are 'Missed'", () => {
    expect(
      callOutcomeLabel({ outcome: "missed", direction: "inbound", forward_seconds: 0 }),
    ).toBe("Missed");
  });

  it("#721: says why no phone rang, and nothing when the call rang", () => {
    expect(
      callOutcomeLabel({
        outcome: "voicemail",
        direction: "inbound",
        forward_seconds: 0,
        routing: "after_hours",
      }),
    ).toBe("Voicemail. After hours, nobody on call");
    expect(
      callOutcomeLabel({
        outcome: "missed",
        direction: "inbound",
        forward_seconds: 0,
        routing: "nobody_reachable",
      }),
    ).toBe("Missed. Nobody could be rung");
    expect(
      callOutcomeLabel({ outcome: "missed", direction: "inbound", forward_seconds: 0, routing: "rang" }),
    ).toBe("Missed");
    expect(
      callOutcomeLabel({ outcome: "missed", direction: "inbound", forward_seconds: 0, routing: null }),
    ).toBe("Missed");
  });

  it("D38: an outbound no-answer is 'Called, no answer', never 'Missed'", () => {
    expect(
      callOutcomeLabel({ outcome: "missed", direction: "outbound", forward_seconds: 0 }),
    ).toBe("Called, no answer");
  });

  it("voicemail reads the same both directions", () => {
    expect(
      callOutcomeLabel({ outcome: "voicemail", direction: "inbound", forward_seconds: 0 }),
    ).toBe("Voicemail");
    expect(
      callOutcomeLabel({ outcome: "voicemail", direction: "outbound", forward_seconds: 0 }),
    ).toBe("Voicemail");
  });

  it("answered carries talk time when there is any", () => {
    expect(
      callOutcomeLabel({ outcome: "answered", direction: "inbound", forward_seconds: 272 }),
    ).toBe("Answered, 4m 32s");
    expect(
      callOutcomeLabel({ outcome: "answered", direction: "inbound", forward_seconds: 0 }),
    ).toBe("Answered");
  });

  it("D38: outbound answered speaks from the crew's side", () => {
    expect(
      callOutcomeLabel({ outcome: "answered", direction: "outbound", forward_seconds: 192 }),
    ).toBe("You called, 3m 12s");
    expect(
      callOutcomeLabel({ outcome: "answered", direction: "outbound", forward_seconds: 0 }),
    ).toBe("You called");
  });

  it("#191: names the acting placer/answerer on an answered call", () => {
    expect(
      callOutcomeLabel({
        outcome: "answered",
        direction: "outbound",
        forward_seconds: 192,
        answered_by_name: "Sam",
      }),
    ).toBe("Sam called, 3m 12s");
    expect(
      callOutcomeLabel({
        outcome: "answered",
        direction: "inbound",
        forward_seconds: 272,
        answered_by_name: "Sam",
      }),
    ).toBe("Answered by Sam, 4m 32s");
  });

  it("#191: falls back when the actor is unknown (legacy rows) — 'You called' / 'Answered'", () => {
    expect(
      callOutcomeLabel({ outcome: "answered", direction: "outbound", forward_seconds: 0 }),
    ).toBe("You called");
    expect(
      callOutcomeLabel({ outcome: "answered", direction: "inbound", forward_seconds: 0 }),
    ).toBe("Answered");
  });

  it("#133: a null outcome is in flight — 'Calling…' outbound, 'In progress' inbound", () => {
    expect(
      callOutcomeLabel({ outcome: null, direction: "outbound", forward_seconds: 0 }),
    ).toBe("Calling…");
    expect(
      callOutcomeLabel({ outcome: null, direction: "inbound", forward_seconds: 0 }),
    ).toBe("In progress");
  });

  it("a legacy row with no direction reads as inbound and never says bare 'Call'", () => {
    expect(callOutcomeLabel({ outcome: null, forward_seconds: 0 })).toBe(
      "In progress",
    );
  });
});

describe(isStillMissed, () => {
  it("is a call from them that nobody took or returned (D262)", () => {
    const missed = { direction: "inbound", outcome: "missed" };
    expect(isStillMissed(missed)).toBe(true);
    expect(isStillMissed({ ...missed, returned: true })).toBe(false);
    expect(isStillMissed({ ...missed, direction: "outbound" })).toBe(false);
    expect(isStillMissed({ ...missed, outcome: "answered" })).toBe(false);
    expect(isStillMissed({ ...missed, routing: "blocked" })).toBe(false);
  });
});

describe(callsToReturn, () => {
  const call = { direction: "inbound", contact_id: null, caller_e164: null };

  it("skips a stranger's likely spam, unless they left a voicemail", () => {
    const spam = { ...call, outcome: "missed", screening_result: "spam_likely" };
    expect(isStillMissed(spam)).toBe(false);
    expect(isStillMissed({ ...spam, contact_name: "Maria" })).toBe(true);
    expect([...callsToReturn([{ ...spam, id: "1", outcome: "voicemail" }])]).toStrictEqual(["1"]);
  });

  it("skips somebody who opted out, since nobody may call them (D279)", () => {
    expect(isStillMissed({ ...call, outcome: "missed", opted_out: true })).toBe(false);
  });

  it("has one for each caller, the newest", () => {
    const calls = [
      { ...call, id: "3", outcome: "missed", contact_id: "maria" },
      { ...call, id: "2", outcome: "voicemail", contact_id: "maria" },
      { ...call, id: "leo", outcome: "missed", caller_e164: "+14155550123" },
      { ...call, id: "hidden", outcome: "missed" },
      { ...call, id: "hidden-too", outcome: "missed" },
      { ...call, id: "sam", outcome: "answered", contact_id: "sam" },
      { ...call, id: "ana", outcome: "missed", contact_id: "ana", returned: true },
    ];
    expect([...callsToReturn(calls)]).toStrictEqual(["3", "leo", "hidden", "hidden-too"]);
  });
});

describe(foldCalls, () => {
  const call = (id: string, over: Record<string, unknown> = {}) => ({
    id, outcome: "missed", direction: "inbound", contact_id: "maria", caller_e164: null,
    started_at: "2026-08-08T18:00:00", ...over,
  });
  const folded = (...calls: ReturnType<typeof call>[]) => foldCalls(calls).map(({ call: { id }, times }) => [id, times]);

  it("makes one row of somebody who rang three times (D279)", () => {
    expect(folded(call("a"), call("b"), call("c"))).toEqual([["a", 3]]);
    expect(folded(call("a", { direction: "outbound" }), call("b", { direction: "outbound" }))).toEqual([["a", 2]]);
  });

  it.each([
    ["somebody else rang in between", { contact_id: "jake" }],
    ["a caller with no number", { contact_id: null }],
    ["a voicemail, which holds words", { outcome: "voicemail" }],
    ["a talk", { outcome: "answered" }],
    ["a call the other way", { direction: "outbound" }],
    ["another day", { started_at: "2026-08-07T18:00:00" }],
  ])("keeps a row for %s", (_, over) => {
    expect(folded(call("a"), call("b", over), call("c"))).toEqual([["a", 1], ["b", 1], ["c", 1]]);
  });

  it("a voicemail says only where the call went, since nobody answered it", () => {
    expect(callOutcomeLabel({ outcome: "voicemail", forward_seconds: 0, ended_reason: "no_answer_in_time" })).toBe("Voicemail");
  });

  it("says how many in words", () => {
    expect(callOutcomeLabel({ outcome: "missed", forward_seconds: 0, ended_reason: "caller_hung_up" }, undefined, 3)).toBe("Missed 3 times");
    expect(callOutcomeLabel({ outcome: "missed", direction: "outbound", forward_seconds: 0 }, undefined, 2)).toBe("Called 2 times, no answer");
  });
});

describe(isNewVoicemail, () => {
  const voicemail = { outcome: "voicemail", direction: "inbound", voicemail_heard: false, returned: false };

  it("is one nobody has heard, from somebody nobody has got back to (D279)", () => {
    expect(isNewVoicemail(voicemail)).toBe(true);
    expect(isNewVoicemail({ ...voicemail, voicemail_heard: true })).toBe(false);
    expect(isNewVoicemail({ ...voicemail, returned: true })).toBe(false);
    expect(isNewVoicemail({ ...voicemail, voicemail_heard: undefined })).toBe(false);
    expect(isNewVoicemail({ ...voicemail, outcome: "missed" })).toBe(false);
  });
});

describe(knownCaller, () => {
  const nobody = { contact_name: null, caller_name: null, caller_e164: null };

  it("prefers the contact, then the carrier's name, then the number", () => {
    const caller = {
      contact_name: "Dana Fix-It",
      caller_name: "DANA F",
      caller_e164: "+14155550134",
    };
    expect(knownCaller(caller)).toBe("Dana Fix-It");
    expect(knownCaller({ ...caller, contact_name: null })).toBe("DANA F");
    expect(knownCaller({ ...nobody, caller_e164: "+14155550134" })).toBe(
      "(415) 555-0134",
    );
  });

  it("is null when nothing is known, and named in the reader's language", () => {
    expect(knownCaller(nobody)).toBeNull();
    expect(callerName(nobody, makeTranslate("en"))).toBe("Unknown caller");
    expect(callerName(nobody, makeTranslate("fr-CA"))).toBe("Appelant inconnu");
  });
});

describe("#725 why a call ended", () => {
  it("a missed call says why nobody picked up", () => {
    expect(
      callOutcomeLabel({ outcome: "missed", forward_seconds: 0, ended_reason: "no_answer_in_time" }),
    ).toBe("Missed. Nobody answered in time");
    expect(
      callOutcomeLabel({ outcome: "missed", forward_seconds: 0, ended_reason: "caller_hung_up" }),
    ).toBe("Missed. The caller hung up");
  });

  it("where the call went outranks how it ended", () => {
    expect(
      callOutcomeLabel({
        outcome: "voicemail",
        forward_seconds: 0,
        routing: "after_hours",
        ended_reason: "left_voicemail",
      }),
    ).toBe("Voicemail. After hours, nobody on call");
  });

  it("an outbound call the carrier refused says so", () => {
    expect(
      callOutcomeLabel({
        outcome: "missed",
        direction: "outbound",
        forward_seconds: 0,
        ended_reason: "carrier_refused",
      }),
    ).toBe("Called, no answer. The carrier refused the call");
  });

  it("every reason the outcome does not already say has words", () => {
    const saidByOutcome = new Set(["answered", "left_voicemail", "no_answer"]);
    for (const reason of CALL_END_REASONS) {
      expect(callEndReason(reason) === null, reason).toBe(saidByOutcome.has(reason));
    }
  });
});
