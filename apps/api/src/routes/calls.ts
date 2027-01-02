/**
 * GET /v1/calls (#129 Calls feature, docs/CALLS-FEATURE.md P3) — the
 * company's call log from the session-grain `calls` read model, newest
 * first, keyset-paginated on (started_at, id).
 *
 * Every row is #106 number-access filtered INSIDE the SQL (the deny list
 * runs before the keyset window, so cursors never strand restricted
 * members): a member whose access excludes number N sees no calls to N —
 * anywhere. Owners/admins short-circuit with hiddenNumberIds = null. Rows
 * whose number was released (NULL phone_number_id) stay visible, matching
 * the conversations semantics.
 *
 * `?outcome=missed|answered|voicemail` narrows the list (the surface's one
 * filter — "who called and do I need to act?").
 *
 * `?contact_id=<uuid>` (#205) narrows to one contact's calls (the per-contact
 * history surface). It composes with `outcome`, keeps the same keyset cursor,
 * and the #106 deny list still applies inside the SQL: a restricted member
 * cannot see a hidden number's calls by asking for the contact directly.
 */
import { CALL_END_REASONS, CALL_ROUTINGS, emergencyOrServiceCode, roleHasCapability, stateMachines, voicemailTaskDraft } from '@loonext/shared';
import type { CallEndReason, CallRouting, MemberRole } from '@loonext/shared';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { assertEgressWithinAllowance } from "../attachments/egress";
import type { Env } from "../env";
import {
  shouldTranscribe,
  VOICEMAIL_TRANSCRIPT_FEATURE_SPEC,
} from "../calls/voicemail-transcript";
import { loadAiSettings } from '../ai/settings';
import type { CompanyAiSettings } from '../ai/settings';
import { VOICEMAIL_INTAKE_FEATURE_SPEC } from '../calls/voicemail-intake';
import type { VoicemailIntake } from '../calls/voicemail-intake';
import {
  extractVoicemailIntake,
  LOONEXT_SESSION_HEADER,
  RING_TIMEOUT_SECS,
  runTranscription,
  VOICEMAIL_CONTENT_TYPE,
  VOICEMAILS_BUCKET
} from "../messaging/inbound-ring";
import { isRecipientOptedOut } from "../messaging/opt-out";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import { assertNumberLevel, resolveNumberAccess } from "../auth/number-access";
import { companyOverDailyCallBudget, hoursUntilBudgetResets } from "../calls/daily-budget";
import { recordSpendingCapRefusal } from "../billing/usage-alerts";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { isKilled } from "../flags/evaluate";
import { errorResponse, OUTBOUND_DESTINATION_REFUSAL } from "../http/errors";
import { dispositionOptions } from "../storage/disposition";
import { buildPage } from "../http/pagination";
import { resolveActorNames } from "./core/attribution";
import { buildOutboundState, companyOverDialCap, companyOverVoiceCap, OUTBOUND_CUSTOMER_STATE } from '../messaging/voice-webhook';
import type { CompanyVoiceState } from '../messaging/voice-webhook';
import { TelnyxApiError, telnyxRequest } from "../telnyx/client";
import {
  executionCtxOf,
  expectOk,
  parseCursor,
  parseJsonBody,
  parseLimit,
  parseWith,
  unwrap,
} from "./core/http";
import { optedOutPhones } from "./core/opt-outs";
import { normalizeNanpPhone } from "./core/phone";
import { selectedContactNumber } from "./core/contact-number";

const listQuerySchema = z.object({
  outcome: z.enum(["answered", "voicemail", "missed"]).optional(),
  // #205: optional per-contact narrowing for the contact history surface.
  contact_id: z.uuid().optional(),
  phone_number_id: z.uuid().optional(),
  lou_activity: z.enum(["1"]).optional(),
  // #725: the calls one reason touched, where the call went or why it ended.
  reason: z.enum([...CALL_ROUTINGS, ...CALL_END_REASONS] as [string, ...string[]]).optional(),
});

/** #725: how far back a setting's effect is counted. */
const EFFECT_DAYS = 30;

/** One row of GET /v1/calls (mirrored by the web `Call` type). */
export interface CallRow {
  id: string;
  /** D43: the Telnyx session id — voicemail playback + live-call identity. */
  call_session_id: string;
  caller_e164: string | null;
  contact_id: string | null;
  contact_name: string | null;
  /** D43: CNAM-dipped display name (when the owner enabled the lookup). */
  caller_name: string | null;
  phone_number_id: string | null;
  conversation_id: string | null;
  /** null = the call is IN PROGRESS (D43 creates the row at call.initiated). */
  outcome: "answered" | "voicemail" | "missed" | null;
  forward_seconds: number;
  /** D43: raw carrier screening verdict + STIR/SHAKEN attestation (A/B/C). */
  screening_result: string | null;
  stir_attestation: string | null;
  /** #721: where the call went when it arrived and why; null for outbound and
   *  for calls older than the column. */
  routing: CallRouting | null;
  /** #725: why the call ended, set by the call machine; null while it is live
   *  and for calls older than the column. */
  ended_reason: CallEndReason | null;
  voicemail_seconds: number | null;
  /** Speech-to-text of the recording; null = not transcribed, never a reason
   *  to hide the audio. */
  voicemail_transcript: string | null;
  /** #367: what the caller said, pulled out of the transcript. Extraction only
   *  — never a judgement — and null whenever there is nothing to show. */
  voicemail_intake: VoicemailIntake | null;
  answered_by_user_id: string | null;
  /** #191 attribution: the display name of the acting member — the PLACER for an
   *  outbound call ("{name} called"), the ANSWERER for an inbound one ("Answered
   *  by {name}"). Resolved from answered_by_user_id via a batched profiles lookup
   *  (same mechanism as contact attribution). Null when the actor is unknown (a
   *  pre-#211 outbound row, an un-answered inbound call, or a blank profile), so
   *  the client omits the attribution line rather than showing an empty one. */
  answered_by_name: string | null;
  /** #208: the DO's state mirror (ended_% = terminal even while outcome lags). */
  state: string | null;
  /** #722: what this member may do to the call now; absent on a legacy row. */
  allowed_actions?: readonly string[];
  /** #210: when the call was answered — the live-duration anchor. */
  answered_at: string | null;
  started_at: string;
  /** Somebody has talked to them since this missed call or voicemail, so nobody has to call back. */
  returned: boolean;
  /** Somebody on the crew has played this voicemail, or read its words on the call's page. */
  voicemail_heard: boolean;
  /** They asked us to stop contacting them, so there is no calling back either. */
  opted_out: boolean;
}

