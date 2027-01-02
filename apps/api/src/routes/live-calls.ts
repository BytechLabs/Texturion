/**
 * #135 (D43) phase 3 — live-call actions. Everything here acts on a LIVE
 * session (outcome null, answered, customer leg known) belonging to the
 * caller's company, behind #106 'text' access to the call's number (handling
 * a customer call IS outreach). Hold is client-side (SDK call.hold() — no
 * endpoint); the server owns transfers, because only it can command the
 * customer's PSTN leg:
 *
 *   GET  /v1/calls/live/:sessionId/targets   — who can take this call
 *   POST /v1/calls/live/:sessionId/transfer  — blind transfer (auto-recovery)
 *   POST /v1/calls/live/:sessionId/consult   — start the announce consult
 *   POST /v1/calls/live/:sessionId/consult/complete — hand the customer over
 *   POST /v1/calls/live/:sessionId/consult/cancel   — tear the consult down
 *
 * The line model (founder-binding) holds throughout: the customer call never
 * leaves its number, a consult is its own two-party call, and no Telnyx
 * conference is ever created.
 *
 * #581 — company + live + #106 'text' is the WHOLE actor boundary FOR THE FIVE
 * CONTROL ROUTES ABOVE. They are CREW-SHARED by decision: none of them asks who
 * answered the call, so any member with 'text' on the number may transfer,
 * consult on, or complete a call a teammate is holding. That is the product (the
 * crew covers each other's calls; a phone put down mid-job is somebody else's to
 * pick up), not an oversight — do not add an actor check to one of those five and
 * leave the others, which is how a boundary ends up half-true.
 *
 * Two routes in this file are NOT in that set and must not be read as if they
 * were. `GET /calls/live/mine` scopes on `answered_by_user_id` — the whole point
 * of it is "the call I am on" — and `POST /calls/live/decline-mine` acts only on
 * sessions this member was actually rung for. The sentence above said "no route
 * here" for as long as both of those existed, which is how somebody comes to
 * believe a per-member scope is absent from a file that has two of them.
 */
import { stateMachines } from "@loonext/shared";
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import { requireCapability } from "../auth/company";
import {
  assertNumberLevel,
  resolveNumberAccess,
} from "../auth/number-access";
import type { CallSessionDO, SessionSnapshot } from "../calls/session-do";
import type { CallState } from "../calls/transitions";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from '../env';
import type { Env } from '../env';
import { errorResponse } from "../http/errors";
import {
  closePendingConsultLeg, consultLegs, dialConsultLeg, insertJourneyEvent,
  issueTransfer, liveCallBySession, registerConsultLegs,
} from '../messaging/live-call';
import type { LiveCallRow } from '../messaging/live-call';
import { hangupLiveLeg } from "../messaging/inbound-ring";
import { isFcmConfigured } from "../notifications/fcm";
import { notifyIncomingCall } from "../notifications/incoming-call";
import { reportHandledFailure } from "../observability/capture";
import { telnyxRequest } from "../telnyx/client";
import { executionCtxOf, parseJsonBody, parseOptionalJsonBody, unwrap } from "./core/http";

const TRANSFER_PUSH_HINT_TIMEOUT_MS = 750;

const targetBodySchema = z.object({
  target_user_id: z.uuid(),
});

const ringMeBodySchema = z.object({
  // A missing attestation preserves the older client's live leg.
  no_local_leg: z.boolean().optional(),
});

const transferRingMeBodySchema = z.object({
  transfer_id: z.uuid(),
  no_local_leg: z.literal(true),
});

/** The CallSessionDO stub for a session, or null when the binding is absent. */
function callSessionStub(env: Env, sessionId: string): CallSessionDO | null {
  const namespace = env.CALL_SESSIONS;
  if (!namespace) return null;
  return namespace.get(
    namespace.idFromName(sessionId),
  ) as unknown as CallSessionDO;
}

async function notifyTransferTarget(
  c: Context<AppEnv>,
  env: Env,
  db: ReturnType<typeof getDb>,
  input: Parameters<typeof notifyIncomingCall>[2],
): Promise<void> {
  const notice = notifyIncomingCall(env, db, input);
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(notice);
  else await notice;
}

/** §8.1 row-derivation fallback (DEGRADED truth — cannot represent
 *  voicemail-in-progress; that is phase-1 defect 4). Used when the DO returns
 *  null (a purged session whose machine is gone). */
function deriveStateFromRow(row: {
  outcome: string | null;
  answered_at: string | null;
  direction: string | null;
}): CallState | null {
  if (row.outcome === "answered") return "ended_answered";
  if (row.outcome === "voicemail") return "ended_voicemail";
  if (row.outcome === "missed") return "ended_missed";
  // A live (outcome-null) row that has answered_at is 'answered' in BOTH
  // directions. #211: an outbound live row with no answered_at is 'dialing'
  // (never a false 'ringing'); inbound (or a pre-v3 legacy row with null
  // direction) stays 'ringing'.
  if (row.answered_at) return "answered";
  return row.direction === "outbound" ? "dialing" : "ringing";
}

export const liveCallsRoutes = new Hono<AppEnv>();

