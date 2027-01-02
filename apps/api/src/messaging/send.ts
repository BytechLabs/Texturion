/**
 * Shared outbound-send core (SPEC §5, §7, §8, §10) used by
 * POST /v1/messages/send and POST /v1/conversations:
 *
 *   pre-gates (subscription → US/CA destination → per-destination
 *   registration, in exactly the §7 order) → gate_outbound_send RPC
 *   (atomic opt-out / rate / cap checks + the insert-before-call queued
 *   row) → Telnyx POST /v2/messages → persist telnyx_message_id, or
 *   status='failed' + surfaced error on API failure.
 */
import { recordSpendingCapRefusal } from "../billing/usage-alerts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifySendFailure, isTollFreeDestination, isUsCaDestination, lookupAreaCode } from "@loonext/shared";
import type { MessageAutomation } from "@loonext/shared";

import { capture } from "../analytics/posthog";
import { qualifyReferral } from "../referrals/referrals";
import { enqueueWebhookEvent } from "../webhooks/outbound";
import { GRACE_PERIOD_DAYS } from "../billing/grace";
import { getDb } from "../db";
import type { Env } from "../env";
import { outboundDestinationRefusal } from "../environments/policy";
import { isKilled } from "../flags/evaluate";
import { TELNYX_TIMEOUT_MS, telnyxMediaUrl, telnyxUrl } from "../telnyx/client";
import { ApiError, OUTBOUND_DESTINATION_REFUSAL } from "../http/errors";
import { fetchWithDeadline } from "../http/deadline";
import { getSendGates } from "../telnyx/registration";
import { MESSAGING_SPEND_LIMIT_CODE } from "../telnyx/spend-limits";
import { captureEvent, errorLogText, opsNotice, reportHandledFailure, workerEnv } from "../observability/capture";
import { concealOutboundLinks, recordRetriedQuoteSend, remintOutboundLinks } from "../public-links/outbound";
import { phoneCountry } from "./delivery-by-country";
import { isRecipientOptedOut, recordCarrierOptOut } from "./opt-out";
import type { GateResult, MessageRow } from "./types";

/**
 * #481: is this workspace actually entitled to the off-ramp exemption?
 *
 * Asked here rather than at the call site on purpose. The exemption is only
 * safe because it cannot be claimed — a caller passing `offRamp` is asking a
 * question, and this is the answer. Both halves have to hold:
 *
 *   * the owner opted in, explicitly, with their own message (a message we
 *     wrote would be us speaking for a company that has left), and
 *   * we still hold the number. After release nothing can answer from it, so
 *     an off-ramp send past that point is a message to a stranger's line.
 *
 * Fails CLOSED on any error: a workspace that has stopped paying does not get
 * an outbound send because a lookup failed.
 */
async function offRampAllowed(env: Env, companyId: string): Promise<boolean> {
  const { data, error } = await getDb(env)
    .from("companies")
    .select("offramp_opted_in_at,offramp_message,canceled_at")
    .eq("id", companyId)
    .limit(1);
  if (error || !data?.length) return false;
  const [row] = data;
  if (!row.offramp_opted_in_at || !row.offramp_message?.trim()) return false;
  // No cancellation means the number is not on its way out, so there is
  // nothing to point anybody at — and a workspace that is merely past due must
  // not gain a send path by having filled this in months ago.
  if (!row.canceled_at) return false;
  // Derived from `canceled_at`, the same way grace.ts derives it, rather than
  // stored: two places computing the same deadline is two places for it to
  // disagree, and the one that decides when the number actually goes is the
  // release job.
  const releaseAt =
    Date.parse(row.canceled_at) + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;
  return releaseAt > Date.now();
}

/**
 * #331 — proof that {@link runPreSendGates} ran, and for WHICH number.
 *
 * The gate was already structural in the sense that every send path calls it.
 * What it was not is ENFORCED: a new outbound path — send later (#233),
 * reminders (#237), ratings (#313), the public API (#243) — is written later,
 * by someone who has not read the comment below, and nothing would have
 * stopped it reaching Telnyx ungated. A comment is not a guarantee.
 *
 * So the clearance is a value only this module can mint, and
 * {@link dispatchOutbound} demands one. A path that skips the gate has nothing
 * to pass and does not compile. That converts "every current path remembers"
 * into "no future path can forget", which is the property the issue asks for
 * and the only version of it that survives people.
 *
 * It carries the destination as well, which closes a subtler hole the earlier
 * shape allowed: gating number A and then sending to number B — a mis-threaded
 * retry, a conversation whose contact changed underneath — passed every check
 * and texted somebody who had opted out. Now the numbers have to match.
 */
declare const clearanceBrand: unique symbol;

export interface SendClearance {
  /** The E.164 destination the gates were actually run for. */
  readonly destinationE164: string;
  readonly [clearanceBrand]: true;
}

