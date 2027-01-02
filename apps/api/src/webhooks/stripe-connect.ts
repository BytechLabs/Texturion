/**
 * #224 / D133 — Stripe events that happened on somebody ELSE's account.
 *
 * ## Why these are separated from the platform's own events
 *
 * A Connect event carries `event.account`, and everything about how it must be
 * handled follows from that one field. The subscription handlers next door
 * resolve a company from a Stripe CUSTOMER id, which is a platform-side object;
 * these resolve one from a CONNECTED ACCOUNT id, which is a different keyspace
 * belonging to a different Stripe account. Running an event from one through
 * the handlers for the other is the class of mistake that silences a
 * subscription or, worse, credits the wrong workspace.
 *
 * So `processStripeEvent` branches on `event.account` FIRST, before its own
 * switch, and everything below this line only ever sees connected-account
 * events.
 *
 * ## The security control, stated once
 *
 * Connect events are delivered to a shared endpoint. Anyone in the world can
 * create a Stripe account, and a hostile connected account could name another
 * workspace's payment link in an object it controls. Every lookup here is keyed
 * on BOTH the object and `event.account`, and the two RPCs enforce the same
 * pairing in SQL, so an event from the wrong account resolves to nothing rather
 * than to somebody else's money.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { loadConnectAccountByStripeId, saveConnectMirror } from "../billing/connect";
import { getStripe } from '../billing/stripe';
import type { Stripe } from '../billing/stripe';
import { getDb } from "../db";
import type { Env } from "../env";
import { notifyPayment } from '../notifications/payment';
import type { PaymentOutcome } from '../notifications/payment';
import { reportHandledFailure } from "../observability/capture";
import { insertConversationEvents } from "../routes/core/events";

/**
 * Every connected-account event we act on.
 *
 * Deliberately a small set. The Connect endpoint can be subscribed to dozens of
 * event types and each one we do not handle is acked as a no-op — the same
 * discipline the platform switch keeps.
 */
export async function processConnectEvent(
  env: Env,
  event: Stripe.Event,
): Promise<void> {
  const { account } = event;
  if (!account) return;

  switch (event.type) {
    case "account.updated": {
      return handleAccountUpdated(env, event.data.object, account);
    }
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      return handleConnectCheckout(
        env,
        event.data.object,
        account,
      );
    }
    case "charge.refunded": {
      return handleChargeRefunded(env, event.data.object, account);
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      return handleConnectDispute(env, event.data.object, account, event.type);
    }
    default: {
      break;
    }
  }
}

/**
 * The account's own state changed — verification cleared, a requirement
 * appeared, payouts were paused.
 *
 * The mirror is replaced wholesale rather than patched. Stripe's answer is the
 * whole answer, and merging fields would leave a stale `disabled_reason`
 * sitting beside a fresh `charges_enabled` — which is exactly the combination
 * that would let a workspace send a request its customer cannot pay.
 */
async function handleAccountUpdated(
  env: Env,
  account: Stripe.Account,
  accountId: string,
): Promise<void> {
  const db = getDb(env);
  const row = await loadConnectAccountByStripeId(db, accountId);
  if (!row) {
    // An account we have no record of. Not an error: an account created and
    // then abandoned before our row was written will emit these, and there is
    // nothing to mirror it onto.
    return;
  }
  await saveConnectMirror(db, row.company_id, accountId, account);
}

/**
 * A customer paid.
 *
 * The payment link id is the key, because it is the object WE created and
 * therefore the only one whose ownership we can vouch for. `session.metadata`
 * is a fallback rather than the primary: Stripe copies a payment link's
 * metadata onto the sessions it creates, but metadata is also settable by
 * anyone who can create a session on their own account, so it is used only to
 * find a candidate — the RPC still requires the account to match.
 */
