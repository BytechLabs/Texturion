import type { SupabaseClient } from "@supabase/supabase-js";

import { recordAudit } from "../audit/log";
import type { Env } from "../env";
import { opsNotice, reportHandledFailure } from "../observability/capture";
import { revokeMemberTelephonyCredential, UNREGISTERED_CALL_ACTION } from "../routes/webrtc";
import { isEndedCall, TelnyxApiError, telnyxRequest } from "../telnyx/client";

const HANGUP_ATTEMPTS = 3;

export interface UnauthorizedLeg {
  call_control_id?: string;
  connection_id?: string;
  from?: string;
  from_sip_uri?: string;
  to?: string;
}

async function hangUp(env: Env, callControlId: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await telnyxRequest(env, {
        method: "POST",
        path: `/v2/calls/${callControlId}/actions/hangup`,
        body: {},
      });
      return;
    } catch (error) {
      if (isEndedCall(error)) return;
      if (error instanceof TelnyxApiError && error.status < 500) {
        // Asking again would get the same answer.
        void reportHandledFailure(env, "outbound-leg-reject-hangup", error, {
          ids: { callControlId },
        });
        return;
      }
      if (attempt >= HANGUP_ATTEMPTS) throw error;
    }
  }
}

/**
 * The SIP usernames the carrier says the leg came from. sip_headers,
 * custom_headers and client_state are left out: the caller writes those.
 */
function callerUsernames(leg: UnauthorizedLeg): string[] {
  const sources = [leg.from, leg.from_sip_uri];
  const names = sources.flatMap((source) => {
    const name = /^(?:.*?sips?:)?([A-Za-z0-9_.-]+)(?:@|$)/.exec(source ?? "")?.[1];
    return name && !/^\d+$/.test(name) ? [name] : [];
  });
  return [...new Set(names)];
}

async function findMember(
  db: SupabaseClient,
  leg: UnauthorizedLeg,
): Promise<{ companyId: string; userId: string } | null> {
  const usernames = callerUsernames(leg);
  if (usernames.length === 0) return null;
  const { data, error } = await db
    .from("member_telephony_credentials")
    .select("company_id,user_id")
    .in("sip_username", usernames)
    .limit(2);
  if (error) throw new Error(`credential lookup failed: ${error.message}`);
  const rows = (data ?? []) as { company_id: string; user_id: string }[];
  // Two members would mean the leg names more than its caller: blame neither.
  return rows.length === 1
    ? { companyId: rows[0].company_id, userId: rows[0].user_id }
    : null;
}

/**
 * End a call the server never placed. When it came from a member's softphone
 * sign-in, record it against them, tell the team and take the sign-in away.
 * Throws when the carrier could not be reached, so the event is delivered again.
 */
export async function endUnauthorizedLeg(
  env: Env,
  db: SupabaseClient,
  leg: UnauthorizedLeg,
): Promise<void> {
  if (!leg.call_control_id) return;
  const ended = hangUp(env, leg.call_control_id)
    .then(() => null)
    .catch((error: unknown) => ({ error }));
  // A leg on the voice connection is one the server dialed and then refused.
  if (leg.connection_id !== env.TELNYX_VOICE_CONNECTION_ID) {
    try {
      await holdMemberToAccount(env, db, leg);
    } catch (error) {
      void reportHandledFailure(env, "unregistered-call-record", error, {
        ids: { callControlId: leg.call_control_id },
      });
    }
  }
  const failure = await ended;
  if (failure) throw failure.error;
}

async function holdMemberToAccount(
  env: Env,
  db: SupabaseClient,
  leg: UnauthorizedLeg,
): Promise<void> {
  const member = await findMember(db, leg);
  await opsNotice(env, {
    key: "unregistered-softphone-call",
    level: "error",
    summary: "A call was placed from a calling sign-in without going through Loonext",
    detail: member
      ? `Workspace ${member.companyId}, member ${member.userId}. The call was ended and the sign-in removed.`
      : `Call ${leg.call_control_id} was ended. The carrier's event did not say which sign-in placed it.`,
    action: member
      ? "Review the member's activity log and today's calls."
      : "Find the call in the carrier portal by its id and remove the credential that placed it.",
  });
  if (!member) return;
  await recordAudit(db, {
    companyId: member.companyId,
    actorUserId: member.userId,
    action: UNREGISTERED_CALL_ACTION,
    targetType: "call",
    targetId: null,
    after: { to: leg.to ?? null },
  });
  await revokeMemberTelephonyCredential(env, member.companyId, member.userId);
}