/**
 * SPEC §7 gate order, steps 2–4 (membership is the /v1 middleware):
 * subscription `active` (402) → destination is a US/CA NANP area code (422;
 * §10 layer 2 — `+1` alone is never enough) → per-destination registration
 * gate (403 `registration_pending`). Throws the matching ApiError.
 *
 * Returns the {@link SendClearance} `dispatchOutbound` requires. Discarding it
 * is allowed — several callers gate a send they then hand to a queue — but
 * nothing can dispatch without one.
 */
export async function runPreSendGates(
  env: Env,
  companyId: string,
  destinationE164: string,
  /**
   * #481: the ONE send this product makes on behalf of a workspace whose
   * subscription has ended.
   *
   * A departing business's customers keep texting the old number for years —
   * it is in phones, on invoices, in old search results — and after release
   * they reach a stranger. The off-ramp tells them where the business went,
   * in the owner's own words, while we still hold the number.
   *
   * It is an EXEMPTION, not a loosening, and it is deliberately expressed as
   * an argument to this function rather than a relaxation inside it: every
   * other gate below still runs, including the opt-out check, which is the one
   * that must never have an exception. All this changes is the subscription
   * gate — the gate that exists to stop a cancelled workspace continuing to
   * operate, which is not what this is.
   *
   * The caller cannot grant itself the exemption by asking. `offRamp` only has
   * an effect when the workspace has an opt-in recorded AND is still inside the
   * grace window, both re-checked HERE rather than trusted from the call site,
   * so a future path that passes the flag hopefully gets nothing.
   */
  offRamp = false,
  /** A direct send from the app can use toll-free destinations. */
  mode?: "manual",
): Promise<SendClearance> {
  await checkSendAvailability(env, companyId, destinationE164, offRamp, mode);

  if (await isRecipientOptedOut(getDb(env), companyId, destinationE164)) {
    throw new ApiError(
      "recipient_opted_out",
      "This recipient has opted out of receiving texts.",
    );
  }

  return { destinationE164 } as SendClearance;
}

async function checkSendAvailability(
  env: Env,
  companyId: string,
  destinationE164: string,
  offRamp = false,
  mode?: "manual",
): Promise<void> {
  // #283: the outbound kill switch, checked FIRST and at the single dispatch
  // choke point every send passes through. The most serious switch we have —
  // it silences the product's core promise — and it exists for a carrier
  // incident or a runaway loop billing us per message, where the alternative
  // is watching the bill climb until a deploy lands.
  if (await isKilled(env, "kill:outbound-send", companyId)) {
    throw new ApiError(
      "service_unavailable",
      "Texting is paused while we fix a problem. Nothing you sent was lost.",
      { key: "apiRefusals.outboundSendPaused" },
    );
  }

  const gates = await getSendGates(env, companyId);

  /**
   * #303 — the enforcement ladder, checked before anything about the
   * destination.
   *
   * ORDER MATTERS. This sits above the subscription gate because it is a
   * statement about the WORKSPACE's conduct, not about this recipient or this
   * plan: a suspended workspace should hear the same thing whether or not
   * their card also happens to have expired, and the off-ramp exemption below
   * must not become a way to keep sending under suspension.
   *
   * The message says what it is without saying what was seen. §8 promises the
   * owner is told what happened and why, in an email a person writes after
   * looking — not in an API error that would either be uselessly vague or
   * would hand a real abuser a description of the detector.
   */
  // D337: whoever got in may have written the automatic replies.
  if (gates.isLocked) {
    throw new ApiError(
      "sending_suspended",
      "This workspace is locked while our support finds out whose it is. Nothing is sent from it.",
      { key: "apiRefusals.workspaceLocked" },
    );
  }
  if (gates.aupEnforcement === "suspended") {
    throw new ApiError(
      "sending_suspended",
      "Sending from this workspace is paused while we review it. Your inbox, " +
        "history and number are unaffected, and messages sent to you still " +
        "arrive. Check your email. We have written to the owner.",
    );
  }
  if (gates.aupEnforcement === "rate_limited") {
    const sent = await sendsInLastHour(env, companyId);
    if (sent >= RATE_LIMITED_SENDS_PER_HOUR) {
      throw new ApiError(
        "rate_limited",
        "Sending from this workspace is temporarily limited while we review " +
          "it. You can keep replying to conversations; this resets each hour.",
      );
    }
  }

  // #481: resolved ONCE, because the pause gate below has to know whether the
  // off-ramp exemption was granted. Asking twice would run offRampAllowed's
  // query twice on the departure path and, worse, let the two answers differ.
  const offRampGranted =
    !gates.subscriptionActive && offRamp && (await offRampAllowed(env, companyId));

  if (!gates.subscriptionActive && !offRampGranted) {
    throw new ApiError(
      "subscription_inactive",
      "Outbound texting requires an active subscription.",
    );
  }

  /**
   * #277 — the seasonal pause.
   *
   * AFTER the subscription gate, not before, and both halves of that matter.
   *
   * A workspace that paused and then CANCELLED hears about the cancellation,
   * because that is the fact with a 30-day clock attached to their phone
   * number. And the off-ramp — the one message a departing workspace may send,
   * telling their old customers where they went — survives, because it is
   * expressed as an exemption from the subscription gate and a pause fact
   * checked first would have silenced it.
   *
   * The copy is its own code and its own sentence for a reason. This is NOT
   * `sending_suspended`: that message says a workspace is under review, and
   * saying it to somebody who chose a cheaper winter accuses them of something
   * they did not do. It is not `subscription_inactive` either, which reads as
   * "something lapsed" when nothing has — the number, the history and the
   * carrier registration are all exactly where they were left.
   */
  if (gates.paused && !offRampGranted) {
    throw new ApiError(
      "workspace_paused",
      "Your plan is paused, so texts are not going out. Your number, your " +
        "history and your carrier registration are all being held. Resume " +
        "your plan in billing and sending starts again straight away.",
    );
  }

  const manualTollFree = mode === "manual" && isTollFreeDestination(destinationE164);
  if (!manualTollFree && !isUsCaDestination(destinationE164)) {
    const refusal = mode === "manual" ? OUTBOUND_DESTINATION_REFUSAL : {
      message: "This text can only go to an eligible US or Canadian number.",
      key: "apiRefusals.outboundLocalTextDestination",
    };
    throw new ApiError("validation_failed", refusal.message, refusal);
  }

  const country = manualTollFree ? "US" : lookupAreaCode(destinationE164)?.country;
  if (country === "US" && !gates.usApproved) {
    throw new ApiError(
      "registration_pending",
      "US texting activates after carrier approval (typically 3–7 business days).",
    );
  }
  if (country === "CA" && !gates.caAllowed) {
    throw new ApiError(
      "registration_pending",
      "Texting Canadian numbers is not enabled for this company yet.",
    );
  }
}