/**
 * #722: what this member may do to a call row now, from the shared machine and
 * the row's state mirror. A legacy row with no state has no state to read, so
 * it carries no list and clients keep their own behaviour. Somebody who opted
 * out can't be called, so every app stops offering it.
 */
function callAllowedActions(
  state: string | null,
  role: MemberRole,
  optedOut: boolean,
): readonly string[] | undefined {
  const allowed: readonly string[] | undefined = state
    ? stateMachines.allowedActions(
        stateMachines.callMachine,
        state as stateMachines.CallState,
        role,
      )
    : undefined;
  const canCall = !optedOut && roleHasCapability(role, "conversations.send");
  return canCall ? allowed : (allowed ?? []).filter((action) => action !== "call_back");
}

export const callsRoutes = new Hono<AppEnv>();

/**
 * The first time counts. Marked here rather than by the apps, because these two
 * reads are the only ways to hear a voicemail or open its words. A mark that is
 * lost leaves it new for the next person, which is safe.
 */
async function markVoicemailHeard(c: Context<AppEnv>, callId: string): Promise<void> {
  const env = getEnv(c.env);
  const mark = async () => {
    try {
      expectOk(
        await getDb(env)
          .from("calls")
          .update({ voicemail_heard_at: new Date().toISOString() })
          .eq("company_id", c.get("companyId"))
          .eq("id", callId)
          .is("voicemail_heard_at", null),
        "voicemail heard mark",
      );
    } catch (error) {
      await reportHandledFailure(env, "voicemail-heard-mark", error);
    }
  };
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(mark());
  else await mark();
}

/**
 * #725: how many calls each reason touched in the last 30 days, for the
 * settings that cause them ("After hours: 12 calls"). Behind settings.manage,
 * the same capability as the settings themselves; it counts every number, so
 * it is never offered to a role a number may be hidden from.
 */
callsRoutes.get("/calls/effects", requireCapability("settings.manage"), async (c) => {
  const db = getDb(getEnv(c.env));
  const since = new Date(Date.now() - EFFECT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const counts = unwrap<Record<string, number>>(
    await db.rpc("api_call_effect_counts", {
      p_company: c.get("companyId"),
      p_since: since,
    }),
    "call effects",
  );
  return c.json({ days: EFFECT_DAYS, counts });
});

callsRoutes.get("/calls", requireCapability("conversations.read"), async (c) => {
  const query = parseWith(listQuerySchema, {
    outcome: c.req.query("outcome"),
    contact_id: c.req.query("contact_id"),
    reason: c.req.query("reason"),
    phone_number_id: c.req.query("phone_number_id"),
    lou_activity: c.req.query("lou_activity"),
  });
  const limit = parseLimit(c, 25, 100);
  const cursor = parseCursor(c);

  const db = getDb(getEnv(c.env));
  const access = await resolveNumberAccess(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
  });
  const rows = unwrap<Omit<CallRow, "answered_by_name" | "opted_out">[]>(
    await db.rpc("api_list_calls", {
      p_company_id: c.get("companyId"),
      p_limit: limit + 1,
      p_outcome: query.outcome ?? null,
      p_cursor_ts: cursor?.ts ?? null,
      p_cursor_id: cursor?.id ?? null,
      p_hidden_number_ids: access.hiddenNumberIds,
      p_contact_id: query.contact_id ?? null,
      p_reason: query.reason ?? null,
      ...(query.phone_number_id ? { p_phone_number_id: query.phone_number_id } : {}),
      ...(query.lou_activity ? { p_lou_activity: true } : {}),
    }),
    "calls list",
  );
  // #191 attribution: name the acting member — the placer of an outbound call, the
  // answerer of an inbound one (both land in answered_by_user_id). One batched
  // profiles lookup for the page; a row with no actor / blank profile stays null.
  const [actorNames, optedOut] = await Promise.all([
    resolveActorNames(
      db,
      rows.map((r) => r.answered_by_user_id),
    ),
    optedOutPhones(
      db,
      c.get("companyId"),
      rows.flatMap((r) => r.caller_e164 ?? []),
    ),
  ]);
  const enriched: CallRow[] = rows.map((r) => ({
    ...r,
    answered_by_name: r.answered_by_user_id
      ? actorNames.get(r.answered_by_user_id) ?? null
      : null,
    opted_out: optedOut.has(r.caller_e164 ?? ""),
    allowed_actions: callAllowedActions(r.state, c.get("role"), optedOut.has(r.caller_e164 ?? "")),
  }));
  return c.json(buildPage(enriched, limit, "started_at"));
});

/**
 * #336 — a call finally has an address.
 *
 * Conversations, contacts and tasks each had a permalink; a call was a row in
 * a list. That absence propagated further than it looks: a voicemail search
 * hit (#409) had nowhere to land, "listen to this one" was a sentence with no
 * link in it, a missed-call notification could only drop somebody on the list
 * to hunt, and the audit log had no way to cite a specific call.
 *
 * Keyed on `call_session_id` rather than the row id, because that is the
 * identifier every other call surface already speaks — the voicemail endpoint
 * below, the live-call socket, and the Durable Object's own state all use it,
 * so a URL built from it is the one that can be handed between them.
 *
 * #106 IS ENFORCED HERE, not inherited. A permalink is the classic place a
 * deny-list gets missed, because the guard is usually written on the list
 * query; a call carries a customer's recorded voice and is at least as
 * sensitive as a message. A number the caller cannot read answers 404 —
 * the same shape its conversations give, so the detail route cannot be used
 * to prove a call exists.
 */
