"use client";

import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";

import { chosenQuoteWork, DEFAULT_LOCALE, formatMoney, isLocale } from "@loonext/shared";
import type { BillingCurrency, Locale, QuoteOption } from "@loonext/shared";

import { DocumentLanguage } from "@/components/marketing/document-language";
import { PublicAmount } from "@/components/public/public-amount";
import { ChoiceCards } from "@/components/ui/choice-cards";
import { publicEnv } from "@/env";
import { makeTranslate } from "@/i18n/provider";

/**
 * #287 — the page a homeowner opens to read a quote and accept it.
 *
 * No account, no login, no shell, and quite possibly no prior knowledge of us
 * at all: this arrives as a link in a text from a plumber. The sibling of
 * `payment-page.tsx` and built to the same rules, because it is the same
 * reader on the same phone.
 *
 * # What it shows, and what it must not
 *
 * The business's name, the amount, and what the work is. NOT the customer's
 * own name, address or number — they know those, and this URL lives in SMS
 * logs, browser history, and whatever their phone backs up to. The API
 * enforces that half; this page could not render them if it wanted to.
 *
 * # One decision, and no pressure applied to it
 *
 * *Prioritize Intent*: the amount is the largest thing on the page and Accept
 * is the only button. Everything else is context for that one decision.
 *
 * The expiry is stated as a FACT, not as a countdown. Loss Aversion is a
 * legitimate tool on a subscription upgrade and a manipulative one here: this
 * is a stranger being asked to commit money to a trade they may still be
 * comparing, and a ticking clock on that decision is pressure rather than
 * information. It reads "This price holds until 23 August", once, in quiet
 * type.
 *
 * # Why there is no confirmation step
 *
 * *Ethical Friction* asks for a pause before irreversible acts, and accepting
 * is irreversible. But the friction belongs where a person might act by
 * accident, and nobody opens a texted link, reads a price and taps Accept by
 * accident. The amount sits directly above the button at 3rem, which is the
 * confirmation: you cannot press it without the number in your eye. A modal
 * asking "are you sure" would add a step to the one thing both parties want.
 */

interface QuoteView {
  locale?: string;
  business_name: string;
  amount_cents: number;
  currency: BillingCurrency;
  description: string;
  /** The prices they can pick from. Null for one price. */
  options?: QuoteOption[] | null;
  status: string;
  /** "August 23": the last day, in the business's time zone. */
  expires_on: string;
  can_accept: boolean;
  accept_token: string | null;
  decline_token?: string | null;
}

interface WithdrawnQuote {
  locale?: string;
  withdrawn: true;
  status: "withdrawn";
  /** The business sent another quote in its place. */
  replaced?: boolean;
}

/** Longer than this and the work is a description, not a title. */
const TITLE_LENGTH = 80;

