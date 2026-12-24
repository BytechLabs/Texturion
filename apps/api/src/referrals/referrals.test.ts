/**
 * #399 — the plumbing around the referral decision.
 *
 * The decision itself is tested in packages/shared. What matters here is the
 * two things this layer promises, both of which are about NOT breaking
 * something more important than a referral:
 *
 *  1. A bad code never blocks a signup. A customer who arrives without
 *     attribution is a customer we still have.
 *  2. Referral bookkeeping never fails a text that already went out.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Stripe } from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as stripeModule from "../billing/stripe";
import { completeEnv } from "../test/support";
import {
  attributeReferral,
  ensureReferralCode,
  payReferralMonths,
  qualifyReferral,
} from "./referrals";

const env = completeEnv();
const COMPANY = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const REFERRER = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";

interface RpcCall {
  fn: string;
  args: Record<string, unknown>;
}

function fakeDb(options: {
  facts?: unknown;
  record?: string;
  qualify?: unknown;
  qualifyError?: string;
  existingCode?: string | null;
  updateReturns?: unknown[];
} = {}) {
  const calls: RpcCall[] = [];
  return {
    calls,
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "referral_claim_facts") {
        return { data: options.facts ?? null, error: null };
      }
      if (fn === "record_referral") {
        return { data: { outcome: options.record ?? "recorded" }, error: null };
      }
      if (fn === "qualify_referral") {
        if (options.qualifyError) {
          return { data: null, error: { message: options.qualifyError } };
        }
        return { data: options.qualify ?? { outcome: "noop" }, error: null };
      }
      return { data: null, error: null };
    }),
    from: () => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({
            data:
              options.existingCode === undefined
                ? [{ referral_code: null }]
                : [{ referral_code: options.existingCode }],
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          is: () => ({
            select: async () => ({
              data: options.updateReturns ?? [{ referral_code: "ABCDEFGH" }],
              error: null,
            }),
          }),
        }),
      }),
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("#399 ensureReferralCode", () => {
  it("returns the existing code without minting another", async () => {
    const db = fakeDb({ existingCode: "HJKMNPQR" });
    await expect(ensureReferralCode(db, COMPANY)).resolves.toBe("HJKMNPQR");
  });

  it("mints one on first use", async () => {
    // Lazy rather than at company creation: most workspaces never open the
    // referral screen, and a column populated for everybody is one that has to
    // be backfilled and kept unique for no reason.
    const db = fakeDb({ existingCode: null });
    const code = await ensureReferralCode(db, COMPANY);
    expect(code).toHaveLength(8);
  });
});

describe("#399 attributeReferral", () => {
  const facts = {
    referrer_company_id: REFERRER,
    referee_is_referrer: false,
    referee_was_customer: false,
    referee_already_referred: false,
  };

  it("records a genuine referral", async () => {
    const db = fakeDb({ facts });
    const result = await attributeReferral(db, {
      rawCode: "hjkm-npqr",
      refereeCompanyId: COMPANY,
    });
    expect(result.recorded).toBe(true);
    // Normalised before it reaches the database: the link may have been typed
    // from something read aloud.
    const facts_call = (db.calls as RpcCall[]).find(
      (c) => c.fn === "referral_claim_facts",
    );
    expect(facts_call?.args.p_code).toBe("HJKMNPQR");
  });

  it("refuses a mistyped code WITHOUT touching the database", async () => {
    // The alphabet excludes every confusable character precisely so a code
    // containing one is known to be wrong. Guessing at a neighbour could credit
    // a stranger's referral to somebody who never made it.
    const db = fakeDb({ facts });
    const result = await attributeReferral(db, {
      rawCode: "ABCDEFGO",
      refereeCompanyId: COMPANY,
    });
    expect(result).toEqual({ recorded: false, refusal: "not_a_code" });
    expect(db.calls).toHaveLength(0);
  });

  it("returns a refusal for an unknown code rather than raising", async () => {
    // A signup blocked on a typo is a customer we do not have.
    const db = fakeDb({ facts: null });
    await expect(
      attributeReferral(db, {
        rawCode: "HJKMNPQR",
        refereeCompanyId: COMPANY,
        }),
    ).resolves.toEqual({ recorded: false, refusal: "unknown_code" });
  });

  it.each([
    ["self_referral", { referee_is_referrer: true }],
    ["not_new", { referee_was_customer: true }],
  ])("refuses %s before writing anything", async (refusal, fact) => {
    const db = fakeDb({ facts: { ...facts, ...fact } });
    await expect(
      attributeReferral(db, { rawCode: "HJKMNPQR", refereeCompanyId: COMPANY }),
    ).resolves.toEqual({ recorded: false, refusal });
    expect((db.calls as RpcCall[]).some((c) => c.fn === "record_referral")).toBe(false);
  });

  it("reports the database's answer when it loses the insert race", async () => {
    // Two signups claiming the same referee both pass the decision; the unique
    // index decides, and the loser is told so rather than reporting success.
    const db = fakeDb({ facts, record: "already_referred" });
    const result = await attributeReferral(db, {
      rawCode: "HJKMNPQR",
      refereeCompanyId: COMPANY,
    });
    expect(result).toEqual({ recorded: false, refusal: "already_referred" });
  });
});

const NOW = new Date("2026-12-24T15:00:00Z");
const DAY = 24 * 60 * 60;
const COUPON = env.STRIPE_REFERRAL_MONTH_COUPON_ID!;

function daysAgo(days: number): number {
  return NOW.getTime() / 1000 - days * DAY;
}

/** The new business's first payment, on its own card. */
function charge(overrides: Record<string, unknown> = {}) {
  return {
    paid: true,
    amount: 2900,
    amount_refunded: 0,
    refunded: false,
    disputed: false,
    created: daysAgo(31),
    payment_method_details: { card: { fingerprint: "card_a" } },
    ...overrides,
  };
}

