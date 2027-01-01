import { callLooksSpam, DEFAULT_LOCALE } from '@loonext/shared';
import type { CallEndReason, CallRouting } from '@loonext/shared';

import { makeTranslate } from '@/i18n/translate';
import type { MessageKey, Translate } from '@/i18n/translate';
import type { Call } from '@/lib/api/types';

import { formatCallDuration as abbreviateCallDuration } from "./call-duration";
import { formatPhone } from "./phone";

const callDurationKeys = {
  hours: "misc.callDurationHours",
  minutes: "misc.callDurationMinutes",
  seconds: "misc.callDurationSeconds",
} as const;

export function formatCallDuration(seconds: number, t: Translate = makeTranslate(DEFAULT_LOCALE)): string {
  return abbreviateCallDuration(seconds, (unit, count) => t(callDurationKeys[unit], { count }));
}

type CallerFields = Pick<Call, "contact_name" | "caller_name" | "caller_e164">;

/** Who called: linked contact name, else the CNAM dip (D43), else the formatted number. */
export function knownCaller(call: CallerFields): string | null {
  return (
    call.contact_name?.trim() ||
    call.caller_name?.trim() ||
    (call.caller_e164 ? formatPhone(call.caller_e164) : null)
  );
}

/** `knownCaller`, or "Unknown caller" in the reader's language. */
export function callerName(call: CallerFields, t: Translate): string {
  return knownCaller(call) ?? t("shell.unknownCaller");
}

/** #721: why no phone rang, or null when the call rang (or predates the column). */
export function callRoutingReason(
  routing: CallRouting | null,
  t: Translate = makeTranslate(DEFAULT_LOCALE),
): string | null {
  switch (routing) {
    case "blocked": {
      return t("misc.callRoutingBlocked");
    }
    case "line_busy": {
      return t("misc.callRoutingLineBusy");
    }
    case "screened": {
      return t("misc.callRoutingScreened");
    }
    case "after_hours": {
      return t("misc.callRoutingAfterHours");
    }
    case "paused": {
      return t("misc.callRoutingPaused");
    }
    case "over_cap": {
      return t("misc.callRoutingOverCap");
    }
    case "nobody_reachable": {
      return t("misc.callRoutingNobodyReachable");
    }
    default: {
      return null;
    }
  }
}

/**
 * #725: why a call ended, or null where the outcome already says it ("Answered",
 * a voicemail that was left, an outbound "Called, no answer").
 */
const END_REASON_KEYS: Record<CallEndReason, MessageKey | null> = {
  answered: null,
  left_voicemail: null,
  no_answer: null,
  caller_hung_up: "misc.callEndedCallerHungUp",
  no_answer_in_time: "misc.callEndedNoAnswerInTime",
  declined_by_everyone: "misc.callEndedDeclinedByEveryone",
  nobody_reachable: "misc.callEndedNobodyReachable",
  rejected_blocked: "misc.callEndedRejectedBlocked",
  rejected_over_limit: "misc.callEndedRejectedOverLimit",
  line_paused: "misc.callEndedLinePaused",
  stuck_call_cleaned_up: "misc.callEndedStuckCallCleanedUp",
  intent_expired: "misc.callEndedIntentExpired",
  voicemail_failed: "misc.callEndedVoicemailFailed",
  carrier_refused: "misc.callEndedCarrierRefused",
  placer_hung_up: "misc.callEndedPlacerHungUp",
  customer_hung_up: "misc.callEndedCustomerHungUp",
};

export function callEndReason(
  reason: CallEndReason | null | undefined,
  t: Translate = makeTranslate(DEFAULT_LOCALE),
): string | null {
  const key = reason ? END_REASON_KEYS[reason] : null;
  return key ? t(key) : null;
}

interface ReturnableCall {
  routing?: CallRouting | null;
  direction?: string;
  outcome: string | null;
  returned?: boolean;
  opted_out?: boolean;
  screening_result?: string | null;
  caller_name?: string | null;
  contact_name?: string | null;
}

/**
 * The carrier marked a stranger's call as likely spam and they left no message, so nobody rings
 * back. Somebody in Contacts, or with a voicemail, still waits: the mark can be wrong.
 */
export function isSpamWithoutWords(call: ReturnableCall): boolean {
  return (
    call.outcome === "missed" &&
    !call.contact_name?.trim() &&
    callLooksSpam(call.screening_result, call.caller_name)
  );
}

/** D262: they rang, nobody picked up, and nobody has talked to them since. Not somebody we blocked or may not contact. */
export function isStillMissed(call: ReturnableCall): boolean {
  return (
    call.outcome === "missed" &&
    call.direction !== "outbound" &&
    !call.returned &&
    !call.opted_out &&
    call.routing !== "blocked" &&
    !isSpamWithoutWords(call)
  );
}

/**
 * The calls in a list, newest first, that somebody still has to return: one for each caller, their
 * newest. Three calls from one customer are one call to make.
 */