// #581: `token` only says that the quote was opened. Accepting must never use
// the credential in the address bar.
export function QuotePage({
  quote,
  token,
  locale: readerLocale = DEFAULT_LOCALE,
  notAvailable = false,
}: {
  quote?: QuoteView | WithdrawnQuote;
  token?: string;
  /** For a link with no quote to say whose language it is. */
  locale?: Locale;
  notAvailable?: boolean;
}) {
  const [state, setState] = useState<
    "idle" | "sending" | "declining" | "accepted" | "declined" | "withdrawn" | "noPrice" | "invalidName" | "failed" | "declineFailed"
  >(
    "idle",
  );
  const locale = isLocale(quote?.locale) ? quote.locale : readerLocale;
  const t = makeTranslate(locale);
  const decisionHeading = useRef<HTMLHeadingElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [option, setOption] = useState<number | null>(null);
  useEffect(() => {
    if (state === "accepted" || state === "declined") decisionHeading.current?.focus();
  }, [state]);

  const firstLook = quote?.status === "sent";
  useEffect(() => {
    if (!token || !firstLook) return;
    // The crew's "Opened" (D358). Nothing here depends on it, so a failure stays quiet.
    const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
    fetch(`${base}/q/${encodeURIComponent(token)}/viewed`, { method: "POST", keepalive: true }).catch(() => {});
  }, [token, firstLook]);

  if (notAvailable || !quote || "withdrawn" in quote || state === "withdrawn") {
    const withdrawn = state === "withdrawn" || (quote && "withdrawn" in quote);
    const replaced = quote && "withdrawn" in quote && quote.replaced;
    let words: "replaced" | "withdrawn" | "unavailable" = "unavailable";
    if (withdrawn) words = replaced ? "replaced" : "withdrawn";
    return (
      <main lang={locale} className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
        <DocumentLanguage locale={locale} />
        <h1 className="text-xl font-semibold tracking-tight">
          {t(`quotes.${words}Title`)}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
          {t(`quotes.${words}Detail`)}
        </p>
      </main>
    );
  }

  const options = quote.options ?? null;
  // The way the text with the link wrote it. To whoever pays in it, no currency is foreign.
  const amountOf = (cents: number) => formatMoney(cents, quote.currency, quote.currency, locale);
  const picked = options && option !== null ? options[option] : undefined;
  const accepted = state === "accepted" || quote.status === "accepted";

  if (accepted) {
    return (
      <main lang={locale} className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
        <DocumentLanguage locale={locale} />
        <h1 ref={decisionHeading} tabIndex={-1} className="text-xl font-semibold tracking-tight">
          {t("quotes.acceptedTitle", { business: quote.business_name })}
        </h1>
        {/*
          The receipt half of the record. A person who accepts a price and sees
          only "thanks" has no evidence of what they agreed to, and this whole
          feature exists because "what did we quote?" was unanswerable.
        */}
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
          {t("quotes.acceptedDetail", {
            amount: amountOf(picked?.amount_cents ?? quote.amount_cents),
            description: picked ? chosenQuoteWork(quote.description, picked) : quote.description,
          })}
        </p>
      </main>
    );
  }

  if (state === "declined" || quote.status === "declined") {
    return (
      <main lang={locale} className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
        <DocumentLanguage locale={locale} />
        <h1 ref={decisionHeading} tabIndex={-1} className="text-xl font-semibold tracking-tight">
          {t("quotes.declinedTitle")}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
          {t("quotes.declinedDetail", { business: quote.business_name })}
        </p>
      </main>
    );
  }

  const busy = state === "sending" || state === "declining";

  async function accept(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const credential = quote && "accept_token" in quote ? quote.accept_token : null;
    if (!credential || busy) return;
    if (options && !picked) {
      setState("noPrice");
      event.currentTarget.querySelector<HTMLElement>("[role=radio]")?.focus();
      return;
    }
    if (name.trim().length === 0) {
      setState("invalidName");
      nameField.current?.focus();
      return;
    }
    setState("sending");
    const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
    try {
      const response = await fetch(
        `${base}/q/${encodeURIComponent(credential)}/accept`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), ...(picked && { option }) }),
        },
      );
      if (response.status === 422) {
        setState("invalidName");
      } else if (response.status === 409) {
        const decision = await response.json() as { status?: string };
        if (decision.status === "accepted") {
          globalThis.location.reload();
          return;
        }
        setState(decision.status === "withdrawn" ? "withdrawn" : "failed");
      } else {
        setState(response.ok ? "accepted" : "failed");
      }
    } catch {
      setState("failed");
    }
  }

  async function decline() {
    const credential = quote && "decline_token" in quote ? quote.decline_token : null;
    if (!credential || busy) return;
    setState("declining");
    const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
    try {
      const result = await fetch(`${base}/q/${encodeURIComponent(credential)}/decline`, { method: "POST" });
      setState(result.ok ? "declined" : "declineFailed");
    } catch {
      setState("declineFailed");
    }
  }

  let acceptLabel = t("quotes.acceptAction");
  if (state === "sending") acceptLabel = t("quotes.accepting");
  else if (picked) acceptLabel = t("quotes.acceptPrice", { amount: amountOf(picked.amount_cents) });

  return (
    <main lang={locale} className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
      <DocumentLanguage locale={locale} />
      {/* The business, first: a stranger's first question is who this is from. */}
      <h1 className="text-[15px] text-muted-foreground">{quote.business_name}</h1>

      {options ? (
        <p
          className={quote.description.length > TITLE_LENGTH
            ? "mt-2 text-[15px] leading-relaxed whitespace-pre-line"
            : "mt-1 text-2xl leading-snug font-semibold tracking-tight"}
        >
          {quote.description}
        </p>
      ) : (
        <>
          {/*
            The amount, largest. *Prioritize Intent* — the page is built around the
            one decision, and the figure is what the decision is about. Tabular
            numerals so it reads as money rather than as text.
          */}
          <PublicAmount amount={amountOf(quote.amount_cents)} />

          <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-line text-foreground">
            {quote.description}
          </p>
        </>
      )}

      {quote.can_accept ? (
        <>
          <form noValidate className="mt-8 flex flex-col gap-3" onSubmit={(event) => { void accept(event); }}>
            {/* Side by side, none picked for them: which one is the decision (D282). */}
            {options && (
              <ChoiceCards
                large
                className="mt-0 mb-3 divide-y divide-border border-y border-border"
                ariaLabel={t("quotes.choosePrice")}
                value={option === null ? null : String(option)}
                onChange={(next) => {
                  setOption(Number(next));
                  if (state === "noPrice") setState("idle");
                }}
                disabled={busy}
                options={options.map((choice, index) => ({
                  value: String(index),
                  label: choice.name,
                  aside: amountOf(choice.amount_cents),
                }))}
              />
            )}
            {state === "noPrice" && (
              <p role="alert" className="-mt-3 mb-3 text-[15px] text-destructive">
                {t("quotes.choosePrice")}
              </p>
            )}
            <label className="flex flex-col gap-1.5 text-[15px] font-medium">
              {t("quotes.acceptNameLabel")}
              <input
                ref={nameField}
                aria-invalid={state === "invalidName" || undefined}
                autoComplete="name"
                className="min-h-11 rounded-app-ctrl border border-input bg-background px-3 text-[16px]"
                maxLength={120}
                readOnly={busy}
                aria-required
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (state === "invalidName") setState("idle");
                }}
              />
            </label>
            {state === "invalidName" && (
              <p role="alert" className="text-[15px] text-destructive">
                {t("quotes.acceptNameRequired")}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[52px] items-center justify-center gap-1 rounded-app-ctrl bg-primary px-6 text-[16px] font-medium text-primary-foreground transition-colors duration-150 ease-out hover:opacity-90 disabled:opacity-60"
            >
              {acceptLabel}
            </button>
          </form>

          {quote.decline_token && (
            <button
              type="button"
              onClick={() => { void decline(); }}
              disabled={busy}
              className="mt-2 min-h-11 rounded-app-ctrl px-3 text-[15px] font-medium text-primary hover:underline disabled:opacity-60"
            >
              {t("quotes.declineAction")}
            </button>
          )}

          {/* A fact, once, quietly. Not a countdown — see the header. */}
          <p className="mt-4 text-[13px] text-muted-foreground">
            {t(options ? "quotes.pricesHold" : "quotes.priceHolds", { date: quote.expires_on })}
          </p>

          {state === "failed" && (
            <p role="alert" className="mt-4 text-[15px] text-destructive">
              {t("quotes.acceptFailed", { business: quote.business_name })}
            </p>
          )}
          {state === "declineFailed" && (
            <p role="alert" className="mt-4 text-[15px] text-destructive">
              {t("quotes.declineCustomerFailed", { business: quote.business_name })}
            </p>
          )}
        </>
      ) : (
        <p className="mt-8 text-[15px] leading-relaxed text-muted-foreground">
          {t("quotes.noLongerOpen", { business: quote.business_name })}
        </p>
      )}
    </main>
  );
}
