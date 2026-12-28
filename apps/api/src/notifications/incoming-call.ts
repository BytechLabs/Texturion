/**
 * Push-to-wake (#135): alert every ringing member on their PHONE the moment an
 * inbound call arrives, so a mobile browser tab that's been suspended (and so
 * can't render the in-app ring) still surfaces the call. High urgency + a short
 * TTL — the call is only live for the ring window, so a late-delivered push is
 * noise, not a ring.
 *
 * Best-effort by contract: a push failure (dead subscription, push-service
 * weather) must NEVER disturb the ring / voicemail path, so this never throws.
 * Dead subscriptions (404/410) are pruned opportunistically. Every non-OK
 * outcome and every prune is reported to PostHog (host + status only) so a
 * wake outage is diagnosable (#142). Members who disabled push in settings are
 * skipped, matching the missed-call / inbound-message paths (#146).
 *
 * Calls v3 (#170 §5.5/§7.3, owned contract change): returns a per-user
 * delivery report so the CallSessionDO can prune provably-dead channels from
 * the ring audience. `unreachableUserIds` = requested members who, after this
 * fan-out, can no longer be woken: pref-disabled, or holding zero channels, or
 * every channel came back HARD-dead (gone). A member with even one channel
 * that merely soft-failed (transient) stays reachable — the ladder holds
 * ringback for them (§5.5: only provably-dead channels prune).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { deadline } from "../http/deadline";
import { captureException, workerEnv } from "../observability/capture";

import { CALL_PUSH_COPY, loadCallPushCopySettings } from "./call-push-copy";
import { newestPerUser } from "./deliver";
import { isFcmConfigured, sendFcm } from "./fcm";
import { claimHighPriority } from "./high-priority";
import { recordPushAttempts, timedPush } from './push-attempts';
import type { PushAttempt } from './push-attempts';
import { sendWebPush } from "./webpush";

/** Per-recipient device bound (#267): never a single ceiling across the crew. */
const MAX_TARGETS_PER_USER = 10;
const SENDER_NAME_TIMEOUT_MS = 750;

interface SubscriptionRow {
  id: string;
  user_id: string;
  locale: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface DeviceTokenRow {
  id: string;
  user_id: string;
  locale: string | null;
  platform: "android" | "ios";
  token: string;
}

interface IncomingCallPush {
  companyId: string;
  userIds: string[];
  caller: string | null;
  /** The contact's name, else the network's. */
  callerName?: string | null;
  callSessionId: string;
  transfer?: { id: string; senderUserId: string };
}

/**
 * How long a ringing-call push is worth delivering. Calls v3 (#170 §9.2): 45s,
 * up from 30 — it must OUTLIVE the 45s ring window, never undercut it.
 */
const CALL_PUSH_TTL_SECS = 45;

/**
 * Calls v3 (#170 §5.5): the per-user delivery report the DO prunes on. A user
 * is unreachable when every channel they hold is provably dead (or they hold
 * none / are pref-disabled) — the ladder then reaches voicemail seconds after
 * RING-START instead of holding 45s of ringback to a provably-empty room.
 */
export interface IncomingCallPushReport {
  unreachableUserIds: string[];
}

/** Mutable per-user channel accounting for the report. */
interface UserChannels {
  total: number;
  gone: number;
  liveOrSoft: number;
}

function bump(
  map: Map<string, UserChannels>,
  userId: string,
  field: "gone" | "liveOrSoft",
): void {
  const entry = map.get(userId) ?? { total: 0, gone: 0, liveOrSoft: 0 };
  entry.total += 1;
  entry[field] += 1;
  map.set(userId, entry);
}

/**
 * #142's actual outage signal, rescoped: a prune is routine lifecycle
 * (reinstall/rotation) and only LOGS — but a prune that leaves the member
 * with ZERO push channels means calls can no longer wake any of their devices,
 * and THAT earns an error report. Best-effort: an error here must never touch
 * the live ring.
 */
async function warnIfUnreachable(
  db: SupabaseClient,
  userId: string,
): Promise<void> {
  try {
    const [subs, tokens] = await Promise.all([
      db.from("push_subscriptions").select("id").eq("user_id", userId).limit(1),
      db.from("device_push_tokens").select("id").eq("user_id", userId).limit(1),
    ]);
    if (subs.error || tokens.error) return;
    if ((subs.data ?? []).length === 0 && (tokens.data ?? []).length === 0) {
      void captureException(
        workerEnv(),
        `incoming-call push: member ${userId} now has NO push channels — ring-when-closed is dead for them until a device re-registers`,
        { source: "api", level: "warning" },
      );
    }
  } catch {
    // Counting is diagnostics — never let it interfere with the ring.
  }
}

/** Host only — the full endpoint carries a per-device push token we must never
 *  log or send to PostHog. */
function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "unknown";
  }
}