async function handleConnectCheckout(
  env: Env,
  session: Stripe.Checkout.Session,
  accountId: string,
): Promise<void> {
  if (session.payment_status !== "paid") return;

  const linkId =
    typeof session.payment_link === "string"
      ? session.payment_link
      : (session.payment_link?.id ?? null);
  if (!linkId) return;

  const db = getDb(env);
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);

  // The charge id, which the refund and dispute paths below key on. Read from
  // the payment intent because a Checkout Session does not carry it, and read
  // ON THE CONNECTED ACCOUNT because that is where the charge lives.
  let chargeId: string | null = null;
  if (paymentIntentId) {
    chargeId = await latestChargeFor(env, paymentIntentId, accountId);
  }

  const { data, error } = await db.rpc("api_mark_payment_request_paid", {
    p_payment_link_id: linkId,
    p_account: accountId,
    p_session: session.id,
    p_payment_intent: paymentIntentId,
    p_charge: chargeId,
    p_amount_received: session.amount_total ?? null,
  });
  if (error) throw new Error(`mark payment paid failed: ${error.message}`);

  const result = data as {
    outcome: string;
    payment_request_id?: string;
    company_id?: string;
    conversation_id?: string;
    amount_cents?: number;
    currency?: string;
    description?: string;
  };
  // `already_paid` and `unknown` both stop here, and both are correct: a
  // redelivery must not write a second timeline row, and an event for a link we
  // did not create is not ours to act on.
  if (result.outcome !== "paid" || !result.company_id || !result.conversation_id) {
    return;
  }

  await insertConversationEvents(db, [
    {
      company_id: result.company_id,
      conversation_id: result.conversation_id,
      // No actor. Nobody in the workspace did this — the customer did, and
      // stamping a crew member would put a name against somebody else's action.
      actor_user_id: null,
      type: "payment_paid",
      payload: {
        payment_request_id: result.payment_request_id,
        amount_cents: result.amount_cents,
        currency: result.currency,
        description: result.description,
      },
    },
  ]);

  await alertTheCrew(env, db, result, "paid", result.amount_cents ?? null);
}

/** The business refunded the customer from their own Stripe dashboard. */
async function handleChargeRefunded(
  env: Env,
  charge: Stripe.Charge,
  accountId: string,
): Promise<void> {
  const db = getDb(env);
  const { data, error } = await db.rpc("api_mark_payment_request_settled", {
    p_charge: charge.id,
    p_account: accountId,
    p_kind: "refunded",
    p_amount: charge.amount_refunded ?? null,
  });
  if (error) throw new Error(`mark payment refunded failed: ${error.message}`);
  const result = data as SettledPayment;
  if (result.outcome !== "refunded") return;
  await tellOfMoney(env, db, result, "refunded");
}

/** Until when the business can answer. Stripe takes no answer in any other status. */
const TAKES_AN_ANSWER: ReadonlySet<string> = new Set(["needs_response", "warning_needs_response"]);

/**
 * The customer's bank takes the money back, waits for an answer, or has decided (D365).
 *
 * Only `lost` loses the money. The other ends (`won`, an inquiry that was dropped, one that a refund prevented) leave
 * the payment as it was, and a refund says so itself.
 */
async function handleConnectDispute(
  env: Env,
  dispute: Stripe.Dispute,
  accountId: string,
  eventType: "charge.dispute.created" | "charge.dispute.updated" | "charge.dispute.closed",
): Promise<void> {
  const chargeId =
    typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
  if (!chargeId) return;
  const answerBy = TAKES_AN_ANSWER.has(dispute.status) ? dispute.evidence_details?.due_by : null;
  const ended = dispute.status === "lost" ? "lost" : "won";
  const db = getDb(env);
  const { data, error } = await db.rpc("api_mark_payment_request_disputed", {
    p_charge: chargeId,
    p_account: accountId,
    p_dispute: dispute.id,
    p_opening: eventType === "charge.dispute.created",
    p_answer_by: answerBy ? new Date(answerBy * 1000).toISOString() : null,
    p_outcome: eventType === "charge.dispute.closed" ? ended : null,
  });
  if (error) throw new Error(`mark payment disputed failed: ${error.message}`);
  const result = data as SettledPayment;
  switch (result.outcome) {
    case "disputed": {
      return tellOfMoney(env, db, result, "disputed");
    }
    case "won": {
      return tellOfMoney(env, db, result, "dispute_won");
    }
    case "lost": {
      return tellOfMoney(env, db, result, "dispute_lost");
    }
    default: {
      // Seen before, or a charge that isn't ours.
      break;
    }
  }
}