/** Load + authorize the live call, or short-circuit with a Response. */
async function requireLiveCall(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  sessionId: string,
): Promise<{ call: LiveCallRow; businessNumber: string } | Response> {
  const call = await liveCallBySession(db, sessionId);
  if (!call || call.company_id !== c.get("companyId")) {
    return errorResponse(c, "not_found", "No such call.");
  }
  if (call.outcome !== null || !call.answered_at) {
    return errorResponse(c, "conflict", "This call isn't live.", { key: "apiRefusals.callJustEnded" });
  }
  if (!call.customer_call_control_id || !call.phone_number_id) {
    return errorResponse(c, "conflict", "This call can't be controlled.");
  }
  await assertNumberLevel(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
    phoneNumberId: call.phone_number_id,
    need: "text",
  });
  const numbers = unwrap<{ number_e164: string }[]>(
    await db
      .from("phone_numbers")
      .select("number_e164")
      .eq("id", call.phone_number_id)
      .limit(1),
    "number lookup",
  );
  const businessNumber = numbers[0]?.number_e164;
  if (!businessNumber) {
    return errorResponse(c, "conflict", "This call can't be controlled.");
  }
  return { call, businessNumber };
}

/** A credentialed, active member with 'text' access to the number. */
async function eligibleTarget(
  db: ReturnType<typeof getDb>,
  companyId: string,
  phoneNumberId: string,
  targetUserId: string,
): Promise<{ sipUsername: string } | null> {
  // #480: one resolver. This used to read the rules and apply the #106
  // precedence here, with its own owner/admin override — a fourth copy of the
  // rule, deciding who a live call may be transferred to. `member_number_level`
  // already checks membership and deactivation, so the separate member read is
  // gone too.
  const [cred, level] = await Promise.all([
    db
      .from("member_telephony_credentials")
      .select("sip_username")
      .eq("company_id", companyId)
      .eq("user_id", targetUserId)
      .limit(1),
    db.rpc("member_number_level", {
      p_user_id: targetUserId,
      p_phone_number_id: phoneNumberId,
    }),
  ]);
  if (cred.error) throw new Error(`credential read failed: ${cred.error.message}`);
  if (level.error) {
    throw new Error(`number level read failed: ${level.error.message}`);
  }
  const sipUsername = cred.data?.[0]?.sip_username as string | undefined;
  if (!sipUsername) return null;
  return level.data === "text" ? { sipUsername } : null;
}

/** How far back a live (outcome-null) call can plausibly reach — mirrors the
 *  webhook's LINE_BUSY_WINDOW: an older outcome-null row is a crashed
 *  session, not a live call, and must not resurface in recovery UI. */
const LIVE_CALL_WINDOW_MS = 4 * 60 * 60 * 1000;

/**
 * GET /v1/calls/live/mine (#168 part D) — the caller's OWN currently-live
 * call sessions: answered by them (answered_by_user_id — inbound answers and
 * completed transfers both stamp it), not yet ended (outcome null), inside
 * the live window. This is the post-crash recovery listing: an app that died
 * mid-call relaunches, asks "was I on a call?", and gets the facts it needs
 * to surface the disconnection honestly (session id, peer, when it started).
 * Registered BEFORE the :sessionId routes so 'mine' never parses as a
 * session id. #106: a number hidden from the member never enumerates, even
 * for a call they answered before access changed.
 */
liveCallsRoutes.get("/calls/live/mine", requireCapability("conversations.read"), async (c) => {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  interface MineRow {
    call_session_id: string;
    caller_e164: string | null;
    caller_name: string | null;
    contact_id: string | null;
    conversation_id: string | null;
    phone_number_id: string | null;
    direction: string | null;
    started_at: string;
    answered_at: string | null;
  }
  const rows = unwrap<MineRow[]>(
    await db
      .from("calls")
      .select(
        "call_session_id,caller_e164,caller_name,contact_id,conversation_id,phone_number_id,direction,started_at,answered_at",
      )
      .eq("company_id", companyId)
      .eq("answered_by_user_id", c.get("userId"))
      .is("outcome", null)
      .not("answered_at", "is", null)
      .gte(
        "created_at",
        new Date(Date.now() - LIVE_CALL_WINDOW_MS).toISOString(),
      )
      .order("answered_at", { ascending: false })
      .limit(10),
    "live calls",
  );
  const access = await resolveNumberAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
  });
  const hidden = new Set(access.hiddenNumberIds);
  return c.json({
    calls: rows.filter(
      (row) => row.phone_number_id === null || !hidden.has(row.phone_number_id),
    ),
  });
});

/**
 * POST /v1/calls/live/decline-mine (#171 R1) — the ONE decline the client ever
 * calls. A foreground live-socket ring exposes NO session id to the SDK
 * (getTelnyxCallControlId is outbound-only), so the client can't name the
 * session it's declining; it just says "decline whatever is ringing ME". The
 * server finds the company's currently-ringing sessions (the DO mirrors machine
 * state → calls.state, so `state='ringing'` is the queryable truth — typically
 * 0-1 rows) and routes the EXISTING idempotent DO.decline(session, me) into
 * each.
 *
 * #581 — this is the one route that acts on sessions the caller never named, so
 * it needs BOTH halves of the boundary, and it shipped with neither:
 *   (1) #106, HERE: a session ringing on a number hidden from this member is
 *       dropped before its DO is ever asked. There was no per-number gate on
 *       this route at all.
 *   (2) the DO's per-session target check (`reduceDecline`): declined:false for
 *       a member the ring never reached. THIS docblock claimed that check
 *       existed; the reducer only guarded on state. It is what keeps a
 *       notes-only member — past (1), because 'note' is restricted but not
 *       hidden — out of a session they may never take.
 * Only declined:true sessions enter the body, so the reply lists exactly the
 * calls that were ringing the caller and nothing else.
 *
 * Registered BEFORE the :sessionId routes so 'decline-mine' never parses as a
 * session id. ALWAYS 200 (never a 409 for state). Crash-safe fan-out: a
 * per-session DO throw is logged and skipped, never sinking the batch or the
 * 200 (the DO journals its own state internally).
 */