callsRoutes.get("/calls/:sessionId", requireCapability("conversations.read"), async (c) => {
  const sessionId = c.req.param("sessionId");
  const db = getDb(getEnv(c.env));

  const rows = unwrap<unknown>(
    await db
      .from("calls")
      .select(
        "id,call_session_id,caller_e164,contact_id,caller_name,phone_number_id," +
          "conversation_id,outcome,forward_seconds,screening_result,routing,ended_reason," +
          "stir_attestation,voicemail_seconds,voicemail_transcript,voicemail_intake," +
          "voicemail_transcript_attempted_at,voicemail_path,voicemail_deleted_at,voicemail_heard_at," +
          "answered_by_user_id,state,answered_at,started_at,ended_at,direction," +
          "contacts(id,name,phone_e164)",
      )
      .eq("company_id", c.get("companyId"))
      .eq("call_session_id", sessionId)
      // #691: a call in the Trash has no permalink.
      .is("deleted_at", null)
      .limit(1),
    "call detail",
  ) as (Omit<CallRow, "answered_by_name" | "returned" | "voicemail_heard" | "opted_out"> & {
    voicemail_heard_at: string | null;
    ended_at: string | null;
    direction: string;
    voicemail_path: string | null;
    voicemail_deleted_at: string | null;
    voicemail_transcript_attempted_at: string | null;
    contacts: { id: string; name: string | null; phone_e164: string } | null;
  })[];
  const [call] = rows;
  if (!call) return errorResponse(c, "not_found", "No such call.");

  const [, actorNames, returned, optedOut] = await Promise.all([
    assertNumberLevel(db, {
      companyId: c.get("companyId"),
      userId: c.get("userId"),
      role: c.get("role"),
      phoneNumberId: call.phone_number_id,
      need: "read",
    }),
    resolveActorNames(db, [call.answered_by_user_id]),
    db.rpc("api_call_returned", { p_call_id: call.id }),
    optedOutPhones(db, c.get("companyId"), call.caller_e164 ? [call.caller_e164] : []),
  ]);
  const { voicemail_path, voicemail_deleted_at, voicemail_heard_at, contacts, ...rest } = call;
  // #691: a voicemail in the Trash is a voicemail that is not there.
  const voicemailGone = voicemail_deleted_at != null;
  const hasVoicemail = voicemail_path !== null && !voicemailGone;
  // Without words there is nothing to read here, so only playing it counts.
  if (hasVoicemail && voicemail_heard_at === null && call.voicemail_transcript !== null) {
    await markVoicemailHeard(c, call.id);
  }
  return c.json({
    ...rest,
    ...(voicemailGone
      ? {
          voicemail_seconds: null,
          voicemail_transcript: null,
          voicemail_transcript_attempted_at: null,
          voicemail_intake: null,
        }
      : {}),
    contact_name: contacts?.name ?? null,
    returned: unwrap<boolean>(returned, "call returned"),
    // How it was when they opened it, so the page can still say that it was new.
    voicemail_heard: voicemail_heard_at !== null,
    answered_by_name: call.answered_by_user_id
      ? actorNames.get(call.answered_by_user_id) ?? null
      : null,
    opted_out: optedOut.size > 0,
    allowed_actions: callAllowedActions(call.state, c.get("role"), optedOut.size > 0),
    // The path itself never leaves the server — it is a storage key, and the
    // signed URL is minted by the voicemail endpoint on demand. What a client
    // needs to know is only whether there is anything to play.
    has_voicemail: hasVoicemail,
    voicemail_task: hasVoicemail && call.outcome === "voicemail" && call.conversation_id
      ? voicemailTaskDraft(call.id, call.voicemail_intake, call.voicemail_transcript)
      : null,
  });
});

/**
 * D43: voicemail playback. Returns a short-lived signed URL for the
 * session's stored recording. #106-enforced: the call's number must be
 * readable by the caller (a hidden number's voicemail must not even
 * enumerate — same not_found shape as its conversations).
 */
