import { webhookUrlRejection } from "@loonext/shared";
import type { WebhookUrlRejection } from "@loonext/shared";

import type { Env } from "../env";
import { isRigRobotWebhook } from "../environments/policy";

/** The shared URL rule, plus the hosts this deployment itself runs on. */
export function webhookAddressRejection(env: Env, url: string): WebhookUrlRejection | null {
  const rejection = webhookUrlRejection(url);
  if (rejection && rejection !== "our-own-host") return rejection;
  // The rig's robot listens on one of our own Workers.
  if (isRigRobotWebhook(env, url)) return null;
  if (rejection) return rejection;
  const host = new URL(url).hostname.replace(/\.$/, "");
  const isOurs = [env.API_ORIGIN, env.APP_ORIGIN, env.SUPABASE_URL].some(
    (origin) => new URL(origin).hostname === host,
  );
  return isOurs ? "our-own-host" : null;
}
