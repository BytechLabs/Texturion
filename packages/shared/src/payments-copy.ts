/**
 * #224 — the two payment sentences that need a money formatter.
 *
 * Separate from `payments.ts` for one mechanical reason worth stating, because
 * it looks arbitrary otherwise: `scripts/generate-parity-vectors.mjs` imports
 * the shared rules directly into Node's TypeScript stripper, which resolves
 * extension-less specifiers not at all. A module that pulls in
 * `./billing-currency` as a VALUE therefore cannot be a vector source, and the
 * payment state machine has to be one — a divergence there is somebody chased
 * for a bill they paid.
 *
 * The split lands on the right line anyway: `payments.ts` is the RULES, which
 * all three clients must agree on to the letter and which the vectors pin. This
 * file is COPY, which the vector generator's own header says is deliberately
 * out of scope — a platform is allowed to phrase things its own way.
 */

import { formatMoney } from './billing-currency';
import type { BillingCurrency } from './billing-currency';
import type { Locale } from "./locale";
import { PAYMENT_MAX_CENTS, PAYMENT_MIN_CENTS } from './payments';
import type { PaidBy, PaymentAmountProblem } from './payments';

/** The sentence a crew member reads when the amount is refused. */
/** Every catalogue key this module names. */
export type PaymentAmountKey =
  | "payments.amountTooSmall"
  | "payments.amountTooLarge"
  | "payments.amountNotWhole";

/** The reader's resolver. */
export type SayPaymentAmount = (key: PaymentAmountKey) => string;

export function paymentAmountProblemCopy(
  problem: PaymentAmountProblem,
  currency: BillingCurrency,
  /**
   * #228 — the reader's resolver.
   *
   * The API passes an English one: this refusal leaves as an `ApiError`
   * message, so it is on the wire and a client built last month renders it
   * verbatim. The three clients check the same rule locally before the round
   * trip and pass the reader's — which is the copy a person actually sees,
   * because the local check fires first.
   */
  say: SayPaymentAmount,
  locale: Locale = "en",
): string {
  switch (problem) {
    case "too_small": {
      return say("payments.amountTooSmall").replace(
        "{amount}",
        formatMoney(PAYMENT_MIN_CENTS, currency, currency, locale),
      );
    }
    case "too_large": {
      return say("payments.amountTooLarge").replace(
        "{amount}",
        formatMoney(PAYMENT_MAX_CENTS, currency, currency, locale),
      );
    }
    case "not_whole": {
      return say("payments.amountNotWhole");
    }
  }
}

/**
 * The text the customer receives.
 *
 * Composed HERE and used by the API, so the composer's preview on all three
 * clients is the message that actually goes out rather than an approximation of
 * it. The shape is fixed and short for three reasons that are all the same
 * reason — this is an SMS somebody reads on a lock screen:
 *
 *   THE BUSINESS NAME IS FIRST. A payment link from an unnamed sender is a
 *   phishing text, and the customer is right to think so.
 *   THE AMOUNT IS SECOND. Nobody should have to open a link to find out what
 *   they are being asked for.
 *   THE LINK IS LAST, on its own line, so every phone linkifies the whole of it.
 *
 * No "click here", no urgency, no shortened domain: all three are what a
 * carrier's spam filter and a homeowner's instinct are both looking for.
 */
/**
 * #228 — the sentence around the money, in the customer's language.
 *
 * A TABLE rather than a template with a locale branch, for the same reason
 * every other two-language table here is one: `Record<Locale, …>` means a new
 * language cannot be added without answering for this string.
 */
const PAYMENT_SMS: Record<Locale, (business: string, amount: string, description: string, url: string) => string> = {
  en: (business, amount, description, url) =>
    `${business}: ${amount} for ${description}.\n` +
    `Pay securely here:\n${url}`,
  "fr-CA": (business, amount, description, url) =>
    `${business} : ${amount} pour ${description}.\n` +
    `Payez en toute sécurité ici :\n${url}`,
};