callsRoutes.get("/calls/:sessionId/voicemail", requireCapability("conversations.read"), async (c) => {
  const sessionId = c.req.param("sessionId");
  const env = getEnv(c.env);
  const db = getDb(env);

  const rows = unwrap<unknown>(
    await db
      .from("calls")
      .select(
        "id,phone_number_id,voicemail_path,voicemail_seconds,voicemail_transcript,voicemail_heard_at," +
          "voicemail_transcript_attempted_at,voicemail_intake,voicemail_intake_at",
      )
      .eq("company_id", c.get("companyId"))
      .eq("call_session_id", sessionId)
      .is("deleted_at", null)
      .is("voicemail_deleted_at", null)
      .limit(1),
    "call lookup",
  ) as {
    id: string;
    voicemail_heard_at: string | null;
    phone_number_id: string | null;
    voicemail_path: string | null;
    voicemail_seconds: number | null;
    voicemail_transcript: string | null;
    voicemail_transcript_attempted_at: string | null;
    voicemail_intake: VoicemailIntake | null;
    voicemail_intake_at: string | null;
  }[];
  const [call] = rows;
  if (!call?.voicemail_path) {
    return errorResponse(c, "not_found", "No voicemail for this call.");
  }
  await assertNumberLevel(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
    phoneNumberId: call.phone_number_id,
    need: "read",
  });

  // Writing the words down pulls its OWN copy of the recording from storage,
  // so an open that backfills moves the file twice. Deciding that here, before
  // the claim, is what keeps the meter honest: the alerts and the allowance see
  // every byte that actually leaves. It also means a company with transcription
  // off never pays for a download it had already declined, since the opt-in used
  // to be checked only after the file had been fetched.
  const settings = await loadAiSettings(db, c.get("companyId"));
  // Transcription is the most expensive AI call in the product (a whole
  // recording, a 20s timeout) and had no burst gate at all: only the monthly
  // cap and the once-per-recording guard stood between someone opening
  // voicemail after voicemail and the cap. Bounded per member, so one person
  // cannot walk the crew's month down on their own. Over the burst the
  // recording still PLAYS; only the transcript waits for the next open, which
  // is why this reads as one more condition rather than an error.
  const withinTranscribeBurst = env.AI_TRANSCRIBE_RATE_LIMITER
    ? (
        await env.AI_TRANSCRIBE_RATE_LIMITER.limit({
          key: `${c.get("companyId")}:${c.get("userId")}`,
        })
      ).success
    : true;
  const willTranscribe =
    withinTranscribeBurst &&
    call.voicemail_transcript === null &&
    call.voicemail_transcript_attempted_at === null &&
    shouldTranscribe(call.voicemail_seconds ?? 0) &&
    VOICEMAIL_TRANSCRIPT_FEATURE_SPEC.enabled(settings);

  const objectBytes = await voicemailObjectBytes(db, call.voicemail_path);
  await assertEgressWithinAllowance(
    db,
    c.get("companyId"),
    [
      {
        bucket: VOICEMAILS_BUCKET,
        path: call.voicemail_path,
        sizeBytes: objectBytes,
      },
      // Transcription reads the file server-side, which is a second real
      // download of the same bytes. Claims are per object now (#261), so give
      // it a key of its own rather than repeating the playback object's.
      ...(willTranscribe
        ? [
            {
              bucket: VOICEMAILS_BUCKET,
              path: `${call.voicemail_path}#transcribe`,
              sizeBytes: objectBytes,
            },
          ]
        : []),
    ],
    60 * 60,
  );

  // #431: this recording already had its words written down, and somebody is
  // fetching the audio anyway. That is the transcript failing at its one job —
  // it exists so nobody has to listen — and it is the ONE outcome for this
  // feature that is observable without guesswork.
  //
  // RECORDED HERE, not on a client, deliberately: this route is the only way to
  // obtain playable audio, so every platform reports identically and none of
  // them needs a line of code. The client-side alternative was three different
  // heuristics built out of unmount and scroll timing, and on a list screen a
  // row disposes when you scroll past it — which would have counted "scrolled
  // by" as "read and satisfied".
  //
  // Fire-and-forget: losing an outcome costs a data point, failing this request
  // costs somebody the voicemail they are trying to hear.
  //
  // #367: the intake records the same click SEPARATELY, and only when it
  // actually produced something. Two features, two claims — "you did not need
  // to listen" and "you did not need to read" — and this one event is evidence
  // against whichever of them was on the screen. A call with a transcript and
  // no intake moves one counter, not two.
  for (const [produced, feature] of [
    [call.voicemail_transcript !== null, VOICEMAIL_TRANSCRIPT_FEATURE_SPEC.key],
    [call.voicemail_intake !== null, VOICEMAIL_INTAKE_FEATURE_SPEC.key],
  ] as const) {
    if (!produced) continue;
    void Promise.resolve(
      db.rpc("ai_outcome_record", {
        p_company_id: c.get("companyId"),
        p_feature: feature,
        p_outcome: "discarded",
      }),
    ).catch(() => undefined);
  }

  // #317: INLINE, deliberately. All three clients play this with an audio
  // element, so forcing a download would replace the play button with a save
  // dialog. The type is not a stranger's claim about their upload — it is the
  // constant we stored the recording with, and audio/mpeg goes to the browser's
  // media decoder rather than its document parser.
  const signed = await db.storage
    .from(VOICEMAILS_BUCKET)
    .createSignedUrl(
      call.voicemail_path,
      60 * 60,
      dispositionOptions(VOICEMAIL_CONTENT_TYPE),
    );
  if (signed.error || !signed.data?.signedUrl) {
    throw new Error(
      `voicemail sign failed: ${signed.error?.message ?? "no URL"}`,
    );
  }
  // Words, if this recording never got them: every voicemail from before the
  // feature existed, and any whose transcription failed at the time. Done here
  // because this is the moment someone is actually looking at the voicemail.
  //
  // ONCE per recording, counted by the ATTEMPT rather than by the result. A
  // recording that produces nothing usable stores no transcript, so keying on
  // the transcript alone made every replay download the audio again and spend
  // another unit, and the clients mint a fresh URL per tap without caching.
  // Same gates as the ingest path, so it cannot become a way around the
  // company's setting or the monthly cap, and same posture: a failure just
  // means the audio without the words, never a broken response.
  const transcript =
    call.voicemail_transcript ??
    (willTranscribe
      ? await backfillVoicemailTranscript(env, db, {
          companyId: c.get("companyId"),
          sessionId,
          path: call.voicemail_path,
          settings,
        })
      : null);

  // #367: and the fields, if this recording never got them — every voicemail
  // from before intake was switched on, and any whose extraction failed at the
  // time. Turning the setting on is the case that makes this worth having: a
  // crew that enables it and sees nothing on yesterday's calls would reasonably
  // conclude it does not work.
  //
  // Costs no egress at all, unlike the transcript backfill above: it reads the
  // WORDS, which are already in hand by this line either way. So there is no
  // allowance to claim and nothing to decide before the download — the only
  // gates are the company's opt-in and the monthly cap, both inside the gate.
  const intake =
    call.voicemail_intake ??
    (transcript !== null && call.voicemail_intake_at === null
      ? await backfillVoicemailIntake(env, db, {
          companyId: c.get("companyId"),
          sessionId,
          transcript,
          settings,
        })
      : null);

  if (call.voicemail_heard_at === null) await markVoicemailHeard(c, call.id);

  return c.json({
    url: signed.data.signedUrl,
    seconds: call.voicemail_seconds ?? 0,
    transcript,
    intake,
  });
});