/**
 * #303 — how many outbound messages an hour a rate-limited workspace may send.
 *
 * Chosen to be obviously survivable for a real crew and obviously useless for
 * mass marketing. `MIN_SENDS_TO_JUDGE` in the watch job is 100 a day before
 * anything is even looked at, so 20 an hour leaves an ordinary workspace's
 * whole day intact while making a fan-out of thousands take weeks.
 *
 * It is a step on a ladder, not a punishment: §8's rate-limit exists so the
 * proportionate response to an unexplained pattern is not "stop everything".
 */
export const RATE_LIMITED_SENDS_PER_HOUR = 20;

/**
 * Outbound messages this workspace has sent in the last hour.
 *
 * A HEAD count rather than a read: the number is all that matters and the rows
 * are somebody's correspondence. Counting notes out is deliberate — a note is
 * written to the thread and never leaves the building, so limiting it would
 * punish the crew's own record-keeping for a sending pattern.
 */
async function sendsInLastHour(env: Env, companyId: string): Promise<number> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await getDb(env)
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("direction", "outbound")
    .gte("created_at", since);
  if (error) throw new Error(`rate-limit count failed: ${error.message}`);
  return count ?? 0;
}

/**
 * #20: how long an outbound row may sit `queued` without a telnyx_message_id
 * before it counts as stuck. An interrupted send can leave Telnyx's ID
 * unrecorded after acceptance. Telnyx replays successful responses for
 * up to 24 hours when the same key is used with the same request body (#797).
 * https://developers.telnyx.com/api-reference/messages/send-a-message
 */
export const STUCK_SEND_SECONDS = 15 * 60;

/**
 * #20: the messages.error_code a crashed-before-Telnyx send is failed out
 * with (by the route's interruption handler or the sweeper cron). Not a
 * carrier code — it marks the row retryable (failed + no telnyx_message_id,
 * §7 retry rules) with a stable machine-readable reason.
 */
export const SEND_INTERRUPTED_ERROR_CODE = "send_interrupted";

/** Error codes gate_outbound_send returns that map 1:1 onto SPEC §7 codes. */
const GATE_ERROR_CODES = new Set([
  "subscription_inactive",
  // #277: the SQL gate's own pause answer. Listed here so a send that somehow
  // reached the RPC without passing runPreSendGates still returns the pause
  // sentence rather than falling through to a bare 500 — which is exactly the
  // shape the belt-and-braces gate exists to cover.
  "workspace_paused",
  "recipient_opted_out",
  "rate_limited",
  "usage_cap_reached",
  "not_found",
  "validation_failed",
] as const);

type GateErrorCode =
  typeof GATE_ERROR_CODES extends Set<infer T> ? T : never;

const GATE_ERROR_MESSAGES: Record<GateErrorCode, string> = {
  subscription_inactive: "Outbound texting requires an active subscription.",
  workspace_paused:
    "Your plan is paused, so texts are not going out. Your number, your " +
    "history and your carrier registration are all being held. Resume your " +
    "plan in billing and sending starts again straight away.",
  recipient_opted_out: "This recipient has opted out of receiving texts.",
  rate_limited: "Sending limit reached (250 segments per hour). Try again soon.",
  usage_cap_reached:
    "Monthly usage cap reached. The owner can raise it in the usage screen.",
  not_found: "No such conversation.",
  validation_failed: "Invalid send request.",
};