export function callsToReturn(
  calls: readonly (ReturnableCall & {
    id: string;
    contact_id: string | null;
    caller_e164: string | null;
  })[],
): ReadonlySet<string> {
  const callers = new Set<string>();
  const ids = new Set<string>();
  for (const call of calls) {
    const waits =
      isStillMissed(call) ||
      (call.outcome === "voicemail" && call.direction !== "outbound" && !call.returned);
    if (!waits) continue;
    const caller = call.contact_id ?? call.caller_e164;
    if (caller !== null) {
      if (callers.has(caller)) continue;
      callers.add(caller);
    }
    ids.add(call.id);
  }
  return ids;
}

/** A message nobody on the crew has heard, from somebody nobody has talked to since. */
export function isNewVoicemail(call: ReturnableCall & { voicemail_heard?: boolean }): boolean {
  return (
    call.outcome === "voicemail" &&
    call.direction !== "outbound" &&
    call.voicemail_heard === false &&
    !call.returned
  );
}

/** One row of a list of calls: the newest of them, and how many it stands for. */
export interface FoldedCall<T> {
  call: T;
  times: number;
}

/**
 * Somebody who rings three times in a row is one row. Only calls nobody picked up fold, and only
 * within a day, since those hold nothing but their time. A talk and a voicemail keep a row each.
 */
export function foldCalls<
  T extends {
    outcome: string | null;
    direction?: string;
    contact_id: string | null;
    caller_e164: string | null;
    started_at: string;
  },
>(calls: readonly T[]): FoldedCall<T>[] {
  const rows: FoldedCall<T>[] = [];
  for (const call of calls) {
    const above = rows[rows.length - 1];
    const caller = call.contact_id ?? call.caller_e164;
    if (
      above &&
      caller !== null &&
      caller === (above.call.contact_id ?? above.call.caller_e164) &&
      call.outcome === "missed" &&
      above.call.outcome === "missed" &&
      call.direction === above.call.direction &&
      new Date(call.started_at).toDateString() === new Date(above.call.started_at).toDateString()
    ) {
      above.times += 1;
    } else {
      rows.push({ call, times: 1 });
    }
  }
  return rows;
}

/** The row's plain-language outcome line. D38: outbound calls speak from
 *  the crew's side ("You called…"; a customer no-answer is "Called, no answer",
 *  never "Missed" — nothing was missed by the crew). A null outcome is a
 *  session still in flight — say so ("Calling…" / "In progress"), never the
 *  meaningless bare "Call" (#133). */
export function callOutcomeLabel(
  call: {
    outcome: "answered" | "voicemail" | "missed" | null;
    direction?: "inbound" | "outbound";
    forward_seconds: number;
    /** #191: the acting member's resolved name — the placer of an outbound call,
     *  the answerer of an inbound one. Names WHO on an answered call so a crew's
     *  log doesn't mis-attribute every member's call to the viewer. */
    answered_by_name?: string | null;
    /** #721: where the call went when it arrived. */
    routing?: CallRouting | null;
    /** #725: why it ended. */
    ended_reason?: CallEndReason | null;
  },
  t: Translate = makeTranslate(DEFAULT_LOCALE),
  /** How many calls nobody picked up this line stands for. Why each ended is on its own page. */
  times = 1,
): string {
  const outbound = call.direction === "outbound";
  if (times > 1) return t(outbound ? "misc.callNoAnswerTimes" : "misc.callMissedTimes", { count: times });
  const dur = call.forward_seconds > 0
    ? `, ${formatCallDuration(call.forward_seconds, t)}`
    : "";
  const actor = call.answered_by_name ?? null;
  // Where the call went explains a call nobody answered better than how it
  // ended: "After hours, nobody on call" over "The caller hung up".
  // A voicemail already says that nobody answered.
  const reason =
    callRoutingReason(call.routing ?? null, t) ??
    (call.outcome === "voicemail" ? null : callEndReason(call.ended_reason, t));
  const why = reason ? `. ${reason}` : "";
  switch (call.outcome) {
    case "missed": {
      return `${outbound ? t("misc.callNoAnswer") : t("misc.callMissed")}${why}`;
    }
    case "voicemail": {
      return `${t("misc.callVoicemail")}${why}`;
    }
    case "answered": {
      if (outbound) {
        // "Sam called" when the placer is known; "You called" (crew's-side
        // framing) for legacy/pre-#211 rows that carry no placer.
        return `${
          actor ? t("misc.callPlacedBy", { name: actor }) : t("misc.callYouCalled")
        }${dur}`;
      }
      // "Answered by Sam" when the answerer is known; bare "Answered" otherwise.
      return `${
        actor ? t("misc.callAnsweredBy", { name: actor }) : t("misc.callAnswered")
      }${dur}`;
    }
    default: {
      return outbound ? t("misc.callCalling") : t("misc.callInProgress");
    }
  }
}