liveCallsRoutes.post(
  "/calls/live/decline-mine",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const companyId = c.get("companyId");
    const userId = c.get("userId");

    const db = getDb(env);
    // The company's currently-ringing sessions. The DO mirror keeps
    // calls.state authoritative; bound to the newest 25 (there is realistically
    // never more than one ringing session, but the query stays bounded) and to
    // LIVE_CALL_WINDOW_MS like /calls/live/mine — a 'ringing' row older than the
    // window is a crashed session whose mirror never got its terminal write, and
    // waking its DO to be told so costs a round trip per decline forever.
    const rows = unwrap<
      { call_session_id: string; phone_number_id: string | null }[]
    >(
      await db
        .from("calls")
        .select("call_session_id,phone_number_id")
        .eq("company_id", companyId)
        .eq("state", "ringing")
        .is("outcome", null)
        .gte(
          "created_at",
          new Date(Date.now() - LIVE_CALL_WINDOW_MS).toISOString(),
        )
        .order("created_at", { ascending: false })
        .limit(25),
      "ringing sessions",
    );
    // #106 (#581): resolved once for the fan-out, not per session. Owners and
    // admins cost zero queries here.
    //
    // And not at all when nothing is ringing, which is the overwhelmingly common
    // case: a member tapping decline on a notification that has already been
    // answered elsewhere, or a stale one. There is nothing to hide a number from
    // when there are no sessions, so this was a database round trip bought on
    // every no-op decline in the product.
    const hidden = new Set<string>(
      rows.length === 0
        ? []
        : ((
            await resolveNumberAccess(db, {
              companyId,
              userId,
              role: c.get("role"),
            })
          ).hiddenNumberIds ?? []),
    );

    // Route the existing DO.decline into each; collect ONLY the sessions this
    // member was genuinely a target of (declined:true). We never enumerate the
    // company's other ringing sessions in the body — the per-session no-op keeps
    // those sessions out of the response.
    const sessions: { session_id: string; state: string }[] = [];
    for (const row of rows) {
      // A number hidden from this member is not theirs to decline OR to learn
      // about: skip before the DO is asked, so the session cannot surface as a
      // declined:true either. (A null number is un-ruled, so never hidden.)
      if (row.phone_number_id !== null && hidden.has(row.phone_number_id)) {
        continue;
      }
      const stub = callSessionStub(env, row.call_session_id);
      if (!stub) continue;
      try {
        const result = await stub.decline({
          sessionId: row.call_session_id,
          userId,
        });
        if (result.declined) {
          sessions.push({
            session_id: row.call_session_id,
            state: result.state,
          });
        }
      } catch (error) {
        // A DO RPC failure on ONE session must not sink the batch or the 200.
        // The DO journals its own in-flight state; here we log and move on.
        void reportHandledFailure(env, "call-decline-attempt", error, {
          ids: { callSessionId: row.call_session_id },
        });
      }
    }

    return c.json({ declined: sessions.length > 0, sessions });
  },
);

/**
 * D43 resolver: an INBOUND call is answered on a member RING leg whose Telnyx
 * session id differs from the customer inbound leg's session (the ring engine
 * Dials without link_to). The customer session — which every live-call op and
 * the calls row key on — is only known server-side, in call_member_legs. The
 * softphone calls this with its ring-leg call_control_id (telnyxIDs) once an
 * inbound call goes active, to learn the real session. Scoped to the caller's
 * company via the ledger row.
 */
liveCallsRoutes.get(
  "/calls/live/by-leg/:legCcid",
  requireCapability("conversations.read"),
  async (c) => {
    const db = getDb(getEnv(c.env));
    const rows = unwrap<{ call_session_id: string }[]>(
      await db
        .from("call_member_legs")
        .select("call_session_id")
        .eq("company_id", c.get("companyId"))
        .eq("call_control_id", c.req.param("legCcid"))
        // A member's leg is a 'ring' leg (inbound answer) OR a 'transfer' leg
        // (blind-transfer target) — both resolve to the customer session.
        .in("kind", ["ring", "transfer"])
        .limit(1),
      "member leg lookup",
    );
    const sessionId = rows[0]?.call_session_id;
    if (!sessionId) return errorResponse(c, "not_found", "No such call leg.");
    return c.json({ call_session_id: sessionId });
  },
);

/** What the call bar needs about a live call (notes link, transfer state). */
liveCallsRoutes.get(
  "/calls/live/:sessionId",
  requireCapability("conversations.read"),
  async (c) => {
    const db = getDb(getEnv(c.env));
    const gate = await requireLiveCall(c, db, c.req.param("sessionId"));
    if (gate instanceof Response) return gate;
    return c.json({
      conversation_id: gate.call.conversation_id,
      caller_e164: gate.call.caller_e164,
    });
  },
);

