/**
 * Missed-call classification + the missed-call text-back (MCTB).
 *
 * D43 (#135): the browser is the phone — an unanswered inbound call (nobody
 * answered a browser ring, the caller reached voicemail, the line was busy,
 * or the workspace was gated) is a MISS, and the text-back fires once per
 * call. computeMissedFromEvent stays a PURE cause-table classifier over
 * (eventType, hangup cause, AMD verdict, leg): deciding from the leg tag —
 * the state captured at call time — means a mid-call settings change can
 * never flip how an in-flight call is computed. The legacy forward-leg
 * vocabulary remains for calls in flight across the D43 deploy; nothing
 * dials a cell anymore.
 */
import {
  copyFor,
  effectiveMctbMessage,
  estimateSegments,
  isUsCaDestination,
  resolveLocale,
  resolveNumberIdentity,
} from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { ApiError } from "../http/errors";
import { notifyMissedCall } from "../notifications/missed-call";
import { guardedMissedCallText } from "./auto-send-missed";
import { autoReplyThrottleSeconds } from "./automatic-text-settings";
import { applySendMergeFields } from "./merge";
import { dispatchOutbound, runPreSendGates } from "./send";
import type { SendClearance } from "./send";

/** Hangup causes that mean the forward leg was NOT answered by a human. */
const MISSED_HANGUP_CAUSES = new Set([
  "timeout",
  "time_out",
  "no_answer",
  "noanswer",
  "busy",
  "user_busy",
  "rejected",
  "call_rejected",
  "originator_cancel",
  "unallocated_number",
]);

/** AMD results that mean a human did NOT pick up (voicemail / IVR / machine). */
const MISSED_AMD_RESULTS = new Set(["machine", "not_human", "fax"]);
/** AMD result that means a person DID pick up — do not text. */
const HUMAN_AMD_RESULT = "human";

export type MissedComputeOutcome =
  | { missed: true }
  | { missed: false; reason: "human_answered" | "not_terminal" | "inbound_leg" };

/**
 * PURE missed-call computation over one Call-Control event. The `leg` comes
 * from the event's echoed client_state tag — the routing decision CAPTURED AT
 * CALL TIME (voice-webhook.ts stamps 'mctb_forward|<caller>' on the dialed
 * leg and 'mctb_inbound_fwd' on the inbound leg it forwarded; an untagged leg
 * means we issued no commands, i.e. the no-forward path). Deciding from the
 * tag instead of re-reading the company means a mid-call forward_to_cell
 * settings change can never flip how an in-flight call is computed.
 */
export function computeMissedFromEvent(args: {
  eventType: string;
  hangupCause?: string | null;
  amdResult?: string | null;
  leg: "forward" | "inbound_forwarded" | "inbound_untagged";
}): MissedComputeOutcome {
  const { eventType, hangupCause, amdResult, leg } = args;

  // AMD verdict on the forward leg: 'human' answered (not missed); 'machine' /
  // 'not_human' means voicemail took it (missed). This can arrive before the
  // leg hangs up, so it is a terminal signal in its own right.
  if (eventType === "call.machine.detection.ended" && leg === "forward") {
    const result = (amdResult ?? "").toLowerCase();
    if (result === HUMAN_AMD_RESULT) {
      return { missed: false, reason: "human_answered" };
    }
    if (MISSED_AMD_RESULTS.has(result)) {
      return { missed: true };
    }
    // 'not_sure' / unknown AMD: wait for the leg's hangup to decide.
    return { missed: false, reason: "not_terminal" };
  }

  if (eventType === "call.hangup") {
    if (leg === "forward") {
      // The forward leg's hangup carries the verdict.
      const cause = (hangupCause ?? "").toLowerCase();
      if (MISSED_HANGUP_CAUSES.has(cause)) {
        return { missed: true };
      }
      // 'normal_clearing' after a human answered and hung up is NOT missed —
      // but a human-answered call is caught by the AMD 'human' branch above and
      // short-circuited before it ever reaches here in the enabled path. A bare
      // normal hangup with no AMD human verdict (e.g. AMD disabled) is treated
      // as answered to avoid texting someone a human just spoke to.
      return { missed: false, reason: "human_answered" };
    }
    if (leg === "inbound_forwarded") {
      // The inbound leg of a FORWARDED call hangs up too, but only the forward
      // leg decides — never double-compute from this side.
      return { missed: false, reason: "inbound_leg" };
    }
    // Untagged inbound leg = the no-forward path (we never answered): the
    // hangup IS a missed call — nobody could have answered it live.
    return { missed: true };
  }

  // Any other event (call.initiated, call.answered, …) is not terminal.
  return { missed: false, reason: "not_terminal" };
}

