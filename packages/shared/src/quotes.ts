/**
 * #287 — what a quote's status means, decided once for three clients.
 *
 * The schema deliberately does NOT hold this vocabulary: `quotes.status` is
 * `text` with a length floor, and the migration says why. Two lists, one
 * authoritative and neither saying so, is the shape that has already cost this
 * repo three rounds. This file is the one home.
 *
 * # The distinction the whole file exists for
 *
 * A quote's status as STORED and a quote's status as READ are not the same
 * thing, and conflating them is the bug waiting here. Nothing writes `expired`
 * at the moment a quote expires — no cron watches the clock, and one that did
 * would be a job that can fall behind and leave a stale row saying `sent`
 * about a price nobody honours any more.
 *
 * So expiry is DERIVED on every read, from `expires_at` against now. The
 * stored status records what a PERSON did; the effective status is what a
 * person should be told. `effectiveQuoteStatus` is the only thing any client
 * should render or count.
 *
 * # The ports are by hand
 *
 * Kotlin and Swift cannot import this, so the same rules exist twice more.
 * That is the arrangement the rest of this repo already uses, and the parity
 * vectors are what keep it from rotting.
 *
 * # The labels are KEYS
 *
 * Not English. Every sentence a client renders comes from its own catalogue —
 * a shared module that returns a finished sentence answers in the crew's
 * language regardless of the reader's, which is the whole of #228. The union
 * below is what lets `tsc` prove the web catalogue answers every one.
 */

import { formatMoney } from './billing-currency';
import type { BillingCurrency } from './billing-currency';
import type { Locale } from "./locale";
import { instantForWallClock, wallClockInZone } from "./two-clocks";


/** How long a price holds unless somebody says otherwise. */
export const QUOTE_EXPIRY_DAYS = 14;

/** One of the prices a customer can pick from (D282). */
export interface QuoteOption {
  name: string;
  amount_cents: number;
}

/** More than this is a price list, and nobody can weigh it on a phone. */
export const QUOTE_OPTIONS_MAX = 3;

export const QUOTE_OPTION_NAME_MAX = 60;

/** What a quote with several prices is counted and listed at while nobody has picked one. */
export function lowestQuotePrice(options: readonly QuoteOption[]): number {
  return Math.min(...options.map((option) => option.amount_cents));
}

export function highestQuotePrice(options: readonly QuoteOption[]): number {
  return Math.max(...options.map((option) => option.amount_cents));
}

/** What the work is called once they picked a price. The database writes the same words. */
export function chosenQuoteWork(description: string, option: QuoteOption): string {
  return `${description}: ${option.name.trim()}`;
}

/**
 * Every status a quote row may hold.
 *
 * `draft` exists because writing a quote and sending it are different acts: a
 * price typed but not sent is not an offer, and must never be counted as one
 * in a win rate or shown in the outstanding queue.
 */
export const QUOTE_STATUSES = [
  "draft",
  "sent",
  "viewed",
  "accepted",
  "declined",
  "withdrawn",
  "expired",
] as const;

export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export function isQuoteStatus(value: string): value is QuoteStatus {
  return (QUOTE_STATUSES as readonly string[]).includes(value);
}

/** The catalogue key naming each status, for whoever is rendering it. */
export type QuoteStatusKey =
  | "quotes.statusDraft"
  | "quotes.statusSent"
  | "quotes.statusViewed"
  | "quotes.statusAccepted"
  | "quotes.statusDeclined"
  | "quotes.statusWithdrawn"
  | "quotes.statusExpired";

export const QUOTE_STATUS_KEYS: Record<QuoteStatus, QuoteStatusKey> = {
  draft: "quotes.statusDraft",
  sent: "quotes.statusSent",
  viewed: "quotes.statusViewed",
  accepted: "quotes.statusAccepted",
  declined: "quotes.statusDeclined",
  withdrawn: "quotes.statusWithdrawn",
  expired: "quotes.statusExpired",
};

/** The minimum a caller has to know about a quote to reason about it. */
export interface QuoteState {
  status: QuoteStatus;
  /** ISO 8601. The migration makes this NOT NULL, so it is never absent. */
  expires_at: string;
}

/**
 * A quote's deadline expires the offer while it is awaiting a decision.
 */
export function isQuoteDecided(status: QuoteStatus): boolean {
  return status === "accepted" || status === "declined";
}

/**
 * What to TELL somebody, which is not always what the row says.
 *
 * The only status any client should render or count. A `sent` quote whose
 * `expires_at` has passed reads `expired` here without anything having written
 * that to the database, which is what makes the derivation safe: there is no
 * job to fall behind, and no window where a stale row quotes a price the
 * business no longer honours.
 *
 * `draft` never expires into anything. An unsent price is not an offer, so
 * there is no deadline for a customer to miss — the expiry only starts
 * meaning something once somebody has been given it.
 */