/**
 * The stored size of one recording, read from the object itself.
 *
 * The calls row records how long a voicemail runs, not how large it is, and an
 * estimate would either over-claim or under-claim the allowance. Returns null
 * when the object cannot be measured, which claims zero: an unmeasurable
 * recording must not block playback of a message a customer left.
 */
async function voicemailObjectBytes(
  db: ReturnType<typeof getDb>,
  path: string,
): Promise<number | null> {
  const lastSlash = path.lastIndexOf("/");
  const folder = lastSlash === -1 ? "" : path.slice(0, lastSlash);
  const name = path.slice(lastSlash + 1);
  const listed = await db.storage
    .from(VOICEMAILS_BUCKET)
    .list(folder, { search: name, limit: 1 });
  if (listed.error) return null;
  const size = listed.data?.[0]?.metadata?.size;
  return typeof size === "number" ? size : null;
}

/**
 * Transcribe a stored recording that has no transcript yet and keep it.
 * Returns null whenever anything is not right — the caller still gets its
 * audio, which is the part that matters.
 */
async function backfillVoicemailTranscript(
  env: Env,
  db: ReturnType<typeof getDb>,
  args: {
    companyId: string;
    sessionId: string;
    path: string;
    settings: CompanyAiSettings;
  },
): Promise<string | null> {
  try {
    const download = await db.storage.from(VOICEMAILS_BUCKET).download(args.path);
    if (download.error || !download.data) return null;

    const outcome = await runTranscription(
      env,
      db,
      args.companyId,
      await download.data.arrayBuffer(),
      args.settings,
    );

    // Recorded only once a model has actually answered, whatever it said. That
    // is what makes the answer stand: a recording with nothing in it must not
    // be bought again on the next tap.
    //
    // A refusal that never reached a model is a fact about the COMPANY, not
    // about this recording: over the monthly cap, no binding, or a ledger the
    // gate could not read and so treated as over cap. Recording those as an
    // attempt would strand the recording permanently, unreadable even after
    // the cap resets, over a moment's trouble that cost nothing. A download
    // that never got this far leaves the attempt unspent for the same reason.
    if (!outcome.reached) return null;

    await db
      .from("calls")
      .update({
        voicemail_transcript_attempted_at: new Date().toISOString(),
        ...(outcome.text === null ? {} : { voicemail_transcript: outcome.text }),
      })
      .eq("company_id", args.companyId)
      .eq("call_session_id", args.sessionId);
    return outcome.text;
  } catch (error) {
    void reportHandledFailure(env, "voicemail-transcript-backfill", error, {
      ids: { callSessionId: args.sessionId },
    });
    return null;
  }
}

/**
 * #367: break an already-transcribed voicemail out into what the caller said,
 * on the open that first needs it.
 *
 * Same once-per-recording discipline as the transcript backfill, and for the
 * same reason: the stamp records a valid answer, even if it found no fields.
 * A voicemail with no address in it must not be re-read on every tap
 * forever — and the clients mint a fresh URL per play, so "every tap" is
 * literal. A refusal that never reached a model (opted out, over cap, no
 * binding) leaves the stamp unspent, so switching the feature on later still
 * works on the calls that came before it.
 */
async function backfillVoicemailIntake(
  env: Env,
  db: ReturnType<typeof getDb>,
  args: {
    companyId: string;
    sessionId: string;
    transcript: string;
    settings: CompanyAiSettings;
  },
): Promise<VoicemailIntake | null> {
  try {
    const outcome = await extractVoicemailIntake(env, db, {
      companyId: args.companyId,
      transcript: args.transcript,
      settings: args.settings,
    });
    if (!outcome.parsed) return null;
    await db
      .from("calls")
      .update({
        voicemail_intake_at: new Date().toISOString(),
        ...(outcome.intake === null ? {} : { voicemail_intake: outcome.intake }),
      })
      .eq("company_id", args.companyId)
      .eq("call_session_id", args.sessionId);
    return outcome.intake;
  } catch (error) {
    void reportHandledFailure(env, "voicemail-intake-backfill", error, {
      ids: { callSessionId: args.sessionId },
    });
    return null;
  }
}

// A browser call can start from an existing THREAD (conversation_id), a CONTACT
// with no thread yet (contact_id — the fresh-import case), or a raw NUMBER typed
// into the DIALER (to). The optional phone_number_id chooses which business
// number presents as caller ID when the company owns more than one.
const outboundBodySchema = z
  .object({
    conversation_id: z.uuid().optional(),
    contact_id: z.uuid().optional(),
    to: z.string().trim().min(1).max(32).optional(),
    contact_phone_e164: z.string().trim().min(1).max(32).optional(),
    phone_number_id: z.uuid().optional(),
  })
  .refine((b) => Boolean(b.conversation_id ?? b.contact_id ?? b.to), {
    error: "Provide a conversation, a contact, or a number to call.",
  })
  .refine((b) => b.contact_phone_e164 === undefined || (b.contact_id !== undefined && !b.conversation_id && !b.to), {
    error: "Selecting a number requires a contact without a conversation or dialed number.",
  });
type OutboundBody = z.infer<typeof outboundBodySchema>;

/** #144: committed-minutes reserve per already-live outbound call when checking
 *  the spending cap. A conservative estimate (2 min) — big enough to stop a
 *  near-cap tenant from fanning out several concurrent new calls, small enough
 *  that it only ever bites within a couple minutes of the cap. In-flight calls
 *  are never dropped (a soft cap); they finish and bill their real talk time. */
const OUTBOUND_LIVE_CALL_RESERVE_SECS = 120;

/** The resolved parties + gate result an outbound call authorization needs.
 *  contactId is null for a dialer call to a not-yet-known number (threading
 *  find-or-creates the contact on answer). */
interface OutboundAuth {
  phoneNumberId: string;
  customer: string;
  businessNumber: string;
  contactId: string | null;
}

/**
 * Which business number presents as caller ID for a contact- or dialer-
 * originated call (a thread already names its own). An explicit, still-active
 * phone_number_id wins; otherwise the company's SOLE active number is implied;
 * a company with several must choose (the dialer's From selector sends one),
 * and a company with none can't place the call. Company-scoped throughout, so a
 * caller can never present another tenant's number.
 */