/**
 * Invoke the gate_outbound_send RPC (SPEC §7/§10 atomic DB-side gates + the
 * queued insert). Gate rejections become their typed ApiError; success
 * returns the message row and whether it pre-existed (idempotent replay).
 */
export async function gateOutboundSend(
  db: SupabaseClient,
  args: {
    companyId: string;
    env: Env;
    conversationId: string;
    senderUserId: string;
    body: string;
    idempotencyKey: string;
    segmentsEstimate: number;
    /** Which automation sends it, when no person does. */
    automation?: MessageAutomation;
  },
): Promise<{ message: MessageRow; existing: boolean }> {
  const { body, links } = await concealOutboundLinks(args.env.APP_ORIGIN, args.body);
  const params = {
    p_company_id: args.companyId,
    p_conversation_id: args.conversationId,
    p_sender_user_id: args.senderUserId,
    p_body: body,
    p_idempotency_key: args.idempotencyKey,
    p_segments_estimate: args.segmentsEstimate,
    ...(args.automation ? { p_automation: args.automation } : {}),
  };
  const { data, error } = links.length > 0
    ? await db.rpc("api_gate_public_link_send", { ...params, p_links: links })
    : await db.rpc("gate_outbound_send", params);
  if (error) throw new Error(`gate_outbound_send failed: ${error.message}`);

  const result = data as GateResult | null;
  if (result && "error" in result && typeof result.error === "string") {
    const code = result.error as GateErrorCode;
    if (code === "usage_cap_reached") {
      await recordSpendingCapRefusal(args.env, args.companyId, "segments_cap");
    }
    if (GATE_ERROR_CODES.has(code)) {
      throw new ApiError(code, GATE_ERROR_MESSAGES[code]);
    }
    throw new Error(`gate_outbound_send returned unknown error: ${result.error}`);
  }
  if (!result || !("message" in result) || !result.message?.id) {
    throw new Error("gate_outbound_send returned no message row");
  }
  return { message: result.message, existing:  result.existing };
}

/**
 * Invoke the claim_message_retry RPC — the atomic arbiter for
 * POST /v1/messages/:id/retry (#19/#20/#47): eligibility re-check (failed, or
 * queued-and-stuck beyond {@link STUCK_SEND_SECONDS}), the same SQL rate/cap
 * gates a fresh send gets, and the failed→queued flip, all under the company
 * + message row locks. Exactly ONE of two concurrent retries gets the row
 * back; every other caller gets a typed ApiError (`conflict` for the loser —
 * the §7 "not retryable" code).
 */
export async function claimMessageRetry(
  db: SupabaseClient,
  args: {
    companyId: string;
    messageId: string;
    stuckAfterSeconds: number;
  },
): Promise<MessageRow> {
  const { data, error } = await db.rpc("claim_message_retry", {
    p_company_id: args.companyId,
    p_message_id: args.messageId,
    p_stuck_after_seconds: args.stuckAfterSeconds,
  });
  if (error) throw new Error(`claim_message_retry failed: ${error.message}`);

  const result = data as
    | { error?: string; message?: MessageRow }
    | null;
  if (result && typeof result.error === "string") {
    if (result.error === "conflict") {
      throw new ApiError(
        "conflict",
        "Only failed sends without a carrier message id can be retried.",
      );
    }
    if (result.error === "times_offered") {
      throw new ApiError("conflict", "These times may be gone. Offer times again from the task.", {
        key: "apiRefusals.offerOld",
      });
    }
    if (result.error === "front_desk") {
      throw new ApiError("conflict", "This question isn't sent again. Write to them yourself.", {
        key: "apiRefusals.frontDeskOld",
      });
    }
    if (result.error === "opt_out_unresolved") {
      throw new ApiError(
        "conflict",
        "Review the customer's opt-out request before retrying this text.",
        { key: "apiRefusals.reviewOptOutFirst" },
      );
    }
    const code = result.error as GateErrorCode;
    if (GATE_ERROR_CODES.has(code)) {
      throw new ApiError(code, GATE_ERROR_MESSAGES[code]);
    }
    throw new Error(
      `claim_message_retry returned unknown error: ${result.error}`,
    );
  }
  if (!result?.message?.id) {
    throw new Error("claim_message_retry returned no message row");
  }
  return result.message;
}

/** A Telnyx /v2/messages API failure — surfaced, never silent (SPEC §5, §8). */
export interface TelnyxSendFailure {
  errorCode: string | null;
  errorDetail: string;
}

type TelnyxSendResult =
  | { ok: true; telnyxMessageId: string }
  | ({ ok: false } & TelnyxSendFailure);

/**
 * The Idempotency-Key for one outbound text: the message ROW's id.
 *
 * One row is one text, forever, so this is stable across every attempt at it —
 * including the §7 retry, which re-dispatches the SAME row. That is exactly
 * what makes it safe: without a key, a POST that Telnyx ACCEPTED but whose
 * response we never finished reading (the 20s timeout firing, a dropped
 * connection) comes back as a network error, the row is marked failed with no
 * telnyx_message_id, the thread offers Retry, and pressing it sends the
 * customer the same text a second time and bills for both.
 *
 * Matches the rule the billing paths already encode: a vendor-charged intent
 * gets a stable DERIVED key, never a random per-request one.
 */