export function effectiveQuoteStatus(
  quote: QuoteState,
  now: Date = new Date(),
): QuoteStatus {
  if (isQuoteDecided(quote.status)) return quote.status;
  if (quote.status === "withdrawn") return "withdrawn";
  if (quote.status === "draft") return "draft";
  if (quote.status === "expired") return "expired";
  const expiry = Date.parse(quote.expires_at);
  // An unparseable date is not an expiry. Reading it as one would silently
  // withdraw a live offer on the strength of a bad string.
  if (Number.isNaN(expiry)) return quote.status;
  return expiry <= now.getTime() ? "expired" : quote.status;
}

/**
 * Money the business has asked for and not yet been answered about.
 *
 * This is the outstanding queue, and it is the highest-value list in the
 * product: an unanswered quote is revenue that has not been chased. Derived
 * rather than stored for the reason above.
 */
export function isQuoteOutstanding(
  quote: QuoteState,
  now: Date = new Date(),
): boolean {
  const status = effectiveQuoteStatus(quote, now);
  return status === "sent" || status === "viewed";
}

/**
 * Which status changes are allowed, as data rather than as scattered `if`s.
 *
 * Written as what may follow what, because that is the question every caller
 * actually asks. Notably absent:
 *
 *   * nothing returns to `draft` — a price that has been sent has been seen by
 *     somebody, and pretending otherwise loses the record of what was offered;
 *   * owners and admins can reopen an acceptance while the offer is live;
 *   * `expired` leads nowhere either. Re-offering is a NEW quote at today's
 *     price, which is the honest thing for a trade whose material costs move
 *     (`replaces_quote_id` joins the two).
 */
const ALLOWED_NEXT: Record<QuoteStatus, readonly QuoteStatus[]> = {
  draft: ["sent"],
  sent: ["viewed", "accepted", "declined", "withdrawn", "expired"],
  // Viewing is not answering: a customer who opened it can still do either.
  viewed: ["accepted", "declined", "withdrawn", "expired"],
  accepted: ["sent", "viewed"],
  declined: [],
  withdrawn: [],
  expired: [],
};

export function canTransitionQuote(from: QuoteStatus, to: QuoteStatus): boolean {
  return ALLOWED_NEXT[from].includes(to);
}

/**
 * The statuses a win rate is computed from.
 *
 * Deliberately NOT every quote. A draft was never offered, and an expired or
 * unanswered one says nothing about whether the business wins work — counting
 * silence as a loss would make the rate fall every time a crew quotes more,
 * which is the same trap `pipelineWinRate` documents and avoids.
 */
export function isQuoteDecidedForWinRate(
  quote: QuoteState,
  now: Date = new Date(),
): boolean {
  return isQuoteDecided(effectiveQuoteStatus(quote, now));
}

/** A customer hears about one quote at most this often (D223). */
export const QUOTE_REMINDER_GAP_MS = 20 * 60 * 60 * 1000;

/** Whether enough time has passed since the customer was last texted about it. */
export function canRemindAboutQuote(
  quote: QuoteState & { sent_at?: string | null; reminded_at?: string | null },
  now: Date = new Date(),
): boolean {
  if (!isQuoteOutstanding(quote, now)) return false;
  const last = Math.max(
    ...[quote.sent_at, quote.reminded_at].map((at) => (at ? Date.parse(at) : 0)),
  );
  return now.getTime() - last >= QUOTE_REMINDER_GAP_MS;
}

/** Days after a quote went out on which it reminds the customer by itself (D290). */
export const QUOTE_REMINDER_DAYS = [3, 7] as const;

/** The hour it does, on the customer's clock. */
const QUOTE_REMINDER_HOUR = 10;

/** A reminder this close to the end of the offer would only rush them. */
const QUOTE_REMINDER_LAST_CALL_MS = 24 * 60 * 60 * 1000;

/** The first reminder after `after`, or null when none is left. */
export function nextQuoteReminderAt(
  quote: { sent_at: string; expires_at: string },
  timezone: string,
  after: Date,
): Date | null {
  const sent = wallClockInZone(new Date(quote.sent_at), timezone);
  if (!sent) return null;
  const latest = Date.parse(quote.expires_at) - QUOTE_REMINDER_LAST_CALL_MS;
  for (const days of QUOTE_REMINDER_DAYS) {
    const day = new Date(Date.UTC(sent.year, sent.month - 1, sent.day + days));
    const at = instantForWallClock({
      year: day.getUTCFullYear(),
      month: day.getUTCMonth() + 1,
      day: day.getUTCDate(),
      hour: QUOTE_REMINDER_HOUR,
      minute: 0,
    }, timezone);
    if (at && at > after && at.getTime() <= latest) return at;
  }
  return null;
}