function due(overrides: Record<string, unknown> = {}) {
  return {
    referral_id: "ref-1",
    referrer_subscription_id: "sub_referrer",
    referee_subscription_id: "sub_referee",
    referee_customer_id: "cus_referee",
    referee_status: "active",
    referrer_due: true,
    referee_due: false,
    ...overrides,
  };
}

/** Stripe with subscriptions that keep the discounts and metadata written to them. */
function stripeWith(options: {
  charges?: unknown[];
  sameCardElsewhere?: boolean;
  priceId?: string;
  status?: string;
  waitingCoupon?: string;
  metadata?: Record<string, string>;
} = {}) {
  const updates: { id: string; params: Stripe.SubscriptionUpdateParams }[] = [];
  const discounts: Record<string, unknown[]> = {};
  const metadata: Record<string, Record<string, string>> = {};
  const discountOf = (coupon: unknown) => ({ id: "di_1", source: { type: "coupon", coupon } });
  const api = {
    charges: {
      list: vi.fn(async () => ({ data: options.charges ?? [charge()] })),
      search: vi.fn(async (_params: { query: string }) => ({
        data: options.sameCardElsewhere === true ? [charge()] : [],
      })),
    },
    subscriptions: {
      retrieve: vi.fn(async (id: string) => ({
        id,
        status: options.status ?? "active",
        metadata: metadata[id] ?? options.metadata ?? {},
        items: {
          data: [
            {
              id: "si_plan",
              price: { id: options.priceId ?? env.STRIPE_STARTER_PRICE_ID },
              discounts:
                discounts[id] ?? (options.waitingCoupon ? [discountOf(options.waitingCoupon)] : []),
            },
            { id: "si_usage", price: { id: env.STRIPE_STARTER_OVERAGE_PRICE_ID } },
          ],
        },
      })),
      update: vi.fn(async (id: string, params: Stripe.SubscriptionUpdateParams) => {
        updates.push({ id, params });
        discounts[id] = [discountOf(COUPON)];
        metadata[id] = params.metadata as Record<string, string>;
        return {};
      }),
    },
  };
  return { api: api as unknown as Stripe, updates, search: api.charges.search };
}

function dueDb(rows: unknown[], stampError?: string) {
  const calls: RpcCall[] = [];
  const db = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "referral_months_due") return { data: rows, error: null };
      if (fn === "qualify_referral") {
        return { data: { outcome: "qualified", referral_id: "ref-1" }, error: null };
      }
      if (fn === "stamp_referral_reward" && stampError) {
        return { data: null, error: { message: stampError } };
      }
      return { data: null, error: null };
    }),
  };
  return {
    db: db as unknown as SupabaseClient,
    stamped: () =>
      calls
        .filter((c) => c.fn === "stamp_referral_reward")
        .map((c) => `${String(c.args.p_referral_id)}:${String(c.args.p_side)}`),
    voided: () =>
      calls.filter((c) => c.fn === "void_referral").map((c) => c.args.p_reason),
    calls,
  };
}