function sendIdempotencyKey(messageId: string): string {
  return `message-${messageId}`;
}

/**
 * #232 — a text that is NOT a conversation message.
 *
 * The website widget has to send a verification code to a stranger before any
 * conversation exists, so `dispatchOutbound` is the wrong shape twice over: it
 * needs a persisted `messages` row, and writing one would put a six-digit code
 * in the customer's thread as though the crew had sent it.
 *
 * WHAT THIS DOES NOT SKIP is the point. It takes a {@link SendClearance},
 * which only {@link runPreSendGates} can produce — so the kill switch, the AUP
 * ladder, the subscription gate, the NANP check and, above all, the OPT-OUT
 * check all still ran. A stranger who once texted STOP to this workspace's
 * number does not receive a code because they typed their number into a
 * website form; that gate is carrier truth and has no exceptions.
 *
 * The clearance is re-checked against the destination here for the same reason
 * `dispatchOutbound` does it: the compiler proves a clearance exists, only this
 * proves it is the right one.
 *
 * Returns the Telnyx result rather than throwing, because the caller decides
 * what a failed code send means to a visitor standing on somebody's website.
 */
export async function sendSystemText(
  env: Env,
  args: {
    from: string;
    to: string;
    text: string;
    clearance: SendClearance;
    /** Stable per attempt, so a retry cannot double-send (and double-bill). */
    idempotencyKey: string;
  },
): Promise<TelnyxSendResult> {
  if (args.clearance.destinationE164 !== args.to) {
    throw new Error(
      `send clearance is for a different destination than ${args.to}`,
    );
  }
  return telnyxCreateMessage(env, {
    from: args.from,
    to: args.to,
    text: args.text,
    mediaUrls: [],
    idempotencyKey: args.idempotencyKey,
  });
}

/** The inbound handler records the opt-out before sending this fixed confirmation. */
export async function sendFrenchOptOutConfirmation(
  env: Env,
  args: { companyId: string; from: string; to: string; inboundMessageId: string },
): Promise<TelnyxSendResult> {
  await checkSendAvailability(env, args.companyId, args.to);
  return telnyxCreateMessage(env, {
    from: args.from,
    to: args.to,
    text: "Vous ne recevrez plus de textos de ce numéro.",
    mediaUrls: [],
    idempotencyKey: `french-opt-out:${args.inboundMessageId}`,
  });
}

/** Telnyx POST /v2/messages (SPEC §8): from, to, text, media_urls. */
async function telnyxCreateMessage(
  env: Env,
  args: {
    from: string;
    to: string;
    text: string;
    mediaUrls: string[];
    idempotencyKey: string;
  },
): Promise<TelnyxSendResult> {
  // D142: this send bypasses telnyxRequest, so it asks the destination gate
  // and applies the media seam itself. A refusal is a failed send with a code,
  // never a request.
  const refusal = outboundDestinationRefusal(env, args.to);
  if (refusal) {
    return { ok: false, errorCode: refusal.code, errorDetail: refusal.detail };
  }
  const mediaUrls = args.mediaUrls.map((url) => telnyxMediaUrl(env, url));
  let response: Response;
  try {
    // Bound the call like the shared Telnyx client — a stalled endpoint would
    // otherwise hang the send (a webhook waitUntil isolate, or a user route);
    // an abort folds into the network-error result the catch already returns.
    response = await fetchWithDeadline(
      telnyxUrl(env, "/v2/messages").toString(),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.TELNYX_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": args.idempotencyKey,
        },
        body: JSON.stringify({
          from: args.from,
          to: args.to,
          text: args.text,
          ...(mediaUrls.length > 0 ? { media_urls: mediaUrls } : {}),
        }),
      },
      TELNYX_TIMEOUT_MS,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, errorCode: null, errorDetail: `network error: ${detail}` };
  }

  if (!response.ok) {
    let errorCode: string | null = null;
    let errorDetail = `Telnyx API error (HTTP ${response.status})`;
    try {
      const body = await response.json<{
        errors?: { code?: string; title?: string; detail?: string }[];
      }>();
      const first = body.errors?.[0];
      if (first) {
        errorCode = typeof first.code === "string" ? first.code : null;
        errorDetail = first.detail || first.title || errorDetail;
      }
    } catch {
      // Non-JSON error body: keep the HTTP-status detail.
    }
    return { ok: false, errorCode, errorDetail };
  }

  const body = await response.json<{ data?: { id?: string } }>();
  const telnyxMessageId = body.data?.id;
  if (typeof telnyxMessageId !== "string" || telnyxMessageId.length === 0) {
    return {
      ok: false,
      errorCode: null,
      errorDetail: "Telnyx response carried no message id",
    };
  }
  return { ok: true, telnyxMessageId };
}