/**
 * GET /v1/calls/live/:sessionId/state (#170 §8.1) — the ONE state read,
 * ALWAYS 200 for an authorized request (no client ever infers state from a 4xx
 * again). Authorizes from the calls row (company + #106), then reads the DO
 * snapshot; if the DO returns null (a purged session whose machine is gone),
 * state is DERIVED from the row (§8.1 — degraded but strictly better than 4xx
 * inference).
 */
liveCallsRoutes.get(
  "/calls/live/:sessionId/state",
  requireCapability("conversations.read"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const companyId = c.get("companyId");

    interface StateRow {
      call_session_id: string;
      caller_e164: string | null;
      caller_name: string | null;
      conversation_id: string | null;
      phone_number_id: string | null;
      direction: string | null;
      started_at: string;
      answered_at: string | null;
      answered_by_user_id: string | null;
      outcome: string | null;
      company_id: string;
    }
    const rows = unwrap<StateRow[]>(
      await db
        .from("calls")
        .select(
          "call_session_id,caller_e164,caller_name,conversation_id,phone_number_id,direction,started_at,answered_at,answered_by_user_id,outcome,company_id",
        )
        .eq("call_session_id", sessionId)
        .limit(1),
      "state read",
    );
    const [row] = rows;
    if (!row || row.company_id !== companyId) {
      return errorResponse(c, "not_found", "No such call.");
    }
    // #106: a number hidden from this member never enumerates (404, not 403).
    if (row.phone_number_id) {
      const access = await resolveNumberAccess(db, {
        companyId,
        userId: c.get("userId"),
        role: c.get("role"),
      });
      if ((access.hiddenNumberIds ?? []).includes(row.phone_number_id)) {
        return errorResponse(c, "not_found", "No such call.");
      }
    }

    let state: CallState | null = null;
    let yourLeg: { call_control_id: string; status: string } | null = null;

    const stub = callSessionStub(env, sessionId);
    if (stub) {
      const snap: SessionSnapshot | null = await stub.snapshot(sessionId);
      if (snap) {
        ({ state } = snap);
        const mine = snap.legs.find((leg) => leg.user_id === c.get("userId"));
        if (mine) {
          yourLeg = { call_control_id: mine.call_control_id, status: mine.status };
        }
      }
    }
    state ??= deriveStateFromRow(row);

    return c.json({
      call_session_id: row.call_session_id,
      state,
      direction: row.direction,
      started_at: row.started_at,
      answered_at: row.answered_at,
      answered_by_user_id: row.answered_by_user_id,
      caller_e164: row.caller_e164,
      caller_name: row.caller_name,
      conversation_id: row.conversation_id,
      phone_number_id: row.phone_number_id,
      outcome: row.outcome,
      your_leg: yourLeg,
    });
  },
);

/**
 * Who can take this call: active credentialed members with 'text' access to
 * the call's number, minus the caller. `busy` = they hold a live answered
 * call right now (line-model presence — dialing them anyway is allowed, the
 * founder's crew decides; the flag keeps the picker honest).
 */
liveCallsRoutes.get(
  "/calls/live/:sessionId/targets",
  requireCapability("conversations.read"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const gate = await requireLiveCall(c, db, c.req.param("sessionId"));
    if (gate instanceof Response) return gate;
    const companyId = c.get("companyId");

    const [credentials, rules, liveCalls] = await Promise.all([
      db
        .from("member_telephony_credentials")
        .select("user_id,sip_username")
        .eq("company_id", companyId),
      // #480: the one resolver, asked backwards. It already excludes deactivated
      // members and returns each one's role, so the separate company_members
      // read this used to need is gone — one fewer query on the transfer picker.
      db.rpc("number_member_levels", {
        p_phone_number_id: gate.call.phone_number_id,
      }),
      db
        .from("calls")
        .select("answered_by_user_id")
        .eq("company_id", companyId)
        .is("outcome", null)
        .not("answered_by_user_id", "is", null)
        .gte(
          "created_at",
          new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
        ),
    ]);
    if (credentials.error || rules.error || liveCalls.error) {
      throw new Error("transfer target reads failed");
    }
    const busy = new Set(
      (liveCalls.data ?? []).map((r) => r.answered_by_user_id as string),
    );
    // #480: the levels come from the one resolver now.
    const levelByUser = new Map(
      ((rules.data ?? []) as { user_id: string; level: string }[]).map((row) => [
        row.user_id,
        row.level,
      ]),
    );

    const targets = (credentials.data ?? [])
      .filter((cred) => (cred.user_id as string) !== c.get("userId"))
      // A call may only be transferred to somebody with full use of the number:
      // a notes-only member reads the thread and does not speak to the customer.
      .filter((cred) => levelByUser.get(cred.user_id as string) === "text")
      .map((cred) => ({
        user_id: cred.user_id as string,
        busy: busy.has(cred.user_id as string),
      }));
    if (targets.length === 0) return c.json({ targets });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TRANSFER_PUSH_HINT_TIMEOUT_MS);
    try {
      const { data, error } = await db.rpc("api_transfer_target_push_users", {
        p_company_id: companyId,
        p_user_ids: targets.map((target) => target.user_id),
        p_allow_native: isFcmConfigured(env),
      }).abortSignal(controller.signal);
      if (error || !data) return c.json({ targets });
      const pushUsers = new Set((data as { user_id: string }[]).map((row) => row.user_id));
      return c.json({
        targets: targets.map((target) => ({
          ...target,
          has_push_channel: pushUsers.has(target.user_id),
        })),
      });
    } finally {
      clearTimeout(timer);
    }
  },
);