interface SettledPayment {
  outcome: string;
  payment_request_id?: string;
  company_id?: string;
  conversation_id?: string;
  amount_cents?: number;
  amount_refunded_cents?: number | null;
  currency?: string;
  description?: string;
}

/**
 * What happened to money that had come in, in the conversation and on the phones.
 *
 * It lands in the THREAD, not only in Stripe: a refund that can only be seen in
 * a Stripe dashboard is how two people end up telling a customer different
 * things about the same money.
 */
async function tellOfMoney(
  env: Env,
  db: SupabaseClient,
  result: SettledPayment,
  outcome: Exclude<PaymentOutcome, "paid">,
): Promise<void> {
  if (!result.company_id || !result.conversation_id) return;
  await insertConversationEvents(db, [
    {
      company_id: result.company_id,
      conversation_id: result.conversation_id,
      actor_user_id: null,
      type: `payment_${outcome}`,
      payload: {
        payment_request_id: result.payment_request_id,
        amount_cents: result.amount_cents,
        amount_refunded_cents: result.amount_refunded_cents ?? null,
        currency: result.currency,
        description: result.description,
      },
    },
  ]);

  // The figure the THREAD will show for this event, so the lock screen and the
  // timeline never quote two different numbers about one payment: a refund
  // narrates what went back, everything else what was asked.
  await alertTheCrew(
    env,
    db,
    result,
    outcome,
    (outcome === "refunded"
      ? (result.amount_refunded_cents ?? result.amount_cents)
      : result.amount_cents) ?? null,
  );
}

/**
 * #607 option B — and the phones, for whoever is not looking at a screen.
 *
 * BEST-EFFORT BY CONTRACT, unlike every other caller of a notify* function.
 * Throwing here would fail the webhook, and a Stripe redelivery resolves
 * `already_paid` / `noop` and returns before this line — so the retry would not
 * re-send the alert, it would only re-fail the delivery. The money is recorded,
 * the thread already updated live (option A), and a lost push is worth less
 * than a Connect endpoint that reports failure for something it cannot fix.
 */
async function alertTheCrew(
  env: Env,
  db: SupabaseClient,
  result: {
    payment_request_id?: string;
    company_id?: string;
    conversation_id?: string;
    currency?: string;
    description?: string;
  },
  outcome: PaymentOutcome,
  amountCents: number | null,
): Promise<void> {
  const { payment_request_id, company_id, conversation_id } = result;
  if (!payment_request_id || !company_id || !conversation_id) return;
  try {
    await notifyPayment(
      env,
      {
        companyId: company_id,
        conversationId: conversation_id,
        paymentRequestId: payment_request_id,
        outcome,
        amountCents,
        currency: result.currency ?? null,
        description: result.description ?? null,
      },
      db,
    );
  } catch (error) {
    void reportHandledFailure(env, "stripe-connect-payment-notification", error, {
      ids: { paymentRequestId: payment_request_id },
    });
  }
}

/** The charge behind a payment intent, on the connected account. */
async function latestChargeFor(
  env: Env,
  paymentIntentId: string,
  accountId: string,
): Promise<string | null> {
  try {
    const intent = await getStripe(env).paymentIntents.retrieve(
      paymentIntentId,
      undefined,
      { stripeAccount: accountId },
    );
    const latest = (intent as Stripe.PaymentIntent & { latest_charge?: string | Stripe.Charge })
      .latest_charge;
    if (!latest) return null;
    return typeof latest === "string" ? latest : latest.id;
  } catch (error) {
    // Not fatal. Without the charge id a later refund cannot be matched, which
    // costs a timeline row — not the payment, which is already recorded.
    void reportHandledFailure(env, "stripe-payment-intent-retrieve", error);
    return null;
  }
}