/** Persist a patch onto the message row and return the updated row. */
async function persistMessagePatch(
  db: SupabaseClient,
  message: MessageRow,
  patch: Record<string, unknown>,
): Promise<MessageRow> {
  const { data, error } = await db
    .from("messages")
    .update(patch)
    .eq("id", message.id)
    .eq("company_id", message.company_id)
    .select("*")
    .limit(1);
  if (error) throw new Error(`message persist failed: ${error.message}`);
  const row = (data ?? [])[0] as MessageRow | undefined;
  if (!row) throw new Error(`message ${message.id} vanished during send`);
  return row;
}

/**
 * #20: fail out a gate-inserted `queued` row whose send was interrupted
 * BEFORE the Telnyx call (media upload / signing / event-insert failure
 * between the insert and dispatchOutbound). Without this the row sits queued
 * forever — undeliverable, unretryable, and still counting against the
 * period cap. Persisting `failed` + {@link SEND_INTERRUPTED_ERROR_CODE}
 * makes it immediately retryable (§7 rules). Best-effort by design: if the
 * persist itself fails (DB down — likely the same outage that interrupted
 * the send), the error is logged and swallowed so the ORIGINAL failure
 * propagates; the fail-stuck sweeper cron is the durable backstop.
 */
export async function persistSendInterruption(
  db: SupabaseClient,
  message: MessageRow,
  detail: string,
): Promise<void> {
  try {
    await persistMessagePatch(db, message, {
      status: "failed",
      error_code: SEND_INTERRUPTED_ERROR_CODE,
      error_detail: detail.slice(0, 2000),
    });
  } catch (error) {
    void reportHandledFailure(workerEnv(), "message-send-interruption", error, {
      ids: { messageId: message.id },
    });
  }
}

/**
 * SPEC §12 step 18 north-star: `first_outbound_sent` — fired when the row
 * that just got its telnyx_message_id is the company's first Telnyx-accepted
 * outbound ever. The existence check (one indexed limit-1 lookup for any
 * OTHER dispatched outbound) runs ONLY when POSTHOG_API_KEY is set, so the
 * hot path pays nothing with analytics off. Best-effort: a lookup or capture
 * failure never breaks the send, and the rare concurrent-first-sends
 * duplicate is harmless (funnels count first occurrence per distinct_id).
 */
/**
 * #281 item 2 — the first send by a SECOND member.
 *
 * A one-person workspace is a trial; a crew is a customer. The issue's claim is
 * that this is the real retention predictor, and it deserves measuring before it
 * is relied on: an owner texting alone has not changed how the business runs, a
 * second person answering customers from the shared number has.
 *
 * `companies.second_member_sent_at` is what keeps this off the hot path. The
 * distinct-sender count is the one funnel question that cannot be answered
 * cheaply per send, so the stamp means it runs until the second member sends and
 * never again. Best-effort throughout — the message is already away.
 */
async function captureSecondMemberSent(
  env: Env,
  db: SupabaseClient,
  message: MessageRow,
): Promise<void> {
  if (!env.POSTHOG_API_KEY) return;
  const senderId = message.sent_by_user_id;
  if (!senderId) return; // an automated send has no member behind it
  try {
    const { data: companyRows, error: companyError } = await db
      .from("companies")
      .select("second_member_sent_at,country,us_texting_enabled")
      .eq("id", message.company_id)
      .limit(1);
    if (companyError) {
      throw new Error(`second-member company lookup failed: ${companyError.message}`);
    }
    const company = (companyRows ?? [])[0] as
      | {
          second_member_sent_at?: string | null;
          country?: string | null;
          us_texting_enabled?: boolean | null;
        }
      | undefined;
    if (!company || company.second_member_sent_at) return; // already a crew

    // Has anybody ELSE ever sent? One indexed limit-1 probe, not a count:
    // "a different sender exists" is the whole question.
    const { data, error } = await db
      .from("messages")
      .select("id")
      .eq("company_id", message.company_id)
      .eq("direction", "outbound")
      .not("telnyx_message_id", "is", null)
      // `neq` already excludes NULLs in PostgREST, so an automated send cannot
      // masquerade as a second member here.
      .neq("sent_by_user_id", senderId)
      .limit(1);
    if (error) {
      throw new Error(`second-member probe failed: ${error.message}`);
    }
    if ((data ?? []).length === 0) return; // still one person doing everything

    const stamped = await db
      .from("companies")
      .update({ second_member_sent_at: new Date().toISOString() })
      .eq("id", message.company_id)
      .is("second_member_sent_at", null)
      .select("id");
    if (stamped.error) {
      throw new Error(`second-member stamp failed: ${stamped.error.message}`);
    }
    if ((stamped.data ?? []).length === 0) return; // a concurrent send won

    await capture(env, "second_member_sent", message.company_id, {
      country: company.country ?? "unknown",
      us_texting_enabled: company.us_texting_enabled === true,
    });
  } catch (error) {
    void reportHandledFailure(env, "second-member-sent-record", error, {
      ids: { companyId: message.company_id },
    });
  }
}

