import { CircleMinus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";

import {
  billingCurrencyOf,
  formatMoney,
  highestQuotePrice,
  lowestQuotePrice,
  parseMoneyInputToCents,
  QUOTE_OPTION_NAME_MAX,
  QUOTE_OPTIONS_MAX,
} from "@loonext/shared";
import type { Locale, QuoteOption } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import type { Quote } from "@/lib/api/quotes";
import { cn } from "@/lib/utils";

/** One price as it is typed. The name is only asked for once there are several. */
export interface TypedPrice {
  id: number;
  name: string;
  amount: string;
}

export const ONE_PRICE: readonly TypedPrice[] = [{ id: 0, name: "", amount: "" }];

type Priced = Pick<Quote, "amount_cents" | "currency" | "options" | "chosen_option">;

/** The prices they can still pick from. Once one is picked, the quote is that one. */
const onOffer = (quote: Pick<Quote, "options" | "chosen_option">) =>
  quote.chosen_option === undefined || quote.chosen_option === null ? quote.options : null;

const moneyIn = (quote: Pick<Quote, "currency">, t: Translate) => {
  const currency = billingCurrencyOf(quote.currency);
  // An amount stays in one piece where the line has to wrap.
  return (cents: number) => formatMoney(cents, currency, currency, t.locale).replaceAll(" ", "\u00A0");
};

/** What they are choosing between, to read out when they ring. */
export function pricesOnOffer(quote: Priced, t: Translate): { name: string; amount: string }[] | undefined {
  const money = moneyIn(quote, t);
  return onOffer(quote)?.map((option) => ({ name: option.name, amount: money(option.amount_cents) }));
}

/** "$450", or "$450 to $2,100" while they can still pick. */
export function quotePrice(quote: Priced, t: Translate): string {
  const options = onOffer(quote);
  return priceRange(quote.amount_cents, options ? highestQuotePrice(options) : null, quote.currency, t);
}

export function priceRange(low: number, high: number | null, currency: string | null, t: Translate): string {
  const money = moneyIn({ currency: billingCurrencyOf(currency) }, t);
  return high !== null && high > low ? t("quotes.priceRange", { low: money(low), high: money(high) }) : money(low);
}

export function pricesOf(quote: Pick<Quote, "amount_cents" | "options" | "chosen_option">): TypedPrice[] {
  const typed = (cents: number) => (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
  return onOffer(quote)?.map((option, id) => ({ id, name: option.name, amount: typed(option.amount_cents) }))
    ?? [{ id: 0, name: "", amount: typed(quote.amount_cents) }];
}

export interface ReadPrices {
  /** Null until every price has an amount. */
  amountCents: number | null;
  options: QuoteOption[] | null;
  /** What is still missing, in the order it is asked for. */
  missing: "quotes.needAmount" | "quotes.needPriceNames" | null;
}

export function readPrices(prices: readonly TypedPrice[], locale: Locale): ReadPrices {
  const options = prices.map((price) => ({
    name: price.name.trim(),
    amount_cents: parseMoneyInputToCents(price.amount, locale) ?? 0,
  }));
  const priced = options.every((option) => option.amount_cents > 0);
  const several = options.length > 1;
  let missing: ReadPrices["missing"] = null;
  if (!priced) missing = "quotes.needAmount";
  else if (several && options.some((option) => option.name === "")) missing = "quotes.needPriceNames";
  return { amountCents: priced ? lowestQuotePrice(options) : null, options: several ? options : null, missing };
}

/** The amount, or two or three named ones the customer picks from (D282). */
export function QuotePrices({ id, labelClassName, prices, onChange }: {
  id: string;
  /** As the other labels of the form it is in. */
  labelClassName?: string;
  prices: readonly TypedPrice[];
  onChange: (prices: TypedPrice[]) => void;
}) {
  const t = useT();
  const several = prices.length > 1;
  const list = useRef<HTMLDivElement>(null);
  const count = useRef(prices.length);
  useEffect(() => {
    // The first price is the one with an amount and no name yet.
    if (count.current === 1 && prices.length === 2) list.current?.querySelector("textarea")?.focus();
    count.current = prices.length;
  }, [prices.length]);

  const change = (at: number, part: Partial<TypedPrice>) =>
    onChange(prices.map((price, index) => (index === at ? { ...price, ...part } : price)));

  return (
    <div>
      {several ? (
        <div ref={list} className="space-y-1.5">
          <div aria-hidden className={cn("grid grid-cols-[1fr_5.5rem_2rem] sm:grid-cols-[1fr_6.5rem_2rem] gap-2 text-sm font-medium", labelClassName)}>
            <span>{t("quotes.priceName")}</span>
            <span>{t("quotes.amountLabel")}</span>
          </div>
          {prices.map((price, index) => {
            const number = String(index + 1);
            return (
              <div key={price.id} className="grid grid-cols-[1fr_5.5rem_2rem] sm:grid-cols-[1fr_6.5rem_2rem] items-center gap-2">
                {/* A long name wraps, so it can be read whole before it is sent. */}
                <Textarea
                  rows={1}
                  className="min-h-9 resize-none py-1.5"
                  aria-label={t("quotes.priceNameOf", { number })}
                  autoComplete="off"
                  maxLength={QUOTE_OPTION_NAME_MAX}
                  value={price.name}
                  onChange={(event) => change(index, { name: event.target.value.replaceAll("\n", " ") })}
                />
                <Input
                  aria-label={t("quotes.priceAmountOf", { number })}
                  inputMode="decimal"
                  autoComplete="off"
                  className="tabular-nums"
                  value={price.amount}
                  onChange={(event) => change(index, { amount: event.target.value })}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("quotes.removePrice", { number })}
                  onClick={() => onChange(prices.filter((_, at) => at !== index))}
                >
                  <CircleMinus strokeWidth={1.75} aria-hidden />
                </Button>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <Label htmlFor={id} className={labelClassName}>{t("quotes.amountLabel")}</Label>
          <Input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            className={cn("tabular-nums", !labelClassName && "mt-1.5")}
            value={prices[0].amount}
            onChange={(event) => change(0, { amount: event.target.value })}
          />
        </>
      )}
      {prices.length < QUOTE_OPTIONS_MAX && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="mt-1 -ml-2"
          onClick={() => onChange([...prices, { id: Math.max(...prices.map((price) => price.id)) + 1, name: "", amount: "" }])}
        >
          <Plus strokeWidth={1.75} aria-hidden />
          {t("quotes.addPrice")}
        </Button>
      )}
    </div>
  );
}