/** Blind transfer: dial the target and move the customer when the target answers. */
liveCallsRoutes.post(
  "/calls/live/:sessionId/transfer",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const body = await parseJsonBody(c, targetBodySchema);
    const gate = await requireLiveCall(c, db, sessionId);
    if (gate instanceof Response) return gate;
    const companyId = c.get("companyId");
    const senderUserId = c.get("userId");
    if (body.target_user_id === senderUserId) {
      return errorResponse(c, "conflict", "Choose a teammate to take the call.", { key: "apiRefusals.transferPickTeammate" });
    }

    const target = await eligibleTarget(
      db,
      companyId,
      gate.call.phone_number_id!,
      body.target_user_id,
    );
    if (!target) {
      return errorResponse(
        c,
        "conflict",
        "That teammate can't take calls on this number.",
        { key: "apiRefusals.transferTeammateCant" },
      );
    }

    // #170 §7.4: register the intent on the DO BEFORE issuing any Telnyx
    // command — T7's stand-down guard reads only this record, so the guard can
    // never miss an in-flight transfer. The DO returns the machine state; abort
    // (dial nothing) unless it is 'answered' (review R1-m3 — requireLiveCall
    // can pass and T5/T8 land before this call).
    const transferStub = callSessionStub(env, sessionId);
    const transferId = transferStub ? crypto.randomUUID() : undefined;
    if (transferStub) {
      const { state, registered, reason } = await transferStub.registerIntent({
        sessionId,
        kind: "transfer",
        targetUserId: body.target_user_id,
        transferId,
        senderUserId,
      });
      // #722: the shared machine says whether this member may transfer a call
      // in the state the machine is in now.
      const mayTransfer = stateMachines
        .allowedActions(stateMachines.callMachine, state, c.get("role"))
        .includes("transfer");
      if (!mayTransfer) {
        return errorResponse(c, "conflict", "The call just ended.", { key: "apiRefusals.callJustEnded" });
      }
      if (!registered) {
        if (reason === "leg_limit") {
          return errorResponse(c, "conflict", "This call has reached its transfer limit.", { key: "apiRefusals.transferLimit" });
        }
        return errorResponse(c, "conflict", "A transfer or consult is already running.", { key: "apiRefusals.transferRunning" });
      }
    }

    const issued = await issueTransfer(env, db, {
      companyId,
      customerCcid: gate.call.customer_call_control_id!,
      targetSipUsername: target.sipUsername,
      // Present the customer to the target (who they're about to talk to),
      // falling back to the business number for an anonymous caller.
      callerNumberForTarget: gate.call.caller_e164 ?? gate.businessNumber,
      direction: gate.call.direction === "outbound" ? "outbound" : "inbound",
      state: {
        sessionId,
        targetUserId: body.target_user_id,
        senderUserId,
        hops: 0,
        caller: gate.call.caller_e164,
        transferId,
      },
    }).catch(async (error: unknown) => {
      if (transferId) await transferStub?.clearIntent(transferId);
      throw error;
    });
    if (transferStub && transferId) {
      if (!issued) {
        await transferStub.endTransferAttempt({
          transferId,
          userId: body.target_user_id,
          waitForWake: true,
        });
      }
      await notifyTransferTarget(c, env, db, {
        companyId,
        userIds: [body.target_user_id],
        caller: gate.call.caller_e164,
        callSessionId: sessionId,
        transfer: { id: transferId, senderUserId },
      });
    } else if (!issued) {
      return errorResponse(c, "conflict", "The call just ended.", { key: "apiRefusals.callJustEnded" });
    }
    return c.json({ status: "transferring" }, 202);
  },
);

liveCallsRoutes.post(
  "/calls/live/:sessionId/transfer/ring-me",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const { transfer_id: transferId } = await parseJsonBody(c, transferRingMeBodySchema);
    const gate = await requireLiveCall(c, db, sessionId);
    if (gate instanceof Response) return gate;
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const stub = callSessionStub(env, sessionId);
    const target = stub && await eligibleTarget(db, companyId, gate.call.phone_number_id!, userId);
    if (!target || !stub) {
      return c.json({ ok: true, rang: false, state: "answered", reason: "not_ringing" });
    }
    const reserved = await stub.reserveTransferWake({ transferId, userId });
    if ("reason" in reserved) {
      return c.json({ ok: true, rang: false, state: reserved.state, reason: reserved.reason });
    }
    const { wakeId, senderUserId } = reserved;
    const consult = reserved.kind === "consult"
      ? { sessionId, userId, role: "t" as const, consultId: transferId, wakeId }
      : null;
    let rang = false;
    try {
      if (consult) {
        await registerConsultLegs(db, companyId, [consult]);
        rang = Boolean(await dialConsultLeg(env, db, {
          sipUsername: target.sipUsername, businessNumber: gate.businessNumber, state: consult,
        }));
      } else {
        rang = await issueTransfer(env, db, {
          companyId,
          customerCcid: gate.call.customer_call_control_id!,
          targetSipUsername: target.sipUsername,
          callerNumberForTarget: gate.call.caller_e164 ?? gate.businessNumber,
          direction: gate.call.direction === "outbound" ? "outbound" : "inbound",
          state: {
            sessionId,
            targetUserId: userId,
            senderUserId,
            hops: 0,
            caller: gate.call.caller_e164,
            transferId,
            wakeId,
          },
        });
      }
    } finally {
      if (!rang) {
        await stub.endTransferAttempt({ transferId, wakeId, userId, waitForWake: false });
        if (consult) await closePendingConsultLeg(db, consult);
      }
    }
    return c.json({ ok: true, rang, state: reserved.state, ...(rang ? {} : { reason: "dial_failed" }) });
  },
);

