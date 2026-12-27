/**
 * The guard's bindings and secrets (docs/RIG.md, FA3 and FA6-FA8).
 *
 * Every vendor key is optional on purpose: the guard is deployed before the
 * founder creates them, and a missing key must fail its routes closed with a
 * rule that says so, never take the Worker down.
 */
import type { EdgeForGuardMethods } from "@loonext/rig-protocol";

import type { GuardState } from "./index";

export interface Env {
  GUARD: DurableObjectNamespace<GuardState>;
  AI?: Ai;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  /** The edge's EdgeForGuard entrypoint: the robot mailbox's status. */
  EDGE?: EdgeForGuardMethods;

  /** FA3. The one extra Telnyx key, `nonprod-guard`. Full account power. */
  TELNYX_API_KEY?: string;
  /**
   * FA8: a key that may only send email from noreply@loonext.com. The guard's
   * recipient rules (vendors/email.ts) confine what it may send to.
   */
  SES_ACCESS_KEY_ID?: string;
  SES_SECRET_ACCESS_KEY?: string;
  /** Where the email account is. Not a secret. */
  SES_REGION?: string;
  /** FA6. `fcm-rig-sender`, Firebase messaging role only. */
  FCM_SERVICE_ACCOUNT_JSON?: string;
  /** The public VAPID key used by the rig browser's subscriptions. */
  RIG_WEB_PUSH_VAPID_PUBLIC_KEY?: string;
  /** A single automated toll-free destination for the S01 voice check. */
  RIG_QA_TOLL_FREE_CALL?: string;
  /**
   * D146: the production PostHog project's public capture key, for the
   * isolation and key notices. Passed by the deploy workflow, not committed.
   */
  POSTHOG_PROJECT_KEY?: string;

  /** The edge's https origin, `loonext-rig-edge.<acct>.workers.dev`. Not in git. */
  EDGE_ORIGIN?: string;
  /** The robot's Email Routing address, `local@domain`. Not in git. */
  ROBOT_MAILBOX?: string;
  /** The secret segment of the edge's `/t/n/<secret>` notification path. */
  NOTIFICATION_PATH_SECRET?: string;

}

/** What the policy reads, parsed from {@link Env} once per Durable Object instance. */
export interface GuardConfig {
  telnyxKey: string | null;
  sesKey: { accessKeyId: string; secretAccessKey: string; region: string } | null;
  fcmServiceAccount: string | null;
  webPushPublicKey: string | null;
  qaTollFreeCall: string | null;
  posthogProjectKey: string | null;
  edgeOrigin: string | null;
  robotMailbox: string | null;
  notificationSecret: string | null;
}

function present(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed || null;
}

/** The edge origin as `https://host`, or null when it is not a bare https origin. */
export function parseEdgeOrigin(value: string | undefined): string | null {
  const text = present(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return null;
    if (url.pathname !== "/" || url.search || url.hash || url.username) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function sesKeyOf(env: Env): GuardConfig["sesKey"] {
  const accessKeyId = present(env.SES_ACCESS_KEY_ID);
  const secretAccessKey = present(env.SES_SECRET_ACCESS_KEY);
  const region = present(env.SES_REGION);
  return accessKeyId && secretAccessKey && region ? { accessKeyId, secretAccessKey, region } : null;
}

export function readConfig(env: Env): GuardConfig {
  const ivr = env.RIG_QA_TOLL_FREE_CALL ?? "";
  return {
    telnyxKey: present(env.TELNYX_API_KEY),
    sesKey: sesKeyOf(env),
    fcmServiceAccount: present(env.FCM_SERVICE_ACCOUNT_JSON),
    webPushPublicKey: present(env.RIG_WEB_PUSH_VAPID_PUBLIC_KEY),
    qaTollFreeCall: /^\+18(?:00|33|44|55|66|77|88)[2-9][0-9]{6}$/.test(ivr) ? ivr : null,
    posthogProjectKey: present(env.POSTHOG_PROJECT_KEY),
    edgeOrigin: parseEdgeOrigin(env.EDGE_ORIGIN),
    robotMailbox: present(env.ROBOT_MAILBOX)?.toLowerCase() ?? null,
    notificationSecret: present(env.NOTIFICATION_PATH_SECRET),
  };
}
