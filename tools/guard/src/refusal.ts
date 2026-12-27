import { HEADER } from '@loonext/rig-protocol';
import type { GuardRefusal } from '@loonext/rig-protocol';

/**
 * Every rule the guard can refuse under. The names are a contract: rig
 * verdicts, G01's negative probes and triage key on them, so a rename is a
 * breaking change, not a tidy-up.
 */
export const RULES = [
  "class.unknown",
  "class.not_allowed",
  "route.unknown",
  "request.malformed_path",
  "request.body_invalid",
  "startup.unsafe",
  "startup.unconfigured",

  "telnyx.key_missing",
  "registry.missing",
  "read.account_wide",
  "read.no_filter_rule",
  "read.filter_required",
  "read.filter_not_nonprod",
  "read.not_in_partition",
  "read.leg_not_registered",

  "refused.10dlc",
  "refused.porting",
  "refused.hosted_messaging",
  "refused.documents",
  "refused.verification",
  "refused.api_keys",
  "refused.managed_accounts",
  "refused.auto_recharge",
  "refused.ai",
  "refused.setup_only",
  "refused.registry",

  "leg.not_registered",
  "leg.field_refused",
  "leg.recording_not_registered",

  "dial.lease_missing",
  "dial.lease_not_live",
  "dial.connection_not_nonprod",
  "dial.from_not_owned",
  "dial.to_not_owned",
  "dial.field_refused",
  "dial.leg_not_registered",

  "message.from_not_owned",
  "message.to_not_owned",
  "message.profile_not_nonprod",
  "message.field_refused",

  "provisioning.search_needs_lease",
  "provisioning.ordering_off",
  "provisioning.resume_refused",
  "provisioning.order_needs_lease",
  "provisioning.order_one_number",
  "provisioning.order_group",
  "provisioning.order_profile",
  "provisioning.order_connection",
  "provisioning.number_not_owned",
  "provisioning.number_standing",
  "provisioning.patch_field",
  "provisioning.profile_whitelist",
  "provisioning.profile_webhook",
  "provisioning.credential_connection",
  "provisioning.credential_not_nonprod",

  "lease.busy",
  "lease.not_found",
  "lease.scenario_invalid",

  "legs.connection_not_nonprod",
  "legs.via_mismatch",

  "email.key_missing",
  "email.path_refused",
  "email.field_refused",
  "email.sender_refused",
  "email.recipient_refused",
  "email.robot_needs_lease",
  "email.mail_heartbeat_stale",

  "fcm.key_missing",
  "fcm.path_refused",
  "fcm.target_not_token",
  "fcm.web_push_key_mismatch",

  "ai.binding_missing",
  "ai.model_refused",
  "ai.stream_refused",

  "diag.method",
  "diag.path_refused",
  "diag.filter_required",
] as const;

export type RuleName = (typeof RULES)[number];

class RefusalError extends Error {
  readonly rule: RuleName;

  constructor(rule: RuleName) {
    super(`guard refused: ${rule}`);
    this.name = "RefusalError";
    this.rule = rule;
  }
}

export { RefusalError as Refusal };

/** The response for a refusal: a {@link GuardRefusal} body and the refused-by header. */
export function refuse(rule: RuleName): Response {
  const body: GuardRefusal = { error: "guard_refused", rule };
  return Response.json(body, {
    status: 403,
    headers: {
      "content-type": "application/json",
      [HEADER.refusedBy]: rule,
    },
  });
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "content-type": "application/json" },
  });
}