/**
 * Start an announce consult: dial BOTH members' browsers on the Call-Control
 * app (ledgered kind='consult'); the webhook bridges them when both answer.
 * The customer stays exactly where they are (the sender client-holds them).
 */
liveCallsRoutes.post(
  "/calls/live/:sessionId/consult",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const body = await parseJsonBody(c, targetBodySchema);
    const gate = await requireLiveCall(c, db, sessionId);
    if (gate instanceof Response) return gate;
    const companyId = c.get("companyId");
    const senderUserId = c.get("userId");
    const consultStub = callSessionStub(env, sessionId);

    if (!consultStub && (await consultLegs(db, sessionId)).some((leg) => leg.state !== "failed")) {
      return errorResponse(
        c,
        "conflict",
        "A consult for this call is already running.",
        { key: "apiRefusals.transferRunning" },
      );
    }

    if (body.target_user_id === senderUserId) {
      return errorResponse(c, "conflict", "Choose a teammate to consult with.", { key: "apiRefusals.consultPickTeammate" });
    }

    const [target, sender] = await Promise.all([
      eligibleTarget(
        db,
        companyId,
        gate.call.phone_number_id!,
        body.target_user_id,
      ),
      eligibleTarget(
        db,
        companyId,
        gate.call.phone_number_id!,
        senderUserId,
      ),
    ]);
    if (!target) {
      return errorResponse(
        c,
        "conflict",
        "That teammate can't take calls on this number.",
        { key: "apiRefusals.transferTeammateCant" },
      );
    }
    if (!sender) {
      return errorResponse(c, "conflict", "Your softphone isn't registered.");
    }

    // #170 §7.4: intent BEFORE any Telnyx command (the consult route dials BOTH
    // legs; T7 must observe the intent already registered). Abort unless the
    // machine is still 'answered'.
    const consultId = crypto.randomUUID();
    if (consultStub) {
      const { state, registered, reason } = await consultStub.registerIntent({
        sessionId,
        kind: "consult",
        targetUserId: body.target_user_id,
        transferId: consultId,
        senderUserId,
      });
      if (state !== "answered") {
        return errorResponse(c, "conflict", "The call just ended.", { key: "apiRefusals.callJustEnded" });
      }
      if (!registered) {
        if (reason === "leg_limit") return errorResponse(c, "conflict", "This call has reached its transfer limit.", { key: "apiRefusals.transferLimit" });
        return errorResponse(c, "conflict", "A transfer or consult is already running.", { key: "apiRefusals.transferRunning" });
      }
    }

    const senderLeg = { sessionId, consultId, userId: senderUserId, role: "s" as const };
    const targetLeg = { sessionId, consultId, userId: body.target_user_id, role: "t" as const };
    let senderCcid: string | null = null;
    let targetCcid: string | null = null;
    const closeSetup = async () => {
      if (consultStub) await consultStub.clearIntent(consultId);
      else if (senderCcid) await hangupLiveLeg(env, senderCcid);
      await Promise.all([closePendingConsultLeg(db, senderLeg), closePendingConsultLeg(db, targetLeg)]);
    };
    try {
      // The sender may answer before Telnyx returns the dial response.
      await registerConsultLegs(db, companyId, [senderLeg, targetLeg]);
      senderCcid = await dialConsultLeg(env, db, {
        sipUsername: sender.sipUsername, businessNumber: gate.businessNumber, state: senderLeg,
      });
      if (senderCcid) {
        targetCcid = await dialConsultLeg(env, db, {
          sipUsername: target.sipUsername, businessNumber: gate.businessNumber, state: targetLeg,
        });
      }
    } catch (error) {
      await closeSetup();
      throw error;
    }
    if (!senderCcid || (!targetCcid && !consultStub)) {
      await closeSetup();
      return errorResponse(c, "conflict", "Couldn't start the consult.", { key: "apiRefusals.consultFailed" });
    }
    if (consultStub) {
      if (!targetCcid) {
        const ended = await consultStub.endTransferAttempt({
          transferId: consultId, userId: targetLeg.userId, waitForWake: true,
        });
        await closePendingConsultLeg(db, targetLeg);
        if (ended !== "waiting") return errorResponse(c, "conflict", "The consult just ended.");
      }
      await notifyTransferTarget(c, env, db, {
        companyId,
        userIds: [targetLeg.userId],
        caller: gate.call.caller_e164,
        callSessionId: sessionId,
        transfer: { id: consultId, senderUserId },
      });
    }
    return c.json({ status: "consulting" }, 202);
  },
);