async function transferSenderName(db: SupabaseClient, senderUserId: string): Promise<string | null> {
  const limit = deadline(SENDER_NAME_TIMEOUT_MS);
  try {
    const { data } = await db.from("profiles").select("display_name")
      .eq("user_id", senderUserId).limit(1).abortSignal(limit.signal);
    return data?.[0]?.display_name?.trim() || null;
  } catch {
    return null;
  } finally {
    limit.clear();
  }
}

export async function notifyIncomingCall(
  env: Env,
  db: SupabaseClient,
  input: IncomingCallPush,
): Promise<IncomingCallPushReport> {
  // Best-effort contract (#140 awaits this in the ring path): a thrown DB/network
  // error here must NEVER break the live call. Swallow-but-report at the top so
  // the caller can safely await without a try/catch of its own. On an error we
  // cannot prove any channel dead → report NO one unreachable (the DO holds the
  // ladder to the alarm rather than pruning on a guess — §5.5).
  const attempts: PushAttempt[] = [];
  try {
    return await deliverIncomingCallPush(env, db, input, attempts);
  } catch (error) {
    void captureException(env, error, { source: "api" });
    return { unreachableUserIds: [] };
  } finally {
    recordPushAttempts(env, attempts);
  }
}

async function deliverIncomingCallPush(
  env: Env,
  db: SupabaseClient,
  input: IncomingCallPush,
  attempts: PushAttempt[],
): Promise<IncomingCallPushReport> {
  if (input.userIds.length === 0) return { unreachableUserIds: [] };

  // #146: honor each member's push_enabled preference (default ON when there's
  // no prefs row), scoped to this company — mirroring notifyMissedCall.
  const { data: prefRows, error: prefError } = await db
    .from("notification_prefs")
    .select("user_id,push_enabled")
    .eq("company_id", input.companyId)
    .in("user_id", input.userIds);
  if (prefError) return { unreachableUserIds: [] }; // best-effort — never throw
  const pushEnabled = new Map(
    (prefRows ?? []).map((row) => [
      (row as { user_id: string }).user_id,
      (row as { push_enabled: boolean | null }).push_enabled,
    ]),
  );
  const pushUserIds = input.userIds.filter(
    (userId) => pushEnabled.get(userId) ?? true,
  );
  // Pref-disabled members are unreachable by construction (the same filter the
  // audience computation applies — §5.5 review R2-I1).
  const prefSkipped = input.userIds.filter(
    (userId) => !(pushEnabled.get(userId) ?? true),
  );
  if (pushUserIds.length === 0) {
    return { unreachableUserIds: [...input.userIds] };
  }

  const channels = new Map<string, UserChannels>();

  const readSubscriptions = db
    .from("push_subscriptions")
    .select("id,user_id,endpoint,p256dh,auth,locale")
    .in("user_id", pushUserIds)
    .contains("push_workspaces", [input.companyId])
    // #30 defensive bound, PER RECIPIENT (#267): each user is capped at 10
    // live subscriptions, and bounding the whole fan-out at 50 instead meant a
    // big enough crew stopped ringing its longest-tenured members entirely —
    // the sort is newest-first, so it was always the same people.
    .order("created_at", { ascending: false })
    .limit(pushUserIds.length * MAX_TARGETS_PER_USER);
  const { transfer } = input;
  const [{ data, error }, { localeFor }, senderName] = await Promise.all([
    readSubscriptions,
    loadCallPushCopySettings(db, input.companyId, pushUserIds),
    transfer ? transferSenderName(db, transfer.senderUserId) : null,
  ]);
  if (error) return { unreachableUserIds: [] }; // best-effort — never throw
  const subscriptions = newestPerUser(
    (data ?? []) as SubscriptionRow[],
    MAX_TARGETS_PER_USER,
  );

  const query = new URLSearchParams({ call: input.callSessionId });
  if (transfer) query.set("transfer", transfer.id);
  const payload = (target: SubscriptionRow | DeviceTokenRow) => {
    const copy = CALL_PUSH_COPY[localeFor(target)];
    return JSON.stringify({
      kind: "call",
      title: transfer ? copy.transfer.title(senderName) : copy.incoming.title,
      body: input.caller ?? (transfer ? copy.transfer.body : copy.incoming.body),
      url: `/calls?${query.toString()}`,
      // The caller in two parts, for a phone that puts the name on the ring.
      ...(input.caller ? { caller_number: input.caller } : {}),
      ...(input.caller && input.callerName ? { caller_name: input.callerName } : {}),
      // An iPhone rings through its own calling system, woken by the phone
      // network. A banner of ours beside that ring could not answer it.
      ...("platform" in target && target.platform === "ios" && !transfer
        ? { silent: "true" }
        : {}),
    });
  };

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        const result = await timedPush(
          attempts,
          {
            companyId: input.companyId,
            userId: sub.user_id,
            callSessionId: input.callSessionId,
            purpose: "ring",
            channel: "webpush",
            platform: "web",
            priority: "high",
          },
          () => sendWebPush(env, sub, payload(sub), CALL_PUSH_TTL_SECS, "high"),
        );
        if (result.transportRestricted) return;
        if (result.gone) {
          await db.from("push_subscriptions").delete().eq("id", sub.id);
          bump(channels, sub.user_id, "gone");
          // Expected lifecycle (browser reinstall/rotation) — a log line, NOT
          // an error report. #142's real signal is handled below: a prune that
          // leaves the user with ZERO push channels escalates.
          console.log(
            `incoming-call push: pruned dead subscription (${endpointHost(sub.endpoint)}, HTTP ${result.status})`,
          );
          await warnIfUnreachable(db, sub.user_id);
        } else if (result.ok) {
          bump(channels, sub.user_id, "liveOrSoft");
        } else {
          bump(channels, sub.user_id, "liveOrSoft"); // transient — still an avenue
          // #142/#147: surface WHICH status came back (VAPID 403, malformed 400,
          // throttled 429, push-service 5xx) AND the service's own error text —
          // the lead for diagnosing a silent wake outage. Best-effort, no throw.
          const detail = result.errorBody ? ` — ${result.errorBody}` : "";
          void captureException(
            env,
            `incoming-call push: delivery failed (${endpointHost(sub.endpoint)}, HTTP ${result.status})${detail}`,
            { source: "api", level: "warning" },
          );
        }
      } catch (error_) {
        // A network drop or local crypto failure — observable but never fatal
        // to the live call. Push weather must never break a ring. A thrown send
        // is transient, not proof-dead → counts as an avenue.
        bump(channels, sub.user_id, "liveOrSoft");
        void captureException(env, error_, { source: "api" });
      }
    }),
  );

  // NATIVE DEVICE PUSH (#151): the same wake payload to every registered
  // Android/iOS device of the ring targets — FCM HIGH priority + the same TTL,
  // so a dozing phone actually wakes for the ring window. Same best-effort
  // contract as the Web Push branch above. Skipped with one log line until
  // Firebase is provisioned (optional secret, deploys green).
  if (!isFcmConfigured(env)) {
    console.log(
      "fcm: FCM_SERVICE_ACCOUNT_JSON unset — native device push skipped",
    );
    return { unreachableUserIds: computeUnreachable(pushUserIds, prefSkipped, channels) };
  }
  const { data: tokenRows, error: tokenError } = await db
    .from("device_push_tokens")
    .select("id,user_id,platform,token,locale")
    .in("user_id", pushUserIds)
    .contains("push_workspaces", [input.companyId])
    // #30-style defensive bound, ten devices PER recipient (#267).
    .order("created_at", { ascending: false })
    .limit(pushUserIds.length * MAX_TARGETS_PER_USER);
  if (tokenError) return { unreachableUserIds: [] }; // best-effort — never throw
  const deviceTokens = newestPerUser(
    (tokenRows ?? []) as DeviceTokenRow[],
    MAX_TARGETS_PER_USER,
  );

  // #452: a ring is counted like every other high-priority send, so the ops
  // question "how many did we send, and to whom" has one answer rather than
  // one per pipeline. It is NOT capped — a ring requires a real phone call, so
  // its volume is bounded by something an outsider cannot manufacture, and a
  // ring delivered at NORMAL priority is not a ring at all.
  await claimHighPriority(
    db,
    { companyId: input.companyId, reason: "ring" },
    deviceTokens.length,
  );

  await Promise.all(
    deviceTokens.map(async (device) => {
      try {
        const result = await timedPush(
          attempts,
          {
            companyId: input.companyId,
            userId: device.user_id,
            callSessionId: input.callSessionId,
            purpose: "ring",
            channel: "fcm",
            platform: device.platform,
            priority: "high",
          },
          () =>
            sendFcm(
              env,
              device,
              payload(device),
              CALL_PUSH_TTL_SECS,
              "high",
              // #162/#149 iOS coalescing: per call SESSION — repeats for one
              // call replace each other; two concurrent calls stay two alerts.
              `call:${input.callSessionId}`,
            ),
        );
        if (result.gone) {
          // UNREGISTERED token (app uninstalled / rotated) is expected
          // lifecycle, so drop the row with a log line, NOT an error report.
          // Platform + status only; the token itself is a per-device
          // credential we never log. #142's real signal escalates below.
          await db.from("device_push_tokens").delete().eq("id", device.id);
          bump(channels, device.user_id, "gone");
          console.log(
            `incoming-call push: pruned dead device token (${device.platform}, HTTP ${result.status})`,
          );
          await warnIfUnreachable(db, device.user_id);
        } else if (result.ok) {
          bump(channels, device.user_id, "liveOrSoft");
        } else {
          bump(channels, device.user_id, "liveOrSoft");
          const detail = result.errorBody ? ` — ${result.errorBody}` : "";
          void captureException(
            env,
            `incoming-call push: native delivery failed (${device.platform}, HTTP ${result.status})${detail}`,
            { source: "api", level: "warning" },
          );
        }
      } catch (error_) {
        // OAuth weather / network drop — observable but never fatal to the
        // live call. A thrown send is transient → counts as an avenue.
        bump(channels, device.user_id, "liveOrSoft");
        void captureException(env, error_, { source: "api" });
      }
    }),
  );

  return { unreachableUserIds: computeUnreachable(pushUserIds, prefSkipped, channels) };
}

/**
 * A member is unreachable when every channel they held is provably dead (or
 * they held none), plus every pref-disabled member. A member with ≥1 channel
 * that merely soft-failed stays reachable (only provably-dead channels prune —
 * §5.5).
 */
function computeUnreachable(
  pushUserIds: string[],
  prefSkipped: string[],
  channels: Map<string, UserChannels>,
): string[] {
  const unreachable = new Set(prefSkipped);
  for (const userId of pushUserIds) {
    const entry = channels.get(userId);
    if (!entry || entry.total === 0 || entry.liveOrSoft === 0) {
      unreachable.add(userId);
    }
  }
  return [...unreachable];
}
