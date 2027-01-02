/**
 * #224 / D133 — text-to-pay, the parts all four surfaces have to agree on.
 *
 * Web, Android, iOS and the API each render the same payment request, and the
 * API composes the text the customer receives. Three of those are hand-ported
 * from this file, which is the whole reason it is small and total: a rule
 * written three times drifts (#548), so what is written here is the rule and
 * the ports are checked against these vectors.
 *
 * ## The one modelling decision worth reading
 *
 * `status` in the database has four values and the thread shows six states.
 * That is deliberate, not an omission. A REFUND and a DISPUTE happen to a
 * request that is, and stays, PAID — money changed hands and then moved back —
 * so folding them into `status` would destroy the fact the crew most needs.
 * They are timestamps beside the status, and the six-state answer is DERIVED,
 * once, here.
 */

/** The stored status. Mirrors the SQL CHECK exactly. */
export type PaymentRequestStatus = "requested" | "paid" | "cancelled" | "expired";

/** What the thread actually shows. Derived — never stored. */
export type PaymentRequestState =
  | "requested"
  | "paid"
  | "refunded"
  | "disputed"
  | "cancelled"
  | "expired";

/** The fields the derivation needs. Every client's row is a superset. */
export interface PaymentRequestFacts {
  status: PaymentRequestStatus;
  paid_at?: string | null;
  refunded_at?: string | null;
  disputed_at?: string | null;
  /** Won, the money stays and the payment is as it was before (D365). */
  dispute_outcome?: "won" | "lost" | null;
}

/**
 * The six-state answer, in the order that matters.
 *
 * ORDER IS THE DESIGN. A disputed payment that was also refunded reads as
 * DISPUTED, because a chargeback is the thing somebody has to act on and a
 * refund is not. A cancelled request that was somehow paid anyway reads as
 * PAID, because the money is real and telling a crew otherwise is how a
 * customer gets chased for a bill they settled.
 */
export function paymentRequestState(row: PaymentRequestFacts): PaymentRequestState {
  if (row.disputed_at && row.dispute_outcome !== "won") return "disputed";
  if (row.refunded_at) return "refunded";
  if (row.paid_at || row.status === "paid") return "paid";
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "expired") return "expired";
  return "requested";
}

/** Every catalogue key the six states can name. */
export type PaymentStateKey =
  | "payments.stateWaiting"
  | "payments.statePaid"
  | "payments.stateRefunded"
  | "payments.stateDisputed"
  | "payments.stateCancelled"
  | "payments.stateExpired";

/**
 * One word for the state, as the crew reads it in the thread.
 *
 * #228: a KEY, and unlike [payoutReadinessCopy] below this one could be — the
 * difference is the wire. Nothing server-side calls this; the three clients
 * each derive the state from a row they already hold and label it themselves,
 * so there is no build in the field rendering its return value verbatim.
 *
 * The union is the point of the type. It is what makes `tsc` say which of the
 * six a catalogue has failed to answer, rather than `string`, which would let
 * a typo ship as a badge reading `payments.statePayd`.
 */
export function paymentRequestLabel(state: PaymentRequestState): PaymentStateKey {
  switch (state) {
    case "requested": {
      return "payments.stateWaiting";
    }
    case "paid": {
      return "payments.statePaid";
    }
    case "refunded": {
      return "payments.stateRefunded";
    }
    case "disputed": {
      return "payments.stateDisputed";
    }
    case "cancelled": {
      return "payments.stateCancelled";
    }
    case "expired": {
      return "payments.stateExpired";
    }
  }
}

/**
 * Whether this request can still be cancelled.
 *
 * Paid is excluded for the obvious reason and expired for a less obvious one:
 * an expired request is already dead, and offering a Cancel on it invites a tap
 * that does nothing, which reads as a broken button rather than a settled state.
 */
export function paymentRequestCancellable(row: PaymentRequestFacts): boolean {
  return paymentRequestState(row) === "requested";
}

/** How the money came. Card is written by Stripe, the rest by whoever took it (D259). */
export const PAID_BY = ["card", "cash", "cheque", "transfer", "other"] as const;
export type PaidBy = (typeof PAID_BY)[number];