/**
 * The text the customer receives when a quote is sent.
 *
 * Composed HERE and used by the API, for the same reason `paymentRequestSms`
 * is: three clients composing this sentence is three chances to word it
 * differently, and the one that words it badly is the one asking somebody for
 * money. The shape follows that message's, because it is the same kind of
 * message read in the same place — a lock screen:
 *
 *   THE BUSINESS NAME IS FIRST. A link to a price from an unnamed sender is a
 *   phishing text, and the customer is right to think so.
 *   THE AMOUNT IS SECOND. Nobody should have to open a link to find out what
 *   they are being quoted.
 *   THE LINK IS LAST, on its own line, so every phone linkifies the whole of it.
 *
 * No "click here", no urgency, no shortened domain: all three are what a
 * carrier's spam filter and a homeowner's instinct are both looking for.
 *
 * The DEADLINE is deliberately not in the text. It is on the page, where there
 * is room to say it plainly; an expiry in an SMS reads as pressure, and this
 * product does not push a customer toward a decision they have not made.
 */
/**
 * #228 — the sentence around the price, in the customer's language.
 *
 * Same shape and same reasoning as the payment ask next door: a table rather
 * than a branch, and the FIGURE is left alone. A quote is the document a
 * dispute is argued from, so the number a customer reads here has to be the
 * number they read on the page they accept.
 */
const QUOTE_SMS: Record<Locale, (business: string, amount: string, description: string, url: string) => string> = {
  en: (business, amount, description, url) =>
    `${business}: ${amount} for ${description}.\n` +
    `See the quote and accept it here:\n${url}`,
  "fr-CA": (business, amount, description, url) =>
    `${business} : ${amount} pour ${description}.\n` +
    `Consultez la soumission et acceptez-la ici :\n${url}`,
};

const QUOTE_REMINDER_SMS: typeof QUOTE_SMS = {
  en: (business, amount, description, url) =>
    `${business}: your quote of ${amount} for ${description} is still open.\n` +
    `See it and answer here:\n${url}`,
  "fr-CA": (business, amount, description, url) =>
    `${business} : votre soumission de ${amount} pour ${description} est toujours valide.\n` +
    `Consultez-la et répondez ici :\n${url}`,
};

/** With several prices the text says how many, and the lowest. */
const QUOTE_OPTIONS_SMS: Record<
  Locale,
  (business: string, count: number, amount: string, description: string, url: string) => string
> = {
  en: (business, count, amount, description, url) =>
    `${business}: ${count} prices for ${description}, from ${amount}.\n` +
    `See them and pick one here:\n${url}`,
  "fr-CA": (business, count, amount, description, url) =>
    `${business} : ${count} prix pour ${description}, à partir de ${amount}.\n` +
    `Consultez-les et choisissez ici :\n${url}`,
};

const QUOTE_OPTIONS_REMINDER_SMS: typeof QUOTE_OPTIONS_SMS = {
  en: (business, count, amount, description, url) =>
    `${business}: your ${count} prices for ${description}, from ${amount}, are still open.\n` +
    `See them and answer here:\n${url}`,
  "fr-CA": (business, count, amount, description, url) =>
    `${business} : vos ${count} prix pour ${description}, à partir de ${amount}, sont toujours valides.\n` +
    `Consultez-les et répondez ici :\n${url}`,
};

interface QuoteSmsArgs {
  businessName: string;
  amountCents: number;
  currency: BillingCurrency;
  description: string;
  /** How many prices there are to pick from. `amountCents` is then the lowest. */
  prices?: number;
  url: string;
  /** The CUSTOMER's language. See paymentRequestSms — required, not defaulted. */
  locale: Locale;
}

function composeQuoteSms(
  words: typeof QUOTE_SMS,
  several: typeof QUOTE_OPTIONS_SMS,
  args: QuoteSmsArgs,
): string {
  const amount = formatMoney(args.amountCents, args.currency, args.currency, args.locale);
  if (args.prices !== undefined && args.prices > 1) {
    return several[args.locale](args.businessName.trim(), args.prices, amount, args.description.trim(), args.url);
  }
  return words[args.locale](args.businessName.trim(), amount, args.description.trim(), args.url);
}

export function quoteSms(args: QuoteSmsArgs): string {
  return composeQuoteSms(QUOTE_SMS, QUOTE_OPTIONS_SMS, args);
}

/** A nudge about a quote they have not answered. */
export function quoteReminderSms(args: QuoteSmsArgs): string {
  return composeQuoteSms(QUOTE_REMINDER_SMS, QUOTE_OPTIONS_REMINDER_SMS, args);
}
