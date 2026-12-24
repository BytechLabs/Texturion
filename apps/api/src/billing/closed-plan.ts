/**
 * What happens to the plan while a workspace is closed. The month already paid for runs out
 * and nothing is charged, so an owner who reopens before it ends gets their plan back
 * without paying twice.
 */
import { retrieveSubscription } from "./stripe";
import type { Stripe } from "./stripe";

export interface ReopenedPlan {
  /** The live subscription, or null when the plan ended while the workspace was closed. */
  running: Stripe.Subscription | null;
  endedAt: string | null;
}

/** Ends the plan with the month already paid for, and holds back every invoice until then. */
export async function stopClosedPlan(stripe: Stripe, subscriptionId: string): Promise<void> {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  // Nothing is paid ahead on a plan with an overdue bill.
  if (subscription.status !== "active") {
    await stripe.subscriptions.cancel(subscriptionId);
    return;
  }
  // Stripe refuses to end a plan that has a change scheduled.
  if (subscription.schedule) {
    await stripe.subscriptionSchedules.release(
      typeof subscription.schedule === "string" ? subscription.schedule : subscription.schedule.id,
    );
  }
  await stripe.subscriptions.update(subscriptionId, {
    cancel_at_period_end: true,
    pause_collection: { behavior: "keep_as_draft" },
  });
}

/** What a held-back invoice came to when it was charged. */
export interface HeldCharge {
  cents: number;
  currency: string;
}

/** `returns` is false for a plan the owner had already set to end: it still ends on its day. */
export async function restartClosedPlan(
  stripe: Stripe,
  subscriptionId: string,
  returns: boolean,
): Promise<ReopenedPlan> {
  const subscription = await retrieveSubscription(stripe, subscriptionId);
  if (subscription.status !== "active") {
    return {
      running: null,
      endedAt: subscription.ended_at === null ? null : new Date(subscription.ended_at * 1000).toISOString(),
    };
  }
  await stripe.subscriptions.update(subscriptionId, {
    pause_collection: "",
    ...(returns ? { cancel_at_period_end: false } : {}),
  });
  return { running: subscription, endedAt: null };
}

/**
 * Charges what was used before closing and held back since. Without this, closing at the end
 * of a month and reopening the next day would wipe out that month's extra texts.
 */
export async function collectHeldInvoices(
  stripe: Stripe,
  subscriptionId: string,
): Promise<HeldCharge | null> {
  const drafts = await stripe.invoices.list({ subscription: subscriptionId, status: "draft" });
  const charge: HeldCharge = { cents: 0, currency: "" };
  for (const draft of drafts.data) {
    const invoice = await stripe.invoices.finalizeInvoice(draft.id);
    if (invoice.status !== "open") continue;
    const paid = await stripe.invoices.pay(invoice.id);
    charge.cents += paid.amount_paid;
    charge.currency = paid.currency;
  }
  return charge.cents > 0 ? charge : null;
}
