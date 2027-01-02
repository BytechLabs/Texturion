/**
 * D43 (#135) phase 1 — the browser softphone's identity plumbing.
 *
 *   POST /v1/webrtc/token   M — mint a short-lived login token for the
 *   member's Telnyx telephony credential (find-or-create, one durable
 *   credential per membership on the shared TELNYX_WEBRTC_CONNECTION_ID;
 *   stable sip_username = the member's future inbound ring target). The
 *   token is a Telnyx-issued JWT valid ≤24h; the web client logs the
 *   @telnyx/webrtc SDK in with it and re-requests on expiry. Gates: active
 *   membership + LIVE subscription (calling is included on every plan, D42,
 *   but a canceled workspace must not register softphones). Rate-limited
 *   per member (token minting is free but unbounded minting is abuse
 *   surface).
 *
 * Revocation: deleting the Telnyx credential kills the member's voice
 * access immediately — the team deactivation path calls
 * {@link revokeMemberTelephonyCredential}.
 */
import { callsStillComeIn } from "@loonext/shared";
import { Hono } from "hono";

import { requireCapability } from "../auth/company";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from '../env';
import type { Env } from '../env';
import { isKilled } from "../flags/evaluate";
import { errorResponse } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { TELNYX_TIMEOUT_MS, TelnyxApiError, telnyxRequest, telnyxUrl } from "../telnyx/client";
import { unwrap } from "./core/http";

const RETRYABLE_TOKEN_STATUSES = new Set([502, 503, 504]);

interface CredentialRow {
  telnyx_credential_id: string;
  sip_username: string;
}

export const UNREGISTERED_CALL_ACTION = "call.unregistered_placed";
/** This many in a day and the member gets no new calling sign-in. */
const UNREGISTERED_CALLS_PER_DAY = 3;

/** True when this member has had too many of these calls ended in the last day. */
async function callingSignInPaused(
  db: SupabaseClient,
  companyId: string,
  userId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from("audit_log")
    .select("id")
    .eq("company_id", companyId)
    .eq("actor_user_id", userId)
    .eq("action", UNREGISTERED_CALL_ACTION)
    .gte("occurred_at", new Date(Date.now() - 24 * 60 * 60_000).toISOString())
    .limit(UNREGISTERED_CALLS_PER_DAY);
  if (error) throw new Error(`calling sign-in check failed: ${error.message}`);
  return (data ?? []).length >= UNREGISTERED_CALLS_PER_DAY;
}

export const webrtcRoutes = new Hono<AppEnv>();

