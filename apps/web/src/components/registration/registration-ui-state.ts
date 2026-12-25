import type {
  MemberRole,
  NumberSource,
  NumberStatus,
  ProvisionFailureReason,
  RegistrationStatus,
  SubscriptionStatus,
} from "@/lib/api/types";

/**
 * Registration-state → UI-state mapping (SPEC §4.4 customer-facing states,
 * DESIGN.md G7). Pure so the full state table is unit-testable; the status
 * banner, the inbox activation empty state, and the setting-up checklist all
 * render from this.
 *
 * FEATURE-GAPS voice wave: the derivation is source-aware. A
 * `phone_numbers[source=hosted]` row is a keep-your-number text-enablement
 * under multi-day CARRIER review — never the "under a minute" provisioning
 * promise. When the only live (non-released) numbers are hosted, the honest
 * hosted-review line shows instead (kind `number_hosted_review`, linking to
 * /settings/numbers).
 */

/** The slice of a number row the deriver reads (source optional — pre-wave
 * cached shapes lack it and read as "provisioned"). */
export interface NumberRowInput {
  status: NumberStatus;
  source?: NumberSource;
  /** Honest-status inputs for a provision_failed row (§4.4 truthful copy). */
  failure_reason?: ProvisionFailureReason | null;
  provision_attempts?: number;
  requested_area_code?: string | null;
  /** Immutable creation time — drives the progressive provisioning wait copy. */
  created_at?: string | null;
}

export interface RegistrationRowInput {
  status: RegistrationStatus;
  sole_proprietor: boolean;
  rejection_reason: string | null;
  deactivated_at: string | null;
}

export interface RegistrationUiInput {
  country: "US" | "CA";
  usTextingEnabled: boolean;
  subscriptionStatus: SubscriptionStatus;
  /** The viewer's role — decides whether an unpaid company nags (member) or is
   * silently routed to onboarding (owner/admin, handled by CompanyProvider). */
  role: MemberRole;
  numbers: NumberRowInput[];
  brand: RegistrationRowInput | null;
  campaign: RegistrationRowInput | null;
}

export type RegistrationUiState =
  /** Nothing to say: owner mid-onboarding (redirected), or CA company US-off. */
  | { kind: "none" }
  /** Unpaid company viewed by a member (can't pay) — nudge the owner. */
  | { kind: "setup_unfinished_member" }
  /** Subscription canceled — reads work, outbound is off until resubscribe. */
  | { kind: "subscription_canceled" }
  /** past_due / unpaid — a failed payment paused outbound texting. */
  | { kind: "payment_issue" }
  | { kind: "number_provisioning"; createdAt: string | null }
  | { kind: "number_delayed" }
  /**
   * A number provision the automatic retry loop can't fix — the area code is out
   * of inventory, or attempts are exhausted — so the user must CHOOSE another
   * number. Distinct from the transient number_delayed so the banner + checklist
   * stop lying ("you don't need to do anything") and offer the real action.
   */
  | { kind: "number_action_needed"; areaCode: string | null }
  /** No live number except a hosted text-enablement in carrier review (days). */
  | { kind: "number_hosted_review" }
  | { kind: "otp_pending" }
  | { kind: "rejected"; reason: string | null }
  /** The carriers stopped a registration they had approved. */
  | { kind: "suspended" }
  | { kind: "registration_pending" }
  /** Campaign approved and live — banner hides; approval toast fires on the transition. */
  | { kind: "approved" };

/**
 * True when no number is active and every live (non-released) row is a
 * hosted text-enablement — i.e. the only thing "coming" is a multi-day
 * carrier review, so an "under a minute" promise would be dishonest. Shared
 * by the deriver and the inbox activation empty state. A live NON-hosted row
 * alongside (a provisioning purchased number) keeps the normal provisioning
 * states: that number genuinely arrives in about a minute.
 */
export function hostedReviewOnly(
  numbers: readonly NumberRowInput[],
): boolean {
  const live = numbers.filter((n) => n.status !== "released");
  return (
    live.length > 0 &&
    !live.some((n) => n.status === "active") &&
    live.every((n) => n.source === "hosted")
  );
}