export function paymentRequestSms(args: {
  businessName: string;
  amountCents: number;
  currency: BillingCurrency;
  description: string;
  url: string;
  /**
   * The CUSTOMER's language, resolved from their own field then the
   * workspace's — `resolveLocale`, the same ladder every other automated text
   * uses. Required rather than defaulted: a send site that has not thought
   * about which language it is texting in is the defect this parameter exists
   * to make impossible.
   */
  locale: Locale;
}): string {
  const amount = formatMoney(args.amountCents, args.currency, args.currency, args.locale);
  const description = args.description.trim();
  return PAYMENT_SMS[args.locale](
    args.businessName.trim(),
    amount,
    description,
    args.url,
  );
}

const PAYMENT_REMINDER_SMS: typeof PAYMENT_SMS = {
  en: (business, amount, description, url) =>
    `${business}: a reminder that ${amount} for ${description} is still unpaid.\n` +
    `Pay securely here:\n${url}`,
  "fr-CA": (business, amount, description, url) =>
    `${business} : un rappel que ${amount} pour ${description} reste à payer.\n` +
    `Payez en toute sécurité ici :\n${url}`,
};

const PAYMENT_REMINDER_WITHOUT_LINK_SMS: Record<Locale, (business: string, amount: string, description: string) => string> = {
  en: (business, amount, description) =>
    `${business}: a reminder that ${amount} for ${description} is still unpaid. ` +
    `If you've already paid, let us know here.`,
  "fr-CA": (business, amount, description) =>
    `${business} : un rappel que ${amount} pour ${description} reste à payer. ` +
    `Si c'est déjà payé, dites-le-nous ici.`,
};

/** A nudge about money still owed. A business that can't take cards has no link to send. */
export function paymentReminderSms(
  args: Omit<Parameters<typeof paymentRequestSms>[0], "url"> & { url: string | null },
): string {
  const amount = formatMoney(args.amountCents, args.currency, args.currency, args.locale);
  const business = args.businessName.trim();
  const description = args.description.trim();
  return args.url === null
    ? PAYMENT_REMINDER_WITHOUT_LINK_SMS[args.locale](business, amount, description)
    : PAYMENT_REMINDER_SMS[args.locale](business, amount, description, args.url);
}

const RECEIPT_WAY: Record<Locale, Partial<Record<PaidBy, string>>> = {
  en: { card: "by card", cash: "in cash", cheque: "by cheque", transfer: "by transfer" },
  "fr-CA": { card: "par carte", cash: "en argent comptant", cheque: "par chèque", transfer: "par virement" },
};

const RECEIPT_SMS: Record<Locale, (business: string, amount: string, description: string, paid: string) => string> = {
  en: (business, amount, description, paid) =>
    `Receipt from ${business}: ${amount} paid ${paid} (${description}). Thank you!`,
  "fr-CA": (business, amount, description, paid) =>
    `Reçu de ${business} : ${amount} payés ${paid} (${description}). Merci!`,
};

/** The day money came in, where the business is. */
export function paidOn(paidAt: string, timeZone: string, locale: Locale): string {
  return new Date(paidAt).toLocaleDateString(locale === "en" ? "en-US" : locale, { dateStyle: "long", timeZone });
}

/** What a business texts a customer who asks for a receipt. */
export function paymentReceiptSms(
  args: Omit<Parameters<typeof paymentRequestSms>[0], "url"> & { paidBy: PaidBy | null; paidAt: string; timeZone: string },
): string {
  const way = args.paidBy ? RECEIPT_WAY[args.locale][args.paidBy] : undefined;
  const day = paidOn(args.paidAt, args.timeZone, args.locale);
  const on = args.locale === "en" ? `on ${day}` : `le ${day}`;
  return RECEIPT_SMS[args.locale](
    args.businessName.trim(),
    formatMoney(args.amountCents, args.currency, args.currency, args.locale),
    args.description.trim(),
    way ? `${way} ${on}` : on,
  );
}