async function captureFirstOutboundSent(
  env: Env,
  db: SupabaseClient,
  message: MessageRow,
): Promise<void> {
  if (!env.POSTHOG_API_KEY) return; // analytics off — keep the hot path clean
  try {
    const { data, error } = await db
      .from("messages")
      .select("id")
      .eq("company_id", message.company_id)
      .eq("direction", "outbound")
      .not("telnyx_message_id", "is", null)
      .neq("id", message.id)
      .limit(1);
    if (error) {
      throw new Error(`first-outbound lookup failed: ${error.message}`);
    }
    if ((data ?? []).length > 0) return; // not the first — nothing to record

    // #369/#281: segment the funnel at BOTH ends. A Canada-only workspace has
    // no registration wait at all, so its payment-to-send time is structurally
    // different from a US-enabled one; averaging them hides both numbers.
    // Read here rather than threaded through, because this runs once per
    // workspace ever and only when analytics is on.
    const { data: companyRow } = await db
      .from("companies")
      .select("country,us_texting_enabled,crew_size")
      .eq("id", message.company_id)
      .limit(1);
    const company = (companyRow ?? [])[0] as
      | {
          country?: string | null;
          us_texting_enabled?: boolean | null;
          crew_size?: string | null;
        }
      | undefined;
    await capture(env, "first_outbound_sent", message.company_id, {
      country: company?.country ?? "unknown",
      us_texting_enabled: company?.us_texting_enabled === true,
      // #370: the segment our price story is strongest in. Every competitor
      // bills per seat and we do not, so the advantage widens with crew size —
      // and activation split by crew size is the first evidence of whether the
      // segment we win hardest on actually converts. "not_asked" rather than a
      // guess: every workspace from before the question exists has no answer,
      // and inventing one would poison the first cohort comparison.
      crew_size: company?.crew_size ?? "not_asked",
    });
  } catch (error) {
    // Analytics never breaks a send that already succeeded.
    void reportHandledFailure(env, "first-outbound-send-record", error, {
      ids: { companyId: message.company_id },
    });
  }
}

/**
 * D146: one `message_sent` per submit, accepted or refused, beside the
 * `message_outcome` the status webhook sends once the text is final. A
 * refusal with no code is a network failure.
 */
function reportSubmit(
  env: Env,
  message: MessageRow,
  args: { to: string; mediaUrls: string[] },
  refusal: { code: string | null; reason: string } | null,
): void {
  void captureEvent(env, "message_sent", message.company_id, {
    direction: "outbound",
    status: refusal ? "refused" : "accepted",
    ...(refusal ? { error_code: refusal.code, reason: refusal.reason } : {}),
    country: phoneCountry(args.to),
    segments: message.segments,
    media_count: args.mediaUrls.length,
  });
}

/**
 * The send-lifecycle tail (SPEC §8): Telnyx call → persist telnyx_message_id
 * on success, or status='failed' + error columns on API failure (retryable
 * via POST /v1/messages/:id/retry while telnyx_message_id IS NULL, §7).
 * Returns the updated message row either way — failures are surfaced on the
 * row, never thrown away.
 *
 * This is also the ONE outbound choke point (routes, composes, and every
 * auto-send funnel through it), so the SPEC §10 layer-3 per-company rate
 * limiter lives here: when the SEND_RATE_LIMITER binding exists (production),
 * a denial persists a retryable failure on the row (failed + no Telnyx id,
 * §7 retry rules) and throws the stable §7 `rate_limited` code. Local
 * dev/tests have no binding → the gate is skipped.
 */