webrtcRoutes.post("/webrtc/token", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  if (!env.TELNYX_WEBRTC_CONNECTION_ID) {
    return errorResponse(
      c,
      "conflict",
      "Browser calling isn't configured in this environment.",
    );
  }
  const db = getDb(env);
  const companyId = c.get("companyId");
  const userId = c.get("userId");

  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({
      key: `webrtc-token:${companyId}:${userId}`,
    });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "Too many token requests. Wait a minute and try again.",
      );
    }
  }

  const [killed, companiesRes, credentialRes, signInPaused] = await Promise.all([
    // #283: the calls kill switch. Refusing the TOKEN is the right choke point:
    // it stops new calls from being placed or accepted, and touches nothing
    // about a call already in progress. The customer on the other end of a live
    // call did nothing wrong, and hanging up on them to contain OUR incident
    // would be its own outage.
    isKilled(env, "kill:calls", companyId, db),
    // Live subscription only: a canceled workspace must not keep registered
    // softphones (mirrors the POST /v1/calls gate).
    db
      .from("companies")
      .select("subscription_status")
      .eq("id", companyId)
      .limit(1),
    // The member's durable credential, if one was minted before.
    db
      .from("member_telephony_credentials")
      .select("telnyx_credential_id,sip_username")
      .eq("company_id", companyId)
      .eq("user_id", userId)
      .limit(1),
    callingSignInPaused(db, companyId, userId),
  ]);
  // Checked before unwrapping, so a failed read cannot turn the switch's 503 into a 500.
  if (killed) {
    return errorResponse(
      c,
      "service_unavailable",
      "Calling is paused while we fix a problem. Texting still works.",
      { key: "apiRefusals.callingPausedByUs" },
    );
  }

  const companies = unwrap<{ subscription_status: string }[]>(
    companiesRes,
    "company lookup",
  );
  // The phone signs in to be rung. Placing a call has its own check, in calls.ts.
  if (!callsStillComeIn(companies[0]?.subscription_status)) {
    return errorResponse(
      c,
      "subscription_inactive",
      "Your subscription isn't active.",
    );
  }

  if (signInPaused) {
    return errorResponse(
      c,
      "rate_limited",
      "Calling is off for you for now, because calls were placed from outside Loonext. Try again tomorrow, or contact support.",
      { key: "apiRefusals.callingSignInPaused" },
    );
  }

  // Find-or-create the member's durable credential. The upsert is
  // ignoreDuplicates so a concurrent first-token race converges on ONE
  // credential row (the loser's freshly-minted Telnyx credential is deleted
  // best-effort — orphaned credentials cost nothing but hygiene matters).
  const existing = unwrap<CredentialRow[]>(credentialRes, "credential lookup");
  let [credential] = existing;

  if (!credential) {
    const created = await telnyxRequest<{
      data?: { id?: string; sip_username?: string };
    }>(env, {
      method: "POST",
      path: "/v2/telephony_credentials",
      body: {
        connection_id: env.TELNYX_WEBRTC_CONNECTION_ID,
        name: `${companyId}:${userId}`,
        tag: companyId,
      },
    });
    const telnyxId = created.data?.id;
    const sipUsername = created.data?.sip_username;
    if (!telnyxId || !sipUsername) {
      throw new Error("telephony credential create returned no id/username");
    }

    const inserted = unwrap<CredentialRow[]>(
      await db
        .from("member_telephony_credentials")
        .upsert(
          {
            company_id: companyId,
            user_id: userId,
            telnyx_credential_id: telnyxId,
            sip_username: sipUsername,
          },
          { onConflict: "company_id,user_id", ignoreDuplicates: true },
        )
        .select("telnyx_credential_id,sip_username"),
      "credential insert",
    );
    if (inserted.length > 0) {
      ([credential] = inserted);
    } else {
      // Lost the race — another request created the row first. Use theirs,
      // delete ours (best-effort).
      const winner = unwrap<CredentialRow[]>(
        await db
          .from("member_telephony_credentials")
          .select("telnyx_credential_id,sip_username")
          .eq("company_id", companyId)
          .eq("user_id", userId)
          .limit(1),
        "credential re-read",
      );
      ([credential] = winner);
      try {
        await telnyxRequest(env, {
          method: "DELETE",
          path: `/v2/telephony_credentials/${telnyxId}`,
        });
      } catch (error) {
        if (!(error instanceof TelnyxApiError && error.status === 404)) {
          void reportHandledFailure(env, "orphan-telephony-credential-cleanup", error, {
            ids: { companyId, credentialId: telnyxId },
          });
        }
      }
      if (!credential) {
        throw new Error("credential race left no row");
      }
    }
  }

  // Telnyx returns the JWT as raw text (201 text/plain) — not JSON, so this
  // one call bypasses telnyxRequest's JSON parsing.
  const tokenUrl = telnyxUrl(env, `/v2/telephony_credentials/${credential.telnyx_credential_id}/token`);
  const signal = AbortSignal.timeout(TELNYX_TIMEOUT_MS);
  const requestToken = () => fetch(tokenUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}` },
    signal,
  });
  let tokenResponse = await requestToken();
  if (RETRYABLE_TOKEN_STATUSES.has(tokenResponse.status)) tokenResponse = await requestToken();
  if (!tokenResponse.ok) {
    throw new Error(
      `telephony credential token mint failed: ${tokenResponse.status}`,
    );
  }
  const token = (await tokenResponse.text()).trim();

  return c.json({
    token,
    sip_username: credential.sip_username,
    // Telnyx JWTs live ≤24h (bounded by the credential); the client
    // re-requests on SDK auth failure rather than tracking this exactly.
    expires_in_hours: 24,
  });
});

/**
 * Revoke a deactivated member's softphone access: delete the Telnyx
 * credential (kills registrations + tokens immediately) and the row.
 * Best-effort — deactivation must never fail on Telnyx weather; an orphaned
 * credential can be re-deleted by hand and costs nothing meanwhile.
 */
export async function revokeMemberTelephonyCredential(
  env: Env,
  companyId: string,
  userId: string,
): Promise<void> {
  const db = getDb(env);
  const rows = unwrap<{ telnyx_credential_id: string }[]>(
    await db
      .from("member_telephony_credentials")
      .select("telnyx_credential_id")
      .eq("company_id", companyId)
      .eq("user_id", userId)
      .limit(1),
    "credential lookup",
  );
  const credentialId = rows[0]?.telnyx_credential_id;
  if (!credentialId) return;
  try {
    await telnyxRequest(env, {
      method: "DELETE",
      path: `/v2/telephony_credentials/${credentialId}`,
    });
  } catch (error_) {
    if (!(error_ instanceof TelnyxApiError && error_.status === 404)) {
      void reportHandledFailure(env, "revoke-telephony-credential", error_, {
        ids: { companyId, credentialId },
      });
    }
  }
  const { error } = await db
    .from("member_telephony_credentials")
    .delete()
    .eq("company_id", companyId)
    .eq("user_id", userId);
  if (error) {
    throw new Error(`credential row delete failed: ${error.message}`);
  }
}