async function resolveBusinessNumber(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  companyId: string,
  wanted: string | undefined,
): Promise<{ phoneNumberId: string; businessNumber: string } | Response> {
  const rows = unwrap<{ id: string; number_e164: string }[]>(
    await db
      .from("phone_numbers")
      .select("id,number_e164")
      .eq("company_id", companyId)
      .eq("status", "active")
      .order("created_at", { ascending: true }),
    "active numbers",
  );
  if (wanted) {
    const match = rows.find((r) => r.id === wanted);
    if (!match) {
      return errorResponse(c, "conflict", "That number isn't active right now.", { key: "apiRefusals.numberInactiveNow" });
    }
    // The explicit choice's #106 access is enforced by the caller's downstream
    // 'text'-level gate; here we only resolve the id.
    return { phoneNumberId: match.id, businessNumber: match.number_e164 };
  }
  // #106: auto-select only among numbers the caller can actually text from
  // (calling is outreach → needs 'text' level). Without this, a restricted
  // member with exactly one usable number in a multi-number company was told to
  // "choose" between numbers they can't use, and the sole-number convenience
  // path never fired.
  const access = await resolveNumberAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
  });
  const usable = rows.filter((r) => access.levelFor(r.id) === "text");
  if (usable.length === 0) {
    return errorResponse(c, "conflict", "You have no active number to call from.", { key: "apiRefusals.noNumberToCallFrom" });
  }
  if (usable.length > 1) {
    return errorResponse(
      c,
      "validation_failed",
      "Choose which of your numbers to call from.",
      { key: "apiRefusals.chooseNumberToCallFrom" },
    );
  }
  return { phoneNumberId: usable[0].id, businessNumber: usable[0].number_e164 };
}

/**
 * Shared outbound-call gates (D43 browser origination). Resolves the customer
 * number + the business number to present from whichever origin the caller
 * used — an existing THREAD, a CONTACT with no thread yet, or a raw NUMBER from
 * the dialer — then runs the SAME gates for all three: #106 'text' level on the
 * resolved number (calling is outreach), a live subscription, and the D36 voice
 * spending cap. Every lookup is company-scoped, so a caller can only ever call
 * from a number their own company owns. Returns the resolved parties, or a
 * Response to short-circuit with.
 */
