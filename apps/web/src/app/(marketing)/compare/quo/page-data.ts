import type {
  LedgerColumn,
  LedgerTableRow,
} from "@/components/marketing/compare/ledger-table";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { compareQuoCopy } from "@/i18n/marketing/compare-quo";
import {
  EXTRA_NUMBER_CURRENCY,
  EXTRA_NUMBER_MONTHLY_CENTS,
  formatMoney,
  PLAN_PRICE_CENTS,
} from "@loonext/shared";

import {
  COMPARE_VERIFIED_ON,
  compareAsOf,
} from "../verification";

export const QUO_SEAT_PRICING = {
  perUserMonthly: 19,
  minimumSeats: 1,
} as const;

/** Both columns are in US dollars, and French always says so: "29 $ US". */
const usd = (cents: number, locale: MarketingLocale) =>
  formatMoney(cents, "usd", locale === "fr-CA" ? "cad" : "usd", locale);

/** Fills in what a second number costs on Starter, the plan these pages compare. */
export const withExtraNumberPrice = (text: string, locale: MarketingLocale) =>
  text.replace(
    "{extra}",
    formatMoney(
      EXTRA_NUMBER_MONTHLY_CENTS.starter,
      EXTRA_NUMBER_CURRENCY,
      locale === "fr-CA" ? "cad" : "usd",
      locale,
    ),
  );

export function quoColumns(locale: MarketingLocale = "en"): LedgerColumn[] {
  const copy = compareQuoCopy(locale);
  return [
    { label: copy.colLoonext, highlight: true },
    { label: copy.colRival, sub: compareAsOf(locale) },
  ];
}

export function quoRows(locale: MarketingLocale = "en"): LedgerTableRow[] {
  const c = compareQuoCopy(locale);
  return [
    {
      label: c.seatsLabel,
      cells: [
        { value: c.seatsOursValue, note: c.seatsOursNote },
        { value: c.seatsRivalValue, note: c.seatsRivalNote },
      ],
    },
    {
      label: c.workloadLabel,
      cells: [
        { value: c.workloadOursValue, note: c.workloadOursNote },
        { value: c.workloadRivalValue, note: c.workloadRivalNote },
      ],
    },
    {
      label: c.numberLabel,
      cells: [
        {
          value: withExtraNumberPrice(c.numberOursValue, locale),
          note: c.numberOursNote,
        },
        { value: c.numberRivalValue },
      ],
    },
    {
      label: c.carrierLabel,
      cells: [
        { value: c.carrierOursValue, note: c.carrierOursNote },
        { value: c.carrierRivalValue, note: c.carrierRivalNote },
      ],
    },
    {
      label: c.callsLabel,
      cells: [
        { value: c.callsOursValue, note: c.callsOursNote },
        { value: c.callsRivalValue, note: c.callsRivalNote },
      ],
    },
    {
      label: c.canadaLabel,
      cells: [
        { value: c.canadaOursValue, note: c.canadaOursNote },
        { value: c.canadaRivalValue, note: c.canadaRivalNote },
      ],
    },
    {
      label: c.voicemailLabel,
      cells: [
        { value: c.voicemailOursValue, note: c.voicemailOursNote },
        { value: c.voicemailRivalValue, note: c.voicemailRivalNote },
      ],
    },
    {
      label: c.aiLabel,
      cells: [
        { value: c.aiOursValue, note: c.aiOursNote },
        { value: c.aiRivalValue, note: c.aiRivalNote },
      ],
    },
    {
      label: c.totalLabel,
      total: true,
      cells: [
        usd(PLAN_PRICE_CENTS.usd.starter, locale),
        { value: `~${usd(5900, locale)}`, note: c.totalRivalNote },
      ],
    },
  ];
}

export function quoFootnote(locale: MarketingLocale = "en"): string {
  return compareQuoCopy(locale).footnote.replace("{date}", COMPARE_VERIFIED_ON);
}

export const QUO_COLUMNS = quoColumns();
export const QUO_ROWS = quoRows();
export const QUO_FOOTNOTE = quoFootnote();