/** What somebody can say they were paid with. */
export const PAID_BY_HAND = ["cash", "cheque", "transfer", "other"] as const satisfies readonly PaidBy[];
export type PaidByHand = (typeof PAID_BY_HAND)[number];

/** A request is owed until it is settled. A link that ran out doesn't settle it. */
export function isMoneyOwed(row: PaymentRequestFacts): boolean {
  const state = paymentRequestState(row);
  return state === "requested" || state === "expired";
}

/** A customer hears about the same money at most this often (D259). */
export const PAYMENT_REMINDER_GAP_MS = 20 * 60 * 60 * 1000;

/** An amount written down was never texted, so its first text can go at once. */
export function canRemindAboutPayment(
  row: PaymentRequestFacts & { message_id?: string | null; created_at: string; reminded_at?: string | null },
  now: Date = new Date(),
): boolean {
  if (!isMoneyOwed(row)) return false;
  const last = row.reminded_at ?? (row.message_id ? row.created_at : null);
  return last === null || now.getTime() - Date.parse(last) >= PAYMENT_REMINDER_GAP_MS;
}

/**
 * The floor, in cents.
 *
 * Not arbitrary: Stripe refuses a charge under 50 cents in both USD and CAD,
 * and a request that mints a link the customer cannot pay is worse than a
 * refusal at the keyboard. Stated once here so the API, the three composers and
 * the tests cannot disagree about it.
 */
export const PAYMENT_MIN_CENTS = 100;

/**
 * The ceiling, in cents — $25,000.
 *
 * A cap exists because a typo in a phone keypad is a real event and "$450"
 * becoming "$45000" is one missed decimal. It sits well above any residential
 * trade job and below the point where a mistyped figure is plausible, which is
 * the only job a cap of this kind can do. A business with a genuinely larger
 * invoice has a bank transfer and an accountant; they do not need it collected
 * by text.
 */
export const PAYMENT_MAX_CENTS = 2_500_000;

/**
 * Parse a quote or payment amount without dropping a decimal separator.
 * In Canadian French, a bare comma followed by three digits is invalid.
 */