describe("a referral's free months", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function useStripe(stripe: ReturnType<typeof stripeWith>) {
    vi.spyOn(stripeModule, "getStripe").mockReturnValue(stripe.api);
    return stripe;
  }

  it("pays the referrer once the new business has paid and stayed 30 days", async () => {
    const stripe = useStripe(stripeWith());
    const { db, stamped } = dueDb([due()]);
    await payReferralMonths(env, db, NOW);
    expect(stripe.updates).toEqual([
      {
        id: "sub_referrer",
        // The plan's own line only: usage beyond the plan is still charged.
        params: {
          items: [{ id: "si_plan", discounts: [{ coupon: COUPON }] }],
          metadata: { referral_reward: "ref-1:referrer" },
        },
      },
    ]);
    expect(stamped()).toEqual(["ref-1:referrer"]);
  });

  it("gives the new business its month at once and makes the referrer wait", async () => {
    const stripe = useStripe(stripeWith({ charges: [charge({ created: daysAgo(2) })] }));
    const { db, stamped, voided } = dueDb([due({ referee_due: true })]);
    await payReferralMonths(env, db, NOW);
    expect(stripe.updates.map((update) => update.id)).toEqual(["sub_referee"]);
    expect(stamped()).toEqual(["ref-1:referee"]);
    expect(voided()).toEqual([]);
  });

  it.each([
    ["disputed", { charges: [charge({ disputed: true })] }, "active"],
    [
      "refunded",
      { charges: [charge({ refunded: true, amount_refunded: 2900 })] },
      "active",
    ],
    ["card_used_before", { sameCardElsewhere: true }, "active"],
    ["left", {}, "canceled"],
  ])("pays nobody when it was %s", async (reason, options, status) => {
    const stripe = useStripe(stripeWith(options));
    const { db, stamped, voided } = dueDb([
      due({ referee_due: true, referee_status: status }),
    ]);
    await payReferralMonths(env, db, NOW);
    expect(voided()).toEqual([reason]);
    expect(stamped()).toEqual([]);
    expect(stripe.updates).toEqual([]);
  });

  it("asks Stripe whether the card has paid under any other customer", async () => {
    const stripe = useStripe(stripeWith());
    await payReferralMonths(env, dueDb([due()]).db, NOW);
    expect(stripe.search).toHaveBeenCalledExactlyOnceWith({
      query:
        'payment_method_details.card.fingerprint:"card_a" AND status:"succeeded" ' +
        'AND -customer:"cus_referee"',
      limit: 1,
    });
  });

  it.each([
    ["nothing has been paid yet", { charges: [] }, "active"],
    ["the new business is behind on its bill", {}, "past_due"],
    ["the new business is paused", {}, "paused"],
  ])("waits when %s", async (_why, options, status) => {
    const stripe = useStripe(stripeWith(options));
    const { db, stamped, voided } = dueDb([due({ referee_status: status })]);
    await payReferralMonths(env, db, NOW);
    expect(stripe.updates).toEqual([]);
    expect(stamped()).toEqual([]);
    expect(voided()).toEqual([]);
  });

  it.each([
    ["a prepaid year", { waitingCoupon: env.STRIPE_PREPAID_YEAR_COUPON_ID }],
    ["a paused plan", { priceId: env.STRIPE_PAUSE_PRICE_ID }],
    ["an unpaid bill", { status: "past_due" }],
  ])("keeps the month owed behind %s", async (_why, options) => {
    const stripe = useStripe(stripeWith(options));
    const { db, stamped } = dueDb([due()]);
    await payReferralMonths(env, db, NOW);
    expect(stripe.updates).toEqual([]);
    expect(stamped()).toEqual([]);
  });

  it("pays a second referral's month after the first has been used", async () => {
    const stripe = useStripe(stripeWith());
    const { db, stamped } = dueDb([due(), due({ referral_id: "ref-2" })]);
    await payReferralMonths(env, db, NOW);
    expect(stripe.updates).toHaveLength(1);
    expect(stamped()).toEqual(["ref-1:referrer"]);
  });

  it("records a month Stripe already took instead of giving it twice", async () => {
    const stripe = useStripe(stripeWith());
    const failing = dueDb([due()], "connection reset");
    await payReferralMonths(env, failing.db, NOW);
    const retry = dueDb([due()]);
    await payReferralMonths(env, retry.db, NOW);
    expect(stripe.updates).toHaveLength(1);
    expect(retry.stamped()).toEqual(["ref-1:referrer"]);
  });

  it("goes on to the next referral when one fails", async () => {
    const stripe = useStripe(stripeWith());
    vi.mocked(stripe.api.charges.list).mockRejectedValueOnce(new Error("Stripe is down"));
    const { db, stamped } = dueDb([due(), due({ referral_id: "ref-2" })]);
    await payReferralMonths(env, db, NOW);
    expect(stamped()).toEqual(["ref-2:referrer"]);
  });

  it("does nothing until the coupon is set up", async () => {
    const stripe = useStripe(stripeWith());
    const { db, calls } = dueDb([due()]);
    await payReferralMonths({ ...env, STRIPE_REFERRAL_MONTH_COUPON_ID: undefined }, db, NOW);
    expect(calls).toEqual([]);
    expect(stripe.updates).toEqual([]);
  });

  it("looks only at the referral that was just earned", async () => {
    useStripe(stripeWith());
    const { db, calls } = dueDb([]);
    await qualifyReferral(env, db, COMPANY);
    expect(calls.map((c) => [c.fn, c.args.p_referral_id])).toEqual([
      ["qualify_referral", undefined],
      ["referral_months_due", "ref-1"],
    ]);
  });

  it("does nothing for a referral that isn't earned yet", async () => {
    const db = fakeDb({ qualify: { outcome: "not_yet" } });
    await qualifyReferral(env, db, COMPANY);
    expect((db.calls as RpcCall[]).map((c) => c.fn)).toEqual(["qualify_referral"]);
  });

  it("never fails the text it runs behind", async () => {
    const db = fakeDb({ qualifyError: "connection reset" });
    await expect(qualifyReferral(env, db, COMPANY)).resolves.toBeUndefined();
  });
});