/** Company MCTB settings the send path needs. */
interface MctbSettings {
  name: string;
  mctb_enabled: boolean;
  mctb_message: string | null;
  subscription_status: string;
  /** #228: the language the business works in. */
  locale: string | null;
  /** Minutes between automatic replies on one conversation; the workspace sets it. */
  auto_reply_cooldown_minutes?: number | null;
}

/**
 * What the text-back path did, for the webhook's #132 crew-alert decision:
 * `alerted` true means THIS function already fired notifyMissedCall (the
 * text-dispatched path — its claim keeps that exactly-once across ledger
 * replays, and it alone knows whether the send landed, so it alone can pick
 * the sent/failed copy); false means the caller owns the alert with 'none'
 * copy (MCTB off/unauthored, opted-out, throttled, non-textable caller,
 * webhook redelivery — no text was attempted in any of them).
 */
export interface MissedCallTextOutcome {
  alerted: boolean;
}

const NO_TEXT: MissedCallTextOutcome = { alerted: false };

/** The customer who called, by any of their numbers, or null for a stranger. */
async function knownCaller(
  db: SupabaseClient, companyId: string, callerE164: string,
): Promise<{ name: string | null; locale: string | null } | null> {
  const customers = () => db.from("contacts").select("name,locale")
    .eq("company_id", companyId).is("deleted_at", null).limit(1);
  const first = await customers().eq("phone_e164", callerE164);
  if (first.data?.[0]) return first.data[0];
  const other = await db.from("contact_phones").select("contact_id")
    .eq("company_id", companyId).eq("phone_e164", callerE164).limit(1);
  const contactId = other.data?.[0]?.contact_id;
  if (!contactId) return null;
  const second = await customers().eq("id", contactId);
  return second.data?.[0] ?? null;
}

/**
 * Fire the missed-call text-back for a COMPUTED-MISSED call. Best-effort: any
 * failure is thrown to the caller (the webhook dispatch), which records it on
 * the ledger for the sweeper — the RPC's per-call idempotency makes the replay
 * safe. `callerE164` is the inbound caller; `calledE164` is our number that was
 * dialed; `callId` is the stable per-call key (call_session_id).
 */