export function parseMoneyInputToCents(input: string, locale = "en"): number | null {
  let amount = input.trim();
  if (amount.startsWith("$")) {
    amount = amount.slice(1).trimStart();
  } else if (amount.endsWith("$")) {
    amount = amount.slice(0, -1).trimEnd();
  }
  amount = amount.replaceAll(/[\u00A0\u202F]/g, " ");
  const decimal = /^(?:[0-9]+|[0-9]{1,3}(?: [0-9]{3})+)(?:[.,][0-9]{0,2})?$|^[.,][0-9]{1,2}$/;
  const commaGroups = /^[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{0,2})?$/;
  let normalized: string;
  if (decimal.test(amount)) {
    normalized = amount.replaceAll(" ", "").replace(",", ".");
  } else if ((locale !== "fr-CA" || amount.includes(".")) && commaGroups.test(amount)) {
    normalized = amount.replaceAll(",", "");
  } else {
    return null;
  }
  const [whole, fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** The description ceiling — it rides in an SMS and on a card statement. */
export const PAYMENT_DESCRIPTION_MAX = 200;

export type PaymentAmountProblem = "too_small" | "too_large" | "not_whole";

/**
 * Is this a chargeable amount? Returns the problem, or null when it is fine.
 *
 * Shared rather than per-client because the phone keypads and the web input
 * each need the same answer BEFORE the request is sent — a validation that only
 * exists on the server is a validation the customer's crew meets as a red toast
 * after typing everything twice.
 */
export function paymentAmountProblem(cents: number): PaymentAmountProblem | null {
  if (!Number.isInteger(cents)) return "not_whole";
  if (cents < PAYMENT_MIN_CENTS) return "too_small";
  if (cents > PAYMENT_MAX_CENTS) return "too_large";
  return null;
}

/**
 * Why a workspace cannot send a payment request yet.
 *
 * The issue's first acceptance criterion is that a workspace which has not
 * finished onboarding is told EXACTLY what is outstanding — so "not ready" is
 * not one state, it is five, and each one has a different next action.
 */
export type PayoutReadiness =
  | "not_connected"
  | "onboarding_incomplete"
  | "pending_verification"
  | "restricted"
  | "ready";

export interface PayoutAccountFacts {
  connected: boolean;
  charges_enabled: boolean;
  details_submitted: boolean;
  disabled_reason?: string | null;
  requirements_due?: readonly string[] | null;
}

/**
 * The readiness answer, derived from Stripe's mirror.
 *
 * `charges_enabled` is the only field that decides whether a send may happen.
 * The others exist to say WHY it is false, and the order below is the order a
 * business moves through them.
 */
export function payoutReadiness(account: PayoutAccountFacts | null): PayoutReadiness {
  if (!account?.connected) return "not_connected";
  if (account.charges_enabled) return "ready";
  if (!account.details_submitted && account.disabled_reason === "requirements.past_due") {
    return "onboarding_incomplete";
  }
  if (account.disabled_reason) return "restricted";
  if (!account.details_submitted) return "onboarding_incomplete";
  return "pending_verification";
}

/**
 * The catalogue keys for the same five states.
 *
 * #228: these cannot replace [payoutReadinessCopy] — they sit beside it, and
 * the reason is the wire. The API composes those sentences server-side and
 * sends them; a phone built last month renders `title` verbatim and has never
 * heard of `title_key`. #339 says those builds are around for months, so the
 * English below stays on the wire until they are gone. This is the expand half
 * of an expand-and-contract, and the sentences are what contracts.
 *
 * THE SERVER CANNOT RESOLVE THE LANGUAGE ITSELF, which is what forces a key
 * rather than a translated sentence. `profiles.locale` is nullable and its
 * null means "ask the device, then the workspace" — the device half only exists
 * on the client, and no client sends it. A server that translated here would be
 * answering in the company's language to somebody whose phone is set to the
 * other one, silently overriding the resolution order that migration
 * establishes.
 */
export function payoutReadinessKeys(readiness: PayoutReadiness): {
  titleKey: PayoutReadinessKey;
  detailKey: PayoutReadinessKey;
  /** Null where the state has nothing for the owner to do — see below. */
  actionKey: PayoutReadinessKey | null;
} {
  switch (readiness) {
    case "not_connected": {
      return {
        titleKey: "payments.payoutNotConnectedTitle",
        detailKey: "payments.payoutNotConnectedDetail",
        actionKey: "payments.payoutActionSetUp",
      };
    }
    case "onboarding_incomplete": {
      return {
        titleKey: "payments.payoutIncompleteTitle",
        detailKey: "payments.payoutIncompleteDetail",
        actionKey: "payments.payoutActionFinish",
      };
    }
    case "pending_verification": {
      // Null on purpose, and it is the honest answer: there is nothing to press
      // while Stripe checks. A button here would be one that does nothing.
      return {
        titleKey: "payments.payoutPendingTitle",
        detailKey: "payments.payoutPendingDetail",
        actionKey: null,
      };
    }
    case "restricted": {
      return {
        titleKey: "payments.payoutRestrictedTitle",
        detailKey: "payments.payoutRestrictedDetail",
        actionKey: "payments.payoutActionOpenStripe",
      };
    }
    case "ready": {
      return {
        titleKey: "payments.payoutReadyTitle",
        detailKey: "payments.payoutReadyDetail",
        actionKey: "payments.payoutActionOpenStripe",
      };
    }
  }
}

/** Every catalogue key the five readiness states can name. */
export type PayoutReadinessKey =
  | "payments.payoutNotConnectedTitle"
  | "payments.payoutNotConnectedDetail"
  | "payments.payoutIncompleteTitle"
  | "payments.payoutIncompleteDetail"
  | "payments.payoutPendingTitle"
  | "payments.payoutPendingDetail"
  | "payments.payoutRestrictedTitle"
  | "payments.payoutRestrictedDetail"
  | "payments.payoutReadyTitle"
  | "payments.payoutReadyDetail"
  | "payments.payoutActionSetUp"
  | "payments.payoutActionFinish"
  | "payments.payoutActionOpenStripe";

/**
 * What the owner is told, and what to do about it — in English.
 *
 * STILL ENGLISH ON PURPOSE. This is what the API puts on the wire for clients
 * that predate [payoutReadinessKeys]; new ones read the key. When those builds
 * are gone this function goes with them.
 */
export function payoutReadinessCopy(readiness: PayoutReadiness): {
  title: string;
  detail: string;
  action: string | null;
} {
  switch (readiness) {
    case "not_connected": {
      return {
        title: "Not set up yet",
        detail:
          "Connect a Stripe account and you can ask a customer for a deposit " +
          "or a final payment straight from the conversation. Money goes to your " +
          "bank account. We never hold it, and we take nothing on top.",
        action: "Set up payments",
      };
    }
    case "onboarding_incomplete": {
      return {
        title: "Nearly there",
        detail:
          "Stripe still needs a few details about your business before it can " +
          "take a payment. Picking up where you left off takes a couple of minutes.",
        action: "Finish setting up",
      };
    }
    case "pending_verification": {
      return {
        title: "Stripe is checking your details",
        detail:
          "You have given Stripe everything it asked for. Verification is " +
          "usually minutes, occasionally a day or two. We will switch payment " +
          "requests on the moment it clears. Nothing for you to do.",
        action: null,
      };
    }
    case "restricted": {
      return {
        title: "Payments are paused",
        detail:
          "Stripe has paused payments on your account and needs something from " +
          "you before it can take another one. Your Stripe dashboard says what.",
        action: "Open Stripe",
      };
    }
    case "ready": {
      return {
        title: "Ready to take payments",
        detail:
          "Ask for a deposit or a final payment from any conversation. It arrives as " +
          "an ordinary text with a link, and the money goes to your bank account.",
        action: "Open Stripe",
      };
    }
  }
}

/**
 * A Stripe requirement identifier, in plain words.
 *
 * Stripe returns things like `individual.verification.document` and
 * `external_account`. Showing those to a plumber is showing them a stack trace.
 * Unknown identifiers fall back to a readable version of the identifier itself
 * rather than being dropped — an outstanding requirement nobody can see is the
 * state where an owner concludes the product is broken.
 *
 * Recognised requirements use catalogue keys. Exactly one of the two fields is
 * set, following the same convention as `ApiException.messageKey`.
 */
const PAYOUT_REQUIREMENT_KEYS = {
  external_account: "payments.reqBankAccount",
  "business_profile.url": "payments.reqWebsite",
  "business_profile.mcc": "payments.reqWorkKind",
  business_type: "payments.reqBusinessType",
  "individual.verification.document": "payments.reqOwnerId",
  "individual.verification.additional_document": "payments.reqOwnerIdSecond",
  "individual.id_number": "payments.reqOwnerSin",
  "individual.address.line1": "payments.reqOwnerAddress",
  "individual.dob.day": "payments.reqOwnerDob",
  "individual.relationship.title": "payments.reqBusinessRole",
  "company.tax_id": "payments.reqBusinessNumber",
  "company.verification.document": "payments.reqBusinessDocument",
  "tos_acceptance.date": "payments.reqTos",
  "tos_acceptance.ip": "payments.reqTos",
  "representative.verification.document": "payments.reqSignatoryId",
  "representative.relationship.title": "payments.reqBusinessRole",
} as const;

/** Every catalogue key this module can name for a Stripe requirement. */
export type PayoutRequirementKey =
  (typeof PAYOUT_REQUIREMENT_KEYS)[keyof typeof PAYOUT_REQUIREMENT_KEYS];

/** A requirement said in our words (`key`) or in Stripe's (`literal`). */
export interface PayoutRequirementCopy {
  /** Catalogue key, or null when Stripe named something we have no words for. */
  key: PayoutRequirementKey | null;
  /**
   * Stripe's identifier tidied into something readable, or null when `key`
   * answered. Deliberately NOT translated: inventing French for a requirement
   * we do not recognise would be inventing the requirement.
   */
  literal: string | null;
}

export function payoutRequirementCopy(requirement: string): PayoutRequirementCopy {
  const known = PAYOUT_REQUIREMENT_KEYS[requirement as keyof typeof PAYOUT_REQUIREMENT_KEYS];
  if (known) return { key: known, literal: null };
  const cleaned = requirement.replace(/^(individual|company|representative)\./, "");
  const words = cleaned.replaceAll(/[._]/g, " ").trim();
  return { key: null, literal: words.charAt(0).toUpperCase() + words.slice(1) };
}
