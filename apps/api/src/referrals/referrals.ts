import { decideReferral, isReferralCode, mintReferralCode, normalizeReferralCode } from '@loonext/shared';
import type { ReferralDecision } from '@loonext/shared';
import type { SupabaseClient } from "@supabase/supabase-js";

import { itemCouponIds, licensedItemOf } from "../billing/prepay";
import { getStripe, retrieveSubscription } from "../billing/stripe";
import { getDb } from "../db";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { refereeStanding } from "./referee-standing";

/**
 * #399 — referrals: minting a workspace's code, attributing a signup to one,
 * and noticing when the referee actually starts using the product.
 *
 * The decision itself is `decideReferral` in packages/shared. This file is the
 * plumbing around it: reads, writes, and the one retry that matters.
 *
 * NOTHING HERE DISTRIBUTES ANYTHING, and that is the design rather than an
 * omission. #399 is explicit that an "invite your contacts" flow would be the
 * mass-texting D4 and D11 exclude — it would turn a crew's consented customer
 * list into an acquisition funnel. The product hands the owner a link; where it
 * goes is their business.
 */

/** How many times to retry a code collision before giving up. */
const MINT_ATTEMPTS = 5;

/** On the subscription: the last referral month put on it, as `<referral id>:<side>`. */
const REWARD_METADATA_FIELD = "referral_reward";

/** One row of `referral_months_due`. */
interface DueReferral {
  referral_id: string;
  referrer_subscription_id: string;
  referee_subscription_id: string;
  referee_customer_id: string;
  referee_status: string | null;
  referrer_due: boolean;
  referee_due: boolean;
}

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

/**
 * This workspace's referral code, minting one the first time it is asked for.
 *
 * Lazy rather than at company creation: most workspaces will never look at the
 * referral screen, and a column that is populated for everybody is a column
 * that has to be backfilled and kept unique for no reason. The first person to
 * open the screen gets one.
 *
 * The retry is not paranoia. The code is short enough to be read aloud, so the
 * space is finite and a collision is a normal event at scale rather than an
 * error — the unique index is what makes the collision safe, and this is what
 * makes it invisible.
 */
export async function ensureReferralCode(
  db: SupabaseClient,
  companyId: string,
): Promise<string> {
  const { data, error } = await db
    .from("companies")
    .select("referral_code")
    .eq("id", companyId)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  const existing = (data?.[0] as { referral_code: string | null } | undefined)
    ?.referral_code;
  if (existing) return existing;

  for (let attempt = 0; attempt < MINT_ATTEMPTS; attempt += 1) {
    const code = mintReferralCode(randomBytes);
    const { data: updated, error: updateError } = await db
      .from("companies")
      .update({ referral_code: code })
      // Only if nobody won the race in between: two tabs opening the screen at
      // once must not produce two codes, one of which is then unreachable.
      .eq("id", companyId)
      .is("referral_code", null)
      .select("referral_code");
    if (!updateError && (updated ?? []).length > 0) return code;

    // A unique violation means somebody else has this code; anything else and
    // the row already had one, so read it back rather than looping.
    if (updateError && !/duplicate key|unique/i.test(updateError.message)) {
      throw new Error(`referral code mint failed: ${updateError.message}`);
    }
    if (!updateError) {
      const { data: raced } = await db
        .from("companies")
        .select("referral_code")
        .eq("id", companyId)
        .limit(1);
      const won = (raced?.[0])
        ?.referral_code;
      if (won) return won;
    }
  }
  throw new Error(`referral code mint failed after ${MINT_ATTEMPTS} attempts`);
}

export interface ReferralAttribution {
  recorded: boolean;
  refusal?: ReferralDecision["refusal"] | "not_a_code";
}

/**
 * Attribute a brand-new workspace to a referral code, if the code earns it.
 *
 * NEVER THROWS ON A BAD CODE, and never blocks the caller. A signup that
 * proceeds without attribution is a customer we still have; a signup that 500s
 * because somebody mistyped eight characters is one we do not. Every refusal is
 * a returned value, and the only thing that raises here is a database that is
 * actually broken.
 */
export async function attributeReferral(
  db: SupabaseClient,
  args: {
    rawCode: string;
    refereeCompanyId: string;
  },
): Promise<ReferralAttribution> {
  const code = normalizeReferralCode(args.rawCode);
  // A mistyped code is rejected rather than guessed at: the alphabet excludes
  // every confusable character precisely so a code containing one is known to
  // be wrong, and mapping it onto a neighbour could credit a stranger.
  if (!isReferralCode(code)) return { recorded: false, refusal: "not_a_code" };

  const { data, error } = await db.rpc("referral_claim_facts", {
    p_code: code,
    p_referee_company: args.refereeCompanyId,
  });
  if (error) throw new Error(`referral_claim_facts failed: ${error.message}`);

  const facts = data as {
    referrer_company_id: string;
    referee_is_referrer: boolean;
    referee_was_customer: boolean;
    referee_already_referred: boolean;
  } | null;

  const decision = decideReferral({
    referrerCompanyId: facts?.referrer_company_id ?? null,
    refereeIsReferrer: facts?.referee_is_referrer ?? false,
    refereeWasCustomer: facts?.referee_was_customer ?? false,
    refereeAlreadyReferred: facts?.referee_already_referred ?? false,
  });
  if (!decision.accepted) return { recorded: false, refusal: decision.refusal };

  const { data: recorded, error: recordError } = await db.rpc("record_referral", {
    p_company_id: facts?.referrer_company_id,
    p_referee_company: args.refereeCompanyId,
    p_code: code,
  });
  if (recordError) throw new Error(`record_referral failed: ${recordError.message}`);
  const outcome = (recorded as { outcome?: string } | null)?.outcome;
  return outcome === "recorded"
    ? { recorded: true }
    : { recorded: false, refusal: outcome === "self_referral" ? "self_referral" : "already_referred" };
}

