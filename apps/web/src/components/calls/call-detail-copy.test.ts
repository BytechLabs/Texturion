/**
 * #336 — the call permalink's judgement call.
 *
 * The page itself is layout; this function decides what it SAYS, and it has a
 * state that reads as a bug if it is got wrong. The transcript pipeline
 * is best-effort by design — transcription can be off, over the monthly cap,
 * or simply fail — so "no words" is a normal outcome, and a reader has to be
 * able to tell "we tried and there was nothing" from "we never tried".
 */
import { describe, expect, it } from "vitest";

import { transcriptState } from "./call-detail-copy";
import { makeTranslate } from "@/i18n/translate";
import type { CallDetail } from "@/lib/api/types";

/**
 * #228: the sentences now live in the catalogue, so the function takes the
 * reader's `t`. Asserting the ENGLISH strings is still the right test — it is
 * what the catalogue holds, and a French reader's copy is guarded by `tsc`
 * rather than by a second set of assertions here.
 */
const t = makeTranslate("en");

const base = {
  outcome: "voicemail",
  direction: "inbound",
  has_voicemail: true,
  voicemail_transcript: null,
  voicemail_transcript_attempted_at: null,
} as unknown as CallDetail;

const call = (over: Partial<CallDetail>) => ({ ...base, ...over });

describe("the honest transcript state", () => {
  it("shows the words when there are words", () => {
    const state = transcriptState(call({ voicemail_transcript: "Leaking tap." }), t);
    expect(state).toEqual({ text: "Leaking tap.", muted: false });
  });

  it("distinguishes 'we tried and heard nothing' from 'we never tried'", () => {
    // The distinction the reader needs, and the one an empty panel destroys.
    const tried = transcriptState(
      call({ voicemail_transcript_attempted_at: "2026-07-29T10:00:00Z" }),
      t,
    );
    const never = transcriptState(call({}), t);
    expect(tried?.text).toContain("couldn't make out");
    expect(never?.text).toContain("hasn't been written down yet");
    expect(tried?.text).not.toBe(never?.text);
  });

  it("never implies a voicemail exists when none was left", () => {
    const state = transcriptState(call({ has_voicemail: false, outcome: "missed" }), t);
    expect(state).toBeNull();
  });

  it("does not contradict the outcome when the recording failed to save", () => {
    // A call CAN end as `voicemail` with no stored recording. Saying "no
    // voicemail was left" there contradicts the outcome line directly above
    // it, which reads as a broken page rather than a missing file.
    const state = transcriptState(call({ has_voicemail: false, outcome: "voicemail" }), t);
    expect(state?.text).toContain("recording didn't save");
  });

  it("says the recording still plays when the words failed", () => {
    // A failed transcript is not a reason to hide the audio — the audio is the
    // thing we actually have.
    const state = transcriptState(
      call({ voicemail_transcript_attempted_at: "2026-07-29T10:00:00Z" }),
      t,
    );
    expect(state?.text).toContain("still plays");
  });
});