async function authorizeOutboundCall(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  companyId: string,
  userId: string,
  body: OutboundBody,
): Promise<OutboundAuth | Response> {
  let customer: string;
  let businessNumber: string;
  let phoneNumberId: string;
  let contactId: string | null = null;

  if (body.conversation_id) {
    // From an existing thread: it names the customer AND the business number.
    const conversations = unwrap<unknown>(
      await db
        .from("conversations")
        .select(
          "id,contact_id,phone_number_id,contact_phone_e164,phone_numbers(number_e164,status)",
        )
        .eq("company_id", companyId)
        .eq("id", body.conversation_id)
        .is("deleted_at", null)
        .limit(1),
      "conversation lookup",
    ) as {
      id: string;
      contact_id: string;
      phone_number_id: string | null;
      // #291: the number this THREAD is with. Calling the contact's
      // primary from a thread with their landline would ring the wrong
      // line, and the crew would hear it as "they didn't pick up".
      contact_phone_e164: string | null;
      phone_numbers: { number_e164: string; status: string } | null;
    }[];
    const [conversation] = conversations;
    if (!conversation) {
      return errorResponse(c, "not_found", "No such conversation.");
    }
    if (
      !conversation.contact_phone_e164 ||
      !conversation.phone_numbers?.number_e164 ||
      !conversation.phone_number_id
    ) {
      return errorResponse(
        c,
        "conflict",
        "This conversation has no callable number.",
        { key: "apiRefusals.conversationCantBeCalled" },
      );
    }
    if (conversation.phone_numbers.status !== "active") {
      return errorResponse(c, "conflict", "This number isn't active right now.", { key: "apiRefusals.numberInactiveNow" });
    }
    customer = conversation.contact_phone_e164;
    businessNumber = conversation.phone_numbers.number_e164;
    phoneNumberId = conversation.phone_number_id;
    contactId = conversation.contact_id;
  } else {
    // From a contact (fresh import — no thread) or the dialer (raw number).
    // Threading find-or-creates the contact + conversation on ANSWER.
    if (body.contact_id) {
      const rows = unwrap<{ phone_e164: string }[]>(
        await db
          .from("contacts")
          .select("phone_e164")
          .eq("company_id", companyId)
          .eq("id", body.contact_id)
          .is("merged_into", null)
          .limit(1),
        "contact lookup",
      );
      if (!rows[0]) {
        return errorResponse(c, "not_found", "No such contact.");
      }
      customer = body.contact_phone_e164
        ? await selectedContactNumber(db, companyId, body.contact_id, body.contact_phone_e164)
        : rows[0].phone_e164;
      contactId = body.contact_id;
    } else {
      const to = body.to ?? "";
      if (emergencyOrServiceCode(to)) {
        return errorResponse(c, "unsupported_service_code", "Use your phone to dial this service code.");
      }
      const normalized = normalizeNanpPhone(to);
      if (!normalized) {
        return errorResponse(
          c, "validation_failed", OUTBOUND_DESTINATION_REFUSAL.message, OUTBOUND_DESTINATION_REFUSAL,
        );
      }
      customer = normalized;
    }
    const resolved = await resolveBusinessNumber(
      c,
      db,
      companyId,
      body.phone_number_id,
    );
    if (resolved instanceof Response) return resolved;
    ({ phoneNumberId } = resolved);
    ({ businessNumber } = resolved);
  }

  // Saved contacts and threads pass the same destination check as typed numbers.
  if (!normalizeNanpPhone(customer)) {
    return errorResponse(
      c, "validation_failed", OUTBOUND_DESTINATION_REFUSAL.message, OUTBOUND_DESTINATION_REFUSAL,
    );
  }

  await assertNumberLevel(db, {
    companyId,
    userId,
    role: c.get("role"),
    phoneNumberId,
    need: "text",
  });

  if (await isRecipientOptedOut(db, companyId, customer)) {
    return errorResponse(c, "recipient_opted_out", "This person asked us to stop contacting them.");
  }

  const companies = unwrap<
    (CompanyVoiceState & {
      subscription_status: string;
      paused_at: string | null;
    })[]
  >(
    await db
      .from("companies")
      .select(
        "plan,current_period_start,overage_cap_multiplier,subscription_status,paused_at",
      )
      .eq("id", companyId)
      .limit(1),
    "company lookup",
  );
  const [company] = companies;
  if (company?.subscription_status !== "active") {
    return errorResponse(
      c,
      "subscription_inactive",
      "Your subscription isn't active.",
    );
  }
  /**
   * #277 — a paused workspace does not place calls either.
   *
   * The status test above cannot catch this: a pause is a licensed-price swap,
   * so the subscription really is `active`. Without this line a paused crew
   * could not text but could dial, and dialling is the more expensive half —
   * ~10c per dial command whatever happens next, plus ~1.2c a minute on both
   * legs, against a holding fee of a few dollars a month. That is the same
   * unbounded-spend shape the pause is designed to close, arriving through the
   * one door the send gates do not cover.
   *
   * Placed BEFORE the line claim and the nonce mint, like the kill switch
   * above, so a refused call consumes neither.
   */
  // `?? null` rather than a bare `!== null`: a row that carries no such key
  // reads undefined, and the safe reading of "we do not know" is "not paused",
  // because a wrong "paused" would refuse a paying crew's calls until somebody
  // noticed. Same coalesce as getSendGates, for the same reason.
  //
  // Do NOT read that fail-open as "a sweep will correct it shortly". Nothing
  // re-mirrors a paused workspace on a timer: runSubscriptionReconcileJob scans
  // non-active companies plus active ones whose period has ELAPSED, and a
  // paused company is active with a fresh period, so it is in neither. The
  // writers are the pause/resume routes themselves and syncSubscription on a
  // Stripe webhook. What that leaves is one way for this gate to read undefined
  // forever — a select that stops asking for the column — which is why
  // calls.test.ts PC-5 asserts the select, not just the behaviour.
  if ((company.paused_at ?? null) !== null) {
    return errorResponse(
      c,
      "workspace_paused",
      "Your plan is paused, so calls are not going out. Your number is being " +
        "held. Resume your plan in billing and calling starts again straight away.",
    );
  }
  // #144: reserve committed minutes for the company's already-live outbound
  // calls (they bill only on hangup, so they're invisible to the terminated-
  // usage cap check). Without this, a tenant AT the cap could start one call
  // per number simultaneously — each passing the same pre-answer boundary — and
  // overshoot. Counting live outbound calls tightens the boundary only near the
  // cap; a crew comfortably under it is never affected. (The exact same-instant
  // double-start before either row exists remains bounded by the runaway
  // ceiling in sweepStaleCalls.)
  const liveOutbound = unwrap<{ id: string }[]>(
    await db
      .from("calls")
      .select("id")
      .eq("company_id", companyId)
      .eq("direction", "outbound")
      .is("outcome", null)
      .not("customer_call_control_id", "is", null)
      .limit(50),
    "live outbound count",
  );
  const reserveSeconds = liveOutbound.length * OUTBOUND_LIVE_CALL_RESERVE_SECS;
  if (await companyOverVoiceCap(db, companyId, company, reserveSeconds)) {
    await recordSpendingCapRefusal(getEnv(c.env), companyId, "voice_cap");
    return errorResponse(
      c,
      "usage_cap_reached",
      "You've reached your calling spending cap for this period.",
    );
  }

  // #448: the spending cap counts SECONDS, so a run of very short calls slips
  // under it while costing ~10c per dial. This is the count ceiling — set five
  // times higher than the tenant's own minute cap could ever cost us, so it
  // catches a dialer stuck in a loop and nothing a crew could do by hand.
  if (await companyOverDialCap(db, companyId, company)) {
    return errorResponse(
      c,
      "usage_cap_reached",
      "You've placed an unusual number of calls this period, so calling is paused. Get in touch and we'll sort it out.",
    );
  }

  if (
    company.plan &&
    (await companyOverDailyCallBudget(getEnv(c.env), db, {
      companyId,
      plan: company.plan,
      liveSeconds: reserveSeconds,
    }))
  ) {
    const hours = String(hoursUntilBudgetResets());
    return errorResponse(
      c,
      "usage_cap_reached",
      `You've reached today's limit for calling out. It opens again in about ${hours} h. People can still call you.`,
      { key: "apiRefusals.dailyCallLimit", vars: { hours } },
    );
  }

  return { phoneNumberId, customer, businessNumber, contactId };
}

/**
 * POST /v1/calls/browser (D43 #135, #213) — place an outbound call. The SERVER
 * dials the customer (not the browser): it runs the outbound gates + the
 * per-conversation in-flight guard + claims the line, then dials the customer as
 * a real Call-Control PSTN leg (the oc leg) on the voice connection. That leg's
 * call.initiated mints the outbound CallSessionDO, which stamps
 * customer_call_control_id = THIS controllable customer leg (the #213 fix — the
 * browser dialing the customer previously produced only the placer's WebRTC leg,
 * so the transfer bridge-steal grabbed the wrong leg and dropped the customer)
 * and rings the PLACER's own softphone (the op leg); the placer's browser
 * auto-answers by X-Loonext-Session correlation and the DO bridges op↔oc.
 *
 * Returns { from, to, call_session_id }: the business number to present, the
 * customer number (for the "Calling …" display), and S (the ONE id the client
 * addresses the live call by). The client NO LONGER dials — it waits for the op
 * INVITE and auto-answers it. `client_state` is still returned for wire-shape
 * stability but is no longer used by the client.
 */