/**
 * Mark the referral earned once the new business has sent a text and been answered, and
 * give it its free month. The daily job pays the referrer's.
 *
 * Never throws: it runs behind a text that has already gone out.
 */
export async function qualifyReferral(
  env: Env,
  db: SupabaseClient,
  refereeCompanyId: string,
): Promise<void> {
  try {
    const { data, error } = await db.rpc("qualify_referral", {
      p_referee_company: refereeCompanyId,
    });
    if (error) throw new Error(`qualify_referral failed: ${error.message}`);
    const row = data as { outcome: string; referral_id?: string } | null;
    if (row?.outcome === "qualified" && row.referral_id) {
      await payReferralMonths(env, db, new Date(), row.referral_id);
    }
  } catch (error) {
    void reportHandledFailure(env, "referral-qualification", error, {
      ids: { refereeCompanyId },
    });
  }
}

/**
 * Pay the free months that are due, for one referral or for all of them.
 *
 * Every referral is checked against the new business's payments first, and one that turns
 * out not to count is voided instead. A month that can't be paid today stays owed, and
 * the daily job tries again.
 */
export async function payReferralMonths(
  env: Env,
  db: SupabaseClient,
  now: Date,
  referralId?: string,
): Promise<void> {
  const coupon = env.STRIPE_REFERRAL_MONTH_COUPON_ID;
  if (!coupon) return;

  const { data, error } = await db.rpc("referral_months_due", {
    p_now: now.toISOString(),
    p_referral_id: referralId ?? null,
  });
  if (error) throw new Error(`referral_months_due failed: ${error.message}`);

  const stripe = getStripe(env);
  for (const referral of (data ?? []) as DueReferral[]) {
    try {
      const standing = await refereeStanding(
        stripe,
        { customerId: referral.referee_customer_id, status: referral.referee_status },
        now,
      );
      if (standing.outcome === "void") {
        const { error: voidError } = await db.rpc("void_referral", {
          p_referral_id: referral.referral_id,
          p_reason: standing.reason,
        });
        if (voidError) throw new Error(`void_referral failed: ${voidError.message}`);
        continue;
      }
      if (referral.referee_due) {
        await payMonth(env, db, coupon, {
          referralId: referral.referral_id,
          side: "referee",
          subscriptionId: referral.referee_subscription_id,
        });
      }
      if (referral.referrer_due && standing.outcome === "stayed") {
        await payMonth(env, db, coupon, {
          referralId: referral.referral_id,
          side: "referrer",
          subscriptionId: referral.referrer_subscription_id,
        });
      }
    } catch (error_) {
      void reportHandledFailure(env, "referral-reward", error_, {
        ids: { referralId: referral.referral_id },
      });
    }
  }
}

/** The daily job. */
export async function runReferralMonthsJob(env: Env, now: Date): Promise<void> {
  await payReferralMonths(env, getDb(env), now);
}

/**
 * Take 100% off the next bill for the plan. The coupon sits on the plan's own line, so
 * usage beyond the plan is still charged.
 *
 * Writing a discount replaces what is on that line, and a free month on a plan that is
 * already free is wasted. So while any discount is waiting there, such as a prepaid year
 * or another referral's month, this one stays owed.
 */
async function payMonth(
  env: Env,
  db: SupabaseClient,
  coupon: string,
  month: { referralId: string; side: "referrer" | "referee"; subscriptionId: string },
): Promise<void> {
  const stripe = getStripe(env);
  const subscription = await retrieveSubscription(stripe, month.subscriptionId);
  const planItem = licensedItemOf(env, subscription);
  if (subscription.status !== "active" || !planItem) return;

  const reward = `${month.referralId}:${month.side}`;
  // Stripe took the month but recording it failed last time.
  const isAlreadyOnPlan = subscription.metadata[REWARD_METADATA_FIELD] === reward;
  if (!isAlreadyOnPlan) {
    if (itemCouponIds(planItem).length > 0) return;
    await stripe.subscriptions.update(
      subscription.id,
      {
        items: [{ id: planItem.id, discounts: [{ coupon }] }],
        metadata: { [REWARD_METADATA_FIELD]: reward },
      },
      { idempotencyKey: `referral_reward:${reward}` },
    );
  }

  const { error } = await db.rpc("stamp_referral_reward", {
    p_referral_id: month.referralId,
    p_side: month.side,
    p_coupon_id: coupon,
  });
  if (error) throw new Error(`stamp_referral_reward failed: ${error.message}`);
}