export async function sendMissedCallText(
  env: Env,
  db: SupabaseClient,
  args: {
    companyId: string;
    phoneNumberId: string;
    fromNumberE164: string;
    callerE164: string;
    callId: string;
  },
): Promise<MissedCallTextOutcome> {
  /**
   * #307 — the workspace row and the LINE's row, together.
   *
   * The company read can no longer decide on its own: a tracked number on a
   * yard sign may want no text where the workspace wants one, and a sales line
   * may want one where the workspace does not. Neither is expressible while
   * the toggle is read before the number is known.
   *
   * The two reads are independent, so they issue together — one round trip,
   * where reading the number after the toggle used to cost two whenever a text
   * was actually due. A workspace with the feature off now pays one extra
   * indexed read on a path that only runs when a call was missed.
   */
  const [companyRead, numberRead] = await Promise.all([
    db
      .from("companies")
      .select(
        "name,mctb_enabled,mctb_message,subscription_status,locale,auto_reply_cooldown_minutes",
      )
      .eq("id", args.companyId)
      .limit(1),
    // Best-effort WITHOUT a try/catch, deliberately. PostgREST failures arrive
    // as `error` rather than as a throw, so ignoring it and taking no rows is
    // already the fallback — every field inherits and the caller gets the
    // workspace's text, signed with the workspace name. A try/catch here could
    // only ever catch a transport throw, and an unreachable branch reads as a
    // handled case that is not.
    db
      .from("phone_numbers")
      .select("label,mctb_enabled,mctb_message")
      .eq("id", args.phoneNumberId)
      .limit(1),
  ]);
  if (companyRead.error) {
    throw new Error(`mctb settings lookup failed: ${companyRead.error.message}`);
  }
  const settings = (companyRead.data ?? [])[0] as MctbSettings | undefined;
  if (!settings) return NO_TEXT;
  const numberRow = (numberRead.data ?? [])[0] as
    | {
        label: string | null;
        mctb_enabled: boolean | null;
        mctb_message: string | null;
      }
    | undefined;

  /**
   * #307 — the text comes from the LINE they rang, and so does the decision
   * to send one at all.
   *
   * A caller who rings the sales line and gets a text signed with the service
   * line's name has met two businesses in one interaction, which is worse than
   * meeting a generic one. Same resolver as the greeting they just heard, so
   * the two cannot disagree.
   */
  const identity = resolveNumberIdentity(
    {
      name: settings.name,
      timezone: "",
      voicemailGreeting: null,
      awayMessage: null,
      awayEnabled: false,
      businessHours: null,
      businessHoursExceptions: null,
      mctbEnabled: settings.mctb_enabled,
      mctbMessage: settings.mctb_message,
      // Not read on this path — the recording is resolved where the greeting
      // actually plays (greetingAudioUrl), and #278's routing is decided where
      // the CALL is answered. Passed because CompanyIdentity is one shape: a
      // resolver with optional halves would let a caller forget the half it
      // does need.
      voicemailGreetingId: null,
      afterHoursCalls: "ring_everyone",
      afterHoursGreetingId: null,
      ringStrategy: "all",
      ringSeconds: 45,
    },
    {
      // Mapped field by field rather than spread: the row is snake_case and
      // NumberOverrides is camelCase, so a spread would land every override as
      // an unread key and every field would silently inherit — the failure
      // would look exactly like a workspace nobody had configured.
      label: numberRow?.label ?? null,
      mctbEnabled: numberRow?.mctb_enabled ?? null,
      mctbMessage: numberRow?.mctb_message ?? null,
    },
  );

  if (!identity.mctbEnabled.value) return NO_TEXT;

  // An anonymous/CLIR caller ('anonymous'), a malformed token, or a non-US/CA
  // number can never be texted — skip SILENTLY. Throwing here would burn all
  // 5 ledger retries + an error report on a condition known final on the first
  // pass (mirrors the forward path's caller-less client_state skip).
  //
  // BEFORE the language lookup below, deliberately: a caller we can never text
  // must cost no reads at all, which is what the "no gates, no throw" test
  // pins.
  if (!isUsCaDestination(args.callerE164)) return NO_TEXT;

  // #228: the language this caller reads. Read HERE - past the enabled check
  // and past the can-we-even-text-them check - so the only workspaces paying
  // for it are the ones about to make a Telnyx API call, next to which one
  // indexed select is free.
  //
  // Most missed calls are from a number with no contact row, which is the case
  // this whole path exists for, and those resolve to the company's language:
  // the right answer for a stranger. Somebody we have met and marked as
  // French-speaking gets French, because the settings screens promise the
  // per-contact override covers the automated texts and a text-back that
  // ignored it would make that promise false for the one message a missed
  // caller is most likely to read.
  const caller = await knownCaller(db, args.companyId, args.callerE164);
  const copy = copyFor(resolveLocale(caller?.locale, settings.locale));

  // #192: the toggle alone decides WHETHER a text goes out. The owner's text
  // overrides only when non-blank; otherwise the product default ships — an
  // enabled text-back never silently sends nothing. Only the PRODUCT DEFAULT is
  // translated: an owner who wrote their own text-back gets the sentence they
  // wrote, in the language they wrote it in.
  const template = effectiveMctbMessage(identity.mctbMessage.value, copy.missedCallTextBack)
    .message;

  // §7 send gates (subscription active, US/CA destination registration-clear).
  // A gate failure (lapsed subscription, pending 10DLC registration — states
  // that last days) is first-pass-final for the retry window, so skip SILENTLY
  // like the non-textable caller above. Throwing would burn all 5 ledger
  // retries + an error report on EVERY missed call until the gate clears. A
  // non-gate error (DB/network) still propagates so the sweeper can retry it.
  let clearance: SendClearance;
  try {
    clearance = await runPreSendGates(env, args.companyId, args.callerE164);
  } catch (error) {
    if (error instanceof ApiError) return NO_TEXT;
    throw error;
  }

  const body = applySendMergeFields(template, {
    contactName: caller?.name,
    businessName: identity.label.value,
  });

  const segments = Math.max(1, estimateSegments(body).segments);

  const outcome = await guardedMissedCallText(env, db, {
    companyId: args.companyId,
    phoneNumberId: args.phoneNumberId,
    from: args.fromNumberE164,
    callerE164: args.callerE164,
    callId: args.callId,
    body,
    segmentsEstimate: segments,
    throttleSeconds: autoReplyThrottleSeconds(settings.auto_reply_cooldown_minutes),
  });

  // Opted-out / throttled / duplicate → no text. The webhook decides whether
  // an alert is still owed (#132: yes for a fresh miss, no for a redelivery —
  // its timeline-event claim tells those apart; this function cannot).
  if (!outcome.sent) return NO_TEXT;

  // Dispatch the SMS via the exact §8 Telnyx path. The row is the fresh claim's
  // 'queued' insert — or, on a sweeper REPLAY, the prior claim's still-
  // undispatched row handed back by the RPC's replay-heal (a crash or a
  // rate-limit throw landed between claim and dispatch). A rate-limiter denial
  // here THROWS after persisting the row failed+retryable: the ledger replays
  // in ~5 minutes and the replay-heal re-dispatches once the burst passes, so
  // the crew alert below fires exactly once, truthfully, when the text's fate
  // is known. A Telnyx API failure does NOT throw — it returns the failed row
  // and the crew is alerted immediately with failure-aware copy.
  const dispatched = await dispatchOutbound(env, db, outcome.message, {
    from: args.fromNumberE164,
    to: args.callerE164,
    text: body,
    mediaUrls: [],
    clearance,
  });
  const textSent =
    dispatched.telnyx_message_id !== null && dispatched.status !== "failed";

  // Crew-wide alert (§8 notification pipeline, reused): the team learns a call
  // was missed — and whether the auto-text actually went out (a failed text
  // makes the alert MORE urgent, never suppressed). Best-effort inside its own
  // try so a push/email failure never wedges the durable text (already sent).
  try {
    await notifyMissedCall(
      env,
      {
        companyId: args.companyId,
        conversationId: outcome.conversationId,
        callSessionId: args.callId,
        callerE164: args.callerE164,
        textStatus: textSent ? "sent" : "failed",
      },
      db,
    );
  } catch (error) {
    void reportHandledFailure(env, "call-missed-alert", error, {
      ids: { conversationId: outcome.conversationId },
    });
  }
  // `alerted` even when notifyMissedCall threw: the attempt was made and
  // best-effort alerts are never retried — the webhook must not double-fire.
  return { alerted: true };
}
