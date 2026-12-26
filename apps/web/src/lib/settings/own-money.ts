import { DEFAULT_LOCALE } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";

/**
 * #522: money in the currency the workspace is charged in. The amount and its currency both
 * come from GET /v1/usage, so they can't disagree.
 */
export function ownMoney(
  cents: number,
  currency: BillingCurrency = "usd",
  locale: string = DEFAULT_LOCALE,
): string {
  return (cents / 100).toLocaleString(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    // A Canadian reading their own invoice should see "$40.00", not "CA$40.00" —
    // the qualifier belongs on a foreign price, and this is their own money.
    currencyDisplay: "narrowSymbol",
  });
}