/**
 * Complete the announce transfer: bridge-STEAL the customer leg onto the
 * target's answered consult leg, hang up the sender's consult leg, stamp the
 * new owner, drop the journey line. The sender's client releases its held
 * customer call when its remote leg vanishes.
 */
liveCallsRoutes.post(
  "/calls/live/:sessionId/consult/complete",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const gate = await requireLiveCall(c, db, sessionId);
    if (gate instanceof Response) return gate;

    const legs = await consultLegs(db, sessionId);
    const targetLeg = legs.find(
      (leg) => leg.state === "answered" && leg.user_id !== c.get("userId"),
    );
    const senderLeg = legs.find(
      (leg) => leg.state === "answered" && leg.user_id === c.get("userId"),
    );
    // The caller must hold an ANSWERED consult leg of their own. This is a
    // MECHANIC, not an authorization boundary: completing hangs up "the
    // sender's leg", so there has to be one, and announcing a customer you
    // haven't spoken to yet is not a hand-off.
    //
    // #581: this used to claim a non-participant "must not bridge the customer
    // onto an arbitrary leg". False — POST /consult is open to the same
    // 'text'-access crew, so anyone who could satisfy this guard could first
    // start their own consult and become its sender. Nothing here narrows the
    // actor set and nothing should (see the crew-shared decision in the file
    // docblock); the sentence was deleted rather than made true, because a
    // boundary that exists only in a comment is the one a reader stops
    // checking for.
    if (!senderLeg) {
      return errorResponse(
        c,
        "conflict",
        "You're not on this consult.",
      );
    }
    if (!targetLeg) {
      return errorResponse(
        c,
        "conflict",
        "The consult isn't connected yet.",
        { key: "apiRefusals.consultNotConnected" },
      );
    }

    const completeStub = callSessionStub(env, sessionId);
    const completion = await completeStub?.completeConsult({
      userId: c.get("userId"), senderCcid: senderLeg.call_control_id, targetCcid: targetLeg.call_control_id,
    }) ?? "legacy";
    if (completion === "unavailable") {
      return errorResponse(c, "conflict", "The consult isn't connected yet.", { key: "apiRefusals.consultNotConnected" });
    }

    if (completion === "legacy") {
      // An older consult guards the customer with the owner stamp during bridge replacement.
      const { error: ownerError } = await db.from("calls")
        .update({ answered_by_user_id: targetLeg.user_id }).eq("call_session_id", sessionId);
      if (ownerError) throw new Error(`transfer stamp failed: ${ownerError.message}`);
      await completeStub?.setOwner({ sessionId, userId: targetLeg.user_id });
      await completeStub?.clearIntent();
      try {
        await telnyxRequest(env, {
          method: "POST",
          path: `/v2/calls/${targetLeg.call_control_id}/actions/bridge`,
          body: { call_control_id: gate.call.customer_call_control_id },
        });
      } catch (error) {
        await db.from("calls").update({ answered_by_user_id: c.get("userId") })
          .eq("call_session_id", sessionId);
        await completeStub?.setOwner({ sessionId, userId: c.get("userId") });
        throw error;
      }
    }

    // The legacy hangup handler reaps siblings if the sender leg is still ledgered.
    const { error: clearError } = await db
      .from("call_member_legs")
      .delete()
      .eq("call_session_id", sessionId)
      .eq("kind", "consult")
      .in("call_control_id", [senderLeg.call_control_id, targetLeg.call_control_id]);
    if (clearError) {
      throw new Error(`consult ledger clear failed: ${clearError.message}`);
    }
    if (completion === "legacy") {
      try {
        await telnyxRequest(env, {
          method: "POST",
          path: `/v2/calls/${senderLeg.call_control_id}/actions/hangup`,
          body: {},
        });
      } catch {
        /* already gone */
      }
    }

    if (gate.call.conversation_id) {
      await insertJourneyEvent(db, {
        companyId: c.get("companyId"),
        conversationId: gate.call.conversation_id,
        callSessionId: sessionId,
        kind: "transferred",
        fromUserId: c.get("userId"),
        toUserId: targetLeg.user_id,
      });
    }
    return c.json({ status: "transferred" });
  },
);

/** Tear the consult down (both legs; the customer call is untouched). */
liveCallsRoutes.post(
  "/calls/live/:sessionId/consult/cancel",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const gate = await requireLiveCall(c, db, sessionId);
    if (gate instanceof Response) return gate;

    const stub = callSessionStub(env, sessionId);
    if (await stub?.cancelConsult()) return c.json({ status: "cancelled" });

    const legs = await consultLegs(db, sessionId);
    for (const leg of legs) {
      if (leg.state === "failed" || leg.call_control_id.startsWith("consult:")) continue;
      try {
        await telnyxRequest(env, {
          method: "POST",
          path: `/v2/calls/${leg.call_control_id}/actions/hangup`,
          body: {},
        });
      } catch {
        /* already gone */
      }
    }
    // #170 §7.4: clear the consult intent (also re-runs T7's stood-down check).
    if (stub) await stub.clearIntent();
    return c.json({ status: "cancelled" });
  },
);