export async function dispatchOutbound(
  env: Env,
  db: SupabaseClient,
  message: MessageRow,
  args: {
    from: string;
    to: string;
    text: string;
    mediaUrls: string[];
    refreshPublicLinks?: boolean;
    /**
     * #331: proof the shared gate ran for THIS destination. Only
     * {@link runPreSendGates} can produce one, so an outbound path that skips
     * the gate does not compile.
     */
    clearance: SendClearance;
  },
): Promise<MessageRow> {
  if (args.clearance.destinationE164 !== args.to) {
    // Cleared one number, sending to another. Not reachable through any
    // current path — which is the point of checking: the compiler proves a
    // clearance exists, only this can prove it is the right one.
    throw new Error(
      `send clearance is for a different destination than ${args.to}`,
    );
  }

  if (env.SEND_RATE_LIMITER) {
    const { success } = await env.SEND_RATE_LIMITER.limit({
      key: message.company_id,
    });
    if (!success) {
      await persistMessagePatch(db, message, {
        status: "failed",
        error_code: "rate_limited",
        error_reason: "rate_limited",
        error_detail:
          "Outbound rate limit reached (about 1 message per second per company).",
      });
      reportSubmit(env, message, args, { code: "rate_limited", reason: "rate_limited" });
      throw new ApiError(
        "rate_limited",
        "Sending too quickly. Try again in a moment.",
        { key: "apiRefusals.sendingTooQuickly" },
      );
    }
  }

  let { text } = args;
  if (args.refreshPublicLinks) {
    try {
      text = await remintOutboundLinks(db, env.APP_ORIGIN, message);
    } catch (error) {
      await persistSendInterruption(db, message, "A new private link is needed to resend this text.");
      throw error;
    }
  }
  const result = await telnyxCreateMessage(env, {
    ...args,
    text,
    idempotencyKey: sendIdempotencyKey(message.id),
  });

  const failureDetail = result.ok ? "" : (await concealOutboundLinks(env.APP_ORIGIN, result.errorDetail)).body;
  const patch = result.ok
    ? { telnyx_message_id: result.telnyxMessageId }
    : {
        status: "failed" as const,
        error_code: result.errorCode,
        // #241: classified ONCE, here at the edge. Everything downstream —
        // this file, three client apps, the reputation work — branches on the
        // reason instead of the vendor's code.
        error_reason: classifySendFailure(result.errorCode),
        error_detail: failureDetail.slice(0, 2000),
      };
  let row: MessageRow;
  try {
    row = await persistMessagePatch(db, message, patch);
  } catch (error) {
    if (!result.ok) throw error;
    try {
      row = await persistMessagePatch(db, message, patch);
    } catch {
      row = await persistMessagePatch(db, message, patch);
    }
  }
  reportSubmit(
    env,
    row,
    args,
    result.ok
      ? null
      : { code: result.errorCode, reason: classifySendFailure(result.errorCode) },
  );

  if (!result.ok && result.errorCode === MESSAGING_SPEND_LIMIT_CODE) {
    // Every customer's texts fail until 00:00 UTC; PostHog groups the repeats
    // into one issue, whose first event the error alert reports.
    void opsNotice(env, {
      key: "telnyx-messaging-spend-limit",
      summary: "Telnyx refused a text: the messaging profile reached its daily spend limit",
      action: "Check the Telnyx messaging profile's daily spend limit and the day's spend.",
    });
  }

  // #331: a carrier opt-out is not just a failed message, it is the carrier
  // telling us this person opted out and we did not know. Treating it only as
  // a failure meant the composer stayed open, the crew retried, and every
  // attempt was refused the same way — with nothing anywhere saying why.
  // Recording it closes the gate for the next send.
  //
  // #241: branches on OUR reason, not the vendor's code. A second carrier
  // spells this differently and must reach the same gate.
  if (!result.ok && classifySendFailure(result.errorCode) === "opt_out") {
    await recordCarrierOptOut(db, {
      companyId: message.company_id,
      phoneE164: args.to,
      signal: "send_rejected",
      conversationId: message.conversation_id,
      detail: failureDetail,
    });
  }

  if (result.ok) {
    if (args.refreshPublicLinks && text !== message.body) {
      await recordRetriedQuoteSend(db, row).catch((error: unknown) => {
        console.error(`could not update quote for retried message ${row.id}:`, errorLogText(error));
      });
    }
    // §12 step 18: after the accepted send is durably recorded (instant
    // no-op when analytics is off).
    await captureFirstOutboundSent(env, db, row);
    // #281 item 2: the crew signal. Separate from the one above because they
    // answer different questions and stop running at different times — the
    // first-outbound probe stops after send one, this one after the second
    // member's first send.
    await captureSecondMemberSent(env, db, row);
    // #399: a referral qualifies when the referee actually uses the product,
    // which is this moment. Deliberately NOT folded into
    // captureFirstOutboundSent, which returns immediately when analytics is
    // off — a customer's earned month must not depend on POSTHOG_API_KEY being
    // set. The RPC is a single stamped update and every send after the first is
    // a no-op, and it swallows its own failures because referral bookkeeping
    // must never be able to fail a text that already went out.
    await qualifyReferral(env, db, row.company_id);
    // #243: the carrier accepted it, so the workspace's own systems can be
    // told. Here rather than at the status webhook because `message.sent` is
    // about the handoff — whether it was DELIVERED is a later fact, and one
    // this product deliberately does not promise (§4 honest status).
    //
    // Last in the block, after everything a customer's money or history
    // depends on. An integration ledger must never be what stands between a
    // sent text and its referral credit.
    await enqueueWebhookEvent(db, {
      companyId: row.company_id,
      type: "message.sent",
      data: {
        message_id: row.id,
        conversation_id: row.conversation_id,
        from: args.from,
        to: args.to,
        body: row.body,
      },
    });
  }
  return row;
}

/** A failed usage count must not make a delivered text appear to have failed. */
export async function recordOutboundTemplateUse(
  env: Env,
  db: SupabaseClient,
  companyId: string,
  templateId: string,
  edited: boolean,
): Promise<void> {
  try {
    const { error } = await db.rpc("api_record_template_use", {
      p_company_id: companyId,
      p_template_id: templateId,
      p_edited: edited,
    });
    if (error) throw error;
  } catch (error) {
    void reportHandledFailure(env, "outbound-template-use-record", error, {
      ids: { companyId, templateId },
    });
  }
}