callsRoutes.post("/calls/browser", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const userId = c.get("userId");
  const body = await parseJsonBody(c, outboundBodySchema);

  // #283/#249: the calls kill switch, enforced HERE and not only at the token
  // mint. `kill:calls` promises to stop calls "being placed or accepted", and
  // gating only `POST /v1/webrtc/token` did not deliver the first half: a
  // Telnyx JWT is good for up to 24 hours (webrtc.ts), so every softphone that
  // had already fetched one kept placing calls straight through this route for
  // the rest of the day. An owner who hit the switch during an incident, and the
  // disaster-recovery runbook that relies on it to quiesce calls before a
  // restore, were both getting a containment that did not contain.
  //
  // Placed BEFORE the line claim and the nonce mint on purpose: a refused call
  // must not consume the number's one line or leave an authorization behind.
  //
  // Still nothing about a call already in progress — the customer on the other
  // end did nothing wrong, and hanging up on them to contain our incident would
  // be its own outage.
  if (await isKilled(env, "kill:calls", companyId, db)) {
    return errorResponse(
      c,
      "service_unavailable",
      "Calling is paused while we fix a problem. Texting still works.",
      { key: "apiRefusals.callingPausedByUs" },
    );
  }

  if (env.CALL_RATE_LIMITER) {
    const { success } = await env.CALL_RATE_LIMITER.limit({
      key: `call-out:${companyId}`,
    });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "Too many tries. Wait a minute and try again.",
        { key: "apiRefusals.tooManyTries" },
      );
    }
  }

  const auth = await authorizeOutboundCall(c, db, companyId, userId, body);
  if (auth instanceof Response) return auth;

  // The line model (D43 phase 3, founder-binding): ONE live call per phone
  // NUMBER — a held call still occupies its line. Claim the line AND mint the
  // single-use authorization ATOMICALLY, under the same per-(company,number)
  // advisory lock the inbound claim uses. The authorization row doubles as the
  // line reservation (the calls row lands only later at call.initiated), so
  // two concurrent outbound calls — or an inbound call during the
  // authorize→initiate window — can never both go live. The nonce also binds
  // the call to this authenticated member's OWN company/number/caller-ID, so
  // the browser can never present a number, or place a call, it wasn't
  // authorized for (closes cross-tenant caller-ID billing, the note-only #106
  // bypass, and forged/omitted client_state).
  const nonce = crypto.randomUUID();
  // #211 identity-at-authorize (ONE-id): mint the server session id S HERE and
  // bind it to the nonce in the claim. S is the client's live-call session id,
  // the client_state tag's part-4, the DO idFromName key, AND the calls-row PK,
  // all one value by construction; the DO MACHINE itself is still minted
  // webhook-side at call.initiated (nonce consumption + row create under S).
  const sessionId = crypto.randomUUID();
  const claimed = unwrap<boolean>(
    await db.rpc("api_claim_outbound_line", {
      p_company_id: companyId,
      p_phone_number_id: auth.phoneNumberId,
      p_nonce: nonce,
      p_from: auth.businessNumber,
      p_customer: auth.customer,
      p_window_start: new Date(Date.now() - 4 * 60 * 60_000).toISOString(),
      // Store S + the placing member on the reservation so
      // api_authorize_outbound_call derives the calls-row PK from the STORED S,
      // never the caller's tag.
      p_call_session_id: sessionId,
      p_user_id: userId,
    }),
    "outbound line claim",
  );
  if (!claimed) {
    return errorResponse(
      c,
      "conflict",
      "This number is on another call right now.",
      { key: "apiRefusals.numberOnAnotherCall" },
    );
  }

  // #213: SERVER-dial the customer as a real, controllable Call-Control PSTN leg
  // on the voice connection. This leg's call.initiated flows through the SAME
  // loadOutboundInitiatedContext path (nonce consume → row under S → stamp
  // customer_call_control_id = THIS leg), so customer_call_control_id is finally
  // the real customer (not the placer's browser leg). The 4-part oc client_state
  // + X-Loonext-Session=S route it to the DO keyed on S; the ring timeout bounds
  // how long the customer's phone rings.
  const clientState = buildOutboundState(
    OUTBOUND_CUSTOMER_STATE,
    auth.customer,
    nonce,
    sessionId,
  );
  try {
    await telnyxRequest(env, {
      method: "POST",
      path: "/v2/calls",
      body: {
        connection_id: env.TELNYX_VOICE_CONNECTION_ID,
        to: auth.customer,
        from: auth.businessNumber,
        timeout_secs: RING_TIMEOUT_SECS,
        client_state: clientState,
        custom_headers: [{ name: LOONEXT_SESSION_HEADER, value: sessionId }],
      },
    });
  } catch (error) {
    // A 4xx is a DEFINITE refusal (no leg was created) → release the line
    // reservation so the member isn't wedged "on another call". A 5xx/timeout is
    // AMBIGUOUS (a leg MIGHT exist and its call.initiated will still mint +
    // self-heal), so leave the reservation for the webhook path to resolve. Either
    // way the failure propagates to the framework's 500 handler (the client shows
    // "Couldn't start the call") — there is no SPEC §7 code for a carrier fault.
    if (error instanceof TelnyxApiError && error.status < 500) {
      await db
        .from("outbound_call_authorizations")
        .delete()
        .eq("nonce", nonce)
        .eq("company_id", companyId);
    }
    throw error instanceof Error
      ? error
      : new Error("outbound customer dial failed");
  }

  return c.json({
    from: auth.businessNumber,
    to: auth.customer,
    // Wire-shape stability only — the client no longer dials with this (#213).
    client_state: clientState,
    // #211: the client seeds its live-call sessionId from this at placement, then
    // waits for the op INVITE (X-Loonext-Session=S) and auto-answers it. The
    // transfer/consult affordance lights only on a serverAddressable read.
    call_session_id: sessionId,
  });
});