/**
 * POST /v1/calls/live/:sessionId/ring-me (#135 push-to-wake) — a member who just
 * opened the app from an incoming-call push asks to be (re-)rung for a call that
 * is STILL ringing (the customer is on the line, no one has answered). Dials
 * their now-awake browser so the ringing call surfaces and they can answer it.
 * Unlike the other live-call ops this accepts a NOT-yet-answered call (that's the
 * whole point) — but is otherwise gated identically: live, company-scoped, #106
 * 'text' access to the number.
 */
liveCallsRoutes.post(
  "/calls/live/:sessionId/ring-me",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const body = await parseOptionalJsonBody(c, ringMeBodySchema);
    const noLocalLeg = body.no_local_leg === true;

    const call = await liveCallBySession(db, sessionId);
    if (!call || call.company_id !== companyId) {
      return errorResponse(c, "not_found", "No such call.");
    }
    // ring-me is INBOUND push-to-wake only. A still-ringing OUTBOUND call would
    // otherwise let any text-level member fire a spurious billable dial onto a
    // teammate's live outbound line and, on a race, bridge-steal it (#139).
    // This is a property of the REQUEST, not session state → 409 (§8.3).
    if (call.direction !== "inbound") {
      return errorResponse(c, "conflict", "This call can't be rung.");
    }
    if (!call.phone_number_id) {
      return errorResponse(c, "conflict", "This call can't be rung.");
    }
    // #106: a number hidden from this member 404s (never enumerates).
    await assertNumberLevel(db, {
      companyId,
      userId,
      role: c.get("role"),
      phoneNumberId: call.phone_number_id,
      need: "text",
    });

    const target = await eligibleTarget(db, companyId, call.phone_number_id, userId);
    if (!target) {
      // Requester ineligibility is a REQUEST property → 409 (§8.3).
      return errorResponse(c, "conflict", "Your device can't take calls yet.", { key: "apiRefusals.deviceCantTakeCalls" });
    }

    // The DO owns sequencing/state. The #168 ledger 409 gate is GONE — the DO's
    // state guard replaces it with a truthful 200 body (§6). ring-me NEVER
    // cancels a leg; the DO decides rang/reason. The DO binding is a deployment
    // invariant (§2.1); if it is somehow absent we cannot ring, so degrade to an
    // honest row-derived no-op (there is no legacy ring-engine fallback).
    const stub = callSessionStub(env, sessionId);
    if (!stub) {
      return c.json({
        ok: true,
        rang: false,
        state: deriveStateFromRow(call) ?? "ringing",
        reason: "not_ringing",
      });
    }
    const result = await stub.ringMe({
      sessionId,
      userId,
      sipUsername: target.sipUsername,
      noLocalLeg,
    });
    return c.json({
      ok: true,
      rang: result.rang,
      state: result.state,
      ...(result.reason ? { reason: result.reason } : {}),
    });
  },
);

/**
 * POST /v1/calls/live/:sessionId/decline (#171) — a member explicitly DECLINES
 * an inbound ring. This is a first-class SERVER signal, NOT a leg hangup: the
 * DO removes the member from the avenue/audience set, cancels their ring legs,
 * and re-runs the T3 exhaustion ladder — single-member decline → voicemail
 * immediately (the decliner's still-push-capable device no longer holds the
 * ring open); multi-member → the caller keeps ringing the others.
 *
 * Gated like ring-me: Bearer + member, company-scoped, inbound-only, #106
 * 'text' access to the number. It does NOT require a telephony credential
 * (unlike ring-me, which is about to DIAL the requester) — a push-only member
 * who was woken must be able to decline and drop themselves from the audience.
 *
 * Idempotent + ALWAYS 200 (never a 409 for state): a decline for an
 * already-resolved/ended session is a `{declined:false, reason}` no-op body.
 */
liveCallsRoutes.post(
  "/calls/live/:sessionId/decline",
  requireCapability("conversations.send"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const sessionId = c.req.param("sessionId");
    const companyId = c.get("companyId");
    const userId = c.get("userId");

    const call = await liveCallBySession(db, sessionId);
    if (!call || call.company_id !== companyId) {
      return errorResponse(c, "not_found", "No such call.");
    }
    // Decline is INBOUND-only (mirrors ring-me's #139 gate): only an inbound
    // ring is presented to a member to decline. A property of the REQUEST → 409.
    if (call.direction !== "inbound") {
      return errorResponse(c, "conflict", "This call can't be declined.");
    }
    if (!call.phone_number_id) {
      return errorResponse(c, "conflict", "This call can't be declined.");
    }
    // #106: a number hidden from this member 404s (never enumerates).
    await assertNumberLevel(db, {
      companyId,
      userId,
      role: c.get("role"),
      phoneNumberId: call.phone_number_id,
      need: "text",
    });

    // The DO owns the decline signal + the avenue ladder. Always-200 body. The
    // DO binding is a deployment invariant (§2.1); if it is somehow absent the
    // request can't be adjudicated, so fall back to an honest row-derived no-op.
    const stub = callSessionStub(env, sessionId);
    if (!stub) {
      return c.json({
        declined: false,
        state: deriveStateFromRow(call) ?? "ended_missed",
        reason: "not_ringing",
      });
    }
    const result = await stub.decline({ sessionId, userId });
    return c.json({
      declined: result.declined,
      state: result.state,
      ...(result.reason ? { reason: result.reason } : {}),
    });
  },
);