function owesUsRegistration(input: RegistrationUiInput): boolean {
  return (
    input.country === "US" || (input.country === "CA" && input.usTextingEnabled)
  );
}

/**
 * Priority: subscription/billing states → number states → US-registration
 * states. A billing problem outranks a registration line — outbound texting is
 * paused until it's fixed. Every SPEC §4.4 registration row maps to exactly one
 * kind (see the test table in registration-ui-state.test.ts).
 */
export function deriveRegistrationUiState(
  input: RegistrationUiInput,
): RegistrationUiState {
  // Subscription-level states first — the most urgent thing to surface.
  switch (input.subscriptionStatus) {
    case "incomplete":
    case "incomplete_expired": {
      // Owners/admins are routed back to onboarding to finish paying
      // (CompanyProvider), so they never reach a page with this banner. A
      // member can't pay — nudge them to ask the account owner.
      return input.role === "member"
        ? { kind: "setup_unfinished_member" }
        : { kind: "none" };
    }
    case "canceled": {
      return { kind: "subscription_canceled" };
    }
    case "past_due":
    case "unpaid": {
      return { kind: "payment_issue" };
    }
    case "active": {
      break;
    }
  }

  // Number lifecycle first (§4.4 rows 1–2): nothing else matters until the
  // number exists. No row yet (webhook still processing) reads as provisioning.
  const hasActive = input.numbers.some((n) => n.status === "active");
  if (!hasActive) {
    // Voice wave: only a hosted text-enablement in flight → the honest
    // multi-day carrier-review line, never the under-a-minute promise.
    if (hostedReviewOnly(input.numbers)) {
      return { kind: "number_hosted_review" };
    }
    const failed = input.numbers.filter(
      (n) => n.status === "provision_failed",
    );
    if (failed.length > 0) {
      // Out of inventory or out of automatic attempts → the retry loop can't
      // help; the user must pick another number. Otherwise it's a transient
      // failure the cron is still retrying (honest "taking a little longer").
      const actionable = failed.find(
        (n) =>
          n.failure_reason === "no_inventory" ||
          (n.provision_attempts ?? 0) >= 5,
      );
      return actionable
        ? {
            kind: "number_action_needed",
            // Only a real no-inventory failure names the area code; a 'timeout'
            // flip must read the honest generic "couldn't finish" line.
            areaCode:
              actionable.failure_reason === "no_inventory"
                ? (actionable.requested_area_code ?? null)
                : null,
          }
        : { kind: "number_delayed" };
    }
    const provisioning = input.numbers.find(
      (n) => n.status === "provisioning",
    );
    return {
      kind: "number_provisioning",
      createdAt: provisioning?.created_at ?? null,
    };
  }

  if (!owesUsRegistration(input)) return { kind: "none" };

  const { brand, campaign } = input;

  if (
    campaign?.status === "approved" &&
    campaign.deactivated_at === null
  ) {
    return { kind: "approved" };
  }

  // §4.4 R4: either row rejected → fix-and-resubmit banner.
  if (campaign?.status === "rejected" || brand?.status === "rejected") {
    return {
      kind: "rejected",
      reason:
        (campaign?.status === "rejected"
          ? campaign.rejection_reason
          : brand?.rejection_reason) ?? null,
    };
  }

  if (campaign?.status === "suspended") return { kind: "suspended" };

  // §4.2: sole-prop brand submitted but not yet verified = OTP outstanding
  // (verification flips the brand to approved via refresh/webhook/poll).
  if (
    brand?.sole_proprietor &&
    (brand.status === "submitted" || brand.status === "pending")
  ) {
    return { kind: "otp_pending" };
  }

  // Everything else on the paid path — draft awaiting auto-submission,
  // submitted, pending, approved-brand-with-campaign-in-review, or a
  // deactivated campaign being re-submitted — is honestly "in review".
  return { kind: "registration_pending" };
}
