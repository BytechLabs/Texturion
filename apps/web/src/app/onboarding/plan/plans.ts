import { DEFAULT_LOCALE, formatMoney, PLAN_PRICE_CENTS } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";

import { makeTranslate } from "@/i18n/translate";
import type { Translate } from "@/i18n/translate";
import { PLAN_PRICING } from "@/lib/api/types";
import type { PlanId } from "@/lib/api/types";

/** English, for the unit tests. */
const EN = makeTranslate(DEFAULT_LOCALE);
const USD_PLAN_CURRENCIES = { starter: "usd", pro: "usd" } as const;

/** Product names, identical in both languages. */
const PLAN_NAMES: Record<PlanId, string> = { starter: "Starter", pro: "Pro" };

export interface PlanCard {
  id: PlanId;
  name: string;
  price: string;
  /** The two things that differ between the plans: people and numbers. */
  fits: string;
}

/** The two cards, in the reader's language and the currency each plan bills in. */
export function planCards(
  t: Translate = EN,
  currencies: Record<PlanId, BillingCurrency> = USD_PLAN_CURRENCIES,
  audience: BillingCurrency = "usd",
): PlanCard[] {
  return (["starter", "pro"] as const).map((id) => {
    const { seats, numbers } = PLAN_PRICING[id];
    return {
      id,
      name: PLAN_NAMES[id],
      price: formatMoney(PLAN_PRICE_CENTS[currencies[id]][id], currencies[id], audience, t.locale),
      fits: t(numbers === 1 ? "onboarding.planFitsOneNumber" : "onboarding.planFitsNumbers", {
        seats,
        numbers,
      }),
    };
  });
}
