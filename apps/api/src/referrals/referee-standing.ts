import { REFERRAL_STAY_DAYS } from "@loonext/shared";
import type { Stripe } from "stripe";

const DAY_MS = 24 * 60 * 60 * 1000;

export type RefereeStanding =
  | { outcome: "stayed" }
  | { outcome: "wait" }
  | { outcome: "void"; reason: "disputed" | "refunded" | "card_used_before" | "left" };

/**
 * Has a referred business been a real, new, paying customer for long enough? Read from its
 * payments in Stripe, which nobody can fake.
 */
export async function refereeStanding(
  stripe: Stripe,
  referee: { customerId: string; status: string | null },
  now: Date,
): Promise<RefereeStanding> {
  const { data: charges } = await stripe.charges.list({
    customer: referee.customerId,
    limit: 100,
  });
  if (charges.some((charge) => charge.disputed)) {
    return { outcome: "void", reason: "disputed" };
  }

  const paid = charges.filter((charge) => charge.paid && charge.amount > charge.amount_refunded);
  if (paid.length === 0) {
    return charges.some((charge) => charge.refunded)
      ? { outcome: "void", reason: "refunded" }
      : { outcome: "wait" };
  }
  if (await hasPaidForAnotherWorkspace(stripe, referee.customerId, paid)) {
    return { outcome: "void", reason: "card_used_before" };
  }
  if (referee.status === "canceled") return { outcome: "void", reason: "left" };

  const firstPaidAt = Math.min(...paid.map((charge) => charge.created)) * 1000;
  const hasStayed = now.getTime() - firstPaidAt >= REFERRAL_STAY_DAYS * DAY_MS;
  return { outcome: hasStayed && referee.status === "active" ? "stayed" : "wait" };
}

/** Stripe gives a card the same fingerprint for every customer who pays with it. */
async function hasPaidForAnotherWorkspace(
  stripe: Stripe,
  customerId: string,
  charges: Stripe.Charge[],
): Promise<boolean> {
  const cards = new Set(
    charges.flatMap((charge) => charge.payment_method_details?.card?.fingerprint ?? []),
  );
  for (const card of cards) {
    const { data: others } = await stripe.charges.search({
      query:
        `payment_method_details.card.fingerprint:"${card}" AND status:"succeeded" ` +
        `AND -customer:"${customerId}"`,
      limit: 1,
    });
    if (others.length > 0) return true;
  }
  return false;
}
