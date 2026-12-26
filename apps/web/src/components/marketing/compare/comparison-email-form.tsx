"use client";

import { useRef, useState } from "react";

import { CaptchaCheck } from "@/components/captcha/captcha-check";
import type { TurnstileHandle } from "@/components/captcha/captcha-check";
import { FormOutcome } from "@/components/marketing/form-outcome";
import { Checkbox } from "@/components/ui/checkbox";
import { clientEnv } from "@/public-env";
import { captchaCopy } from "@/i18n/marketing/captcha";
import { compareUiCopy } from "@/i18n/marketing/compare-ui";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { trackComparisonRequested } from "@/lib/analytics/events";

import { CONSENT_LABEL, CONSENT_LABEL_FR } from "./comparison-consent";

/**
 * #312 — the one thing a non-converting visitor can do besides leave.
 *
 * Somebody who reads this page and closes the tab is invisible: no account, no
 * email, no signal. Everything else #312 asked for was already shipped — the
 * 30-day money-back guarantee is the trial, and /contact already lets somebody
 * raise their hand. This is the population in between: interested enough to
 * compare, not ready to buy.
 *
 * ---------------------------------------------------------------------------
 * WHY IT IS HERE AND NOT A POPUP.
 *
 * `docs/marketing/CONVERSION.md` §7 is binding and bans "no chat-widget pop-up,
 * no modal on load" and "no competing CTAs". §2 permits exactly one thing: "A
 * secondary ... is allowed but must be visually quieter." So this is an inline
 * band under the ledger, quieter than "Start for $29" in every dimension — a
 * text link's weight rather than a filled pill, no eyebrow, no card.
 *
 * Exit-intent was the obvious alternative and is the most intrusive form of this
 * there is. It also does not exist in the codebase, so building it would have
 * meant adding the machinery §7 forbids using.
 *
 * ---------------------------------------------------------------------------
 * WHY THE OFFER IS THIS AND NOT A "LEAD MAGNET".
 *
 * The numbers on this page are sourced and dated per #403, and the person reading
 * them is often not the person who signs off. "Send me these numbers" is
 * therefore a real thing to want rather than a pretext for a capture form — they
 * can forward it. Nothing is gated: the whole comparison is already on the page
 * above, so this is a convenience, never a wall.
 * *Applying: Reciprocity, and NEVER a signup wall before value.*
 *
 * ---------------------------------------------------------------------------
 * ONE FIELD, AND WHY IT HAS NO SMART DEFAULT.
 *
 * The rule is never to ship an empty form — pre-fill from what you know. Here we
 * know nothing: an anonymous visitor with no account and no cookie we would read
 * for this. So the honest application is to ask for the smallest possible thing
 * (one field, no name, no company) rather than to invent a default. Said out loud
 * because "no defaults" normally means somebody forgot.
 */

type Status = "idle" | "submitting" | "sent" | "recorded";

export function ComparisonEmailForm({
  source = "compare_page",
  locale = "en",
  children,
}: {
  source?: "compare_page" | "pricing_page";
  locale?: MarketingLocale;
  /** The offer above the form. It leaves with the form, so it never stands over the answer. */
  children?: React.ReactNode;
}) {
  const copy = compareUiCopy(locale);
  const [email, setEmail] = useState("");
  const [consented, setConsented] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [website, setWebsite] = useState("");
  const confirmationRef = useRef<HTMLDivElement>(null);

  const siteKey = clientEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const captchaRef = useRef<TurnstileHandle>(null);

  const submitting = status === "submitting";
  const done = status === "sent" || status === "recorded";

  const fieldClass =
    "w-full rounded-[10px] bg-[color:var(--fr-frost)] px-3.5 py-2.5 text-[0.9375rem] text-[color:var(--fr-ink)] placeholder:text-[color:var(--fr-ink-55)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] disabled:opacity-60";

  async function submit(event: React.SubmitEvent) {
    event.preventDefault();
    if (submitting) return;

    const trimmed = email.trim();
    if (trimmed === "" || !trimmed.includes("@")) {
      setError(copy.formInvalid);
      return;
    }
    // An unchecked box is not consent, and a pre-checked one would not be
    // express consent at all — so this is a real gate, not a formality.
    if (!consented) {
      setError(copy.formConsent);
      return;
    }

    setError(null);
    setStatus("submitting");
    const turnstileToken = await captchaRef.current?.takeToken();
    if (turnstileToken === null) {
      setStatus("idle");
      setError(copy.formCheckFailed);
      return;
    }
    try {
      const response = await fetch(
        `${clientEnv.NEXT_PUBLIC_API_URL}/marketing/comparison`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // The server owns the consent wording, but it needs the route's
          // language to choose the exact wording this checkbox displayed and
          // to send the requested comparison in that same language.
          body: JSON.stringify({ email: trimmed, source, website, locale, turnstileToken }),
        },
      );
      if (!response.ok) {
        captchaRef.current?.reset();
        setStatus("idle");
        setError(
          response.status === 429
            ? copy.formBusy
            : copy.formError,
        );
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { sent?: boolean };
      // Honest either way: the server reports whether an email actually went.
      // With the commercial send unconfigured the consent is recorded and
      // nothing is sent, and claiming otherwise would be a lie the person can
      // check by looking in their inbox.
      setStatus(body.sent === true ? "sent" : "recorded");
      trackComparisonRequested();
      // Move focus to the confirmation so a screen reader hears the outcome
      // rather than being left on a button that has disappeared.
      requestAnimationFrame(() => confirmationRef.current?.focus());
    } catch {
      captchaRef.current?.reset();
      setStatus("idle");
      setError(copy.formError);
    }
  }

  if (done) {
    const sent = status === "sent";
    return (
      <FormOutcome
        ref={confirmationRef}
        kind={sent ? "sent" : "failed"}
        role="status"
        title={sent ? copy.formSentHeading : copy.formNotSentHeading}
        body={sent ? copy.formSentBody : copy.formNotSentBody}
      />
    );
  }

  return (
    <>
      {children}
      <form onSubmit={(event) => { void submit(event); }} className="max-w-xl space-y-3" noValidate>
        <div className="space-y-1.5">
          <label
            htmlFor="comparison-email"
            className="block text-sm font-semibold text-[color:var(--fr-ink)]"
          >
            {copy.formLabel}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="comparison-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder={copy.formPlaceholder}
              className={fieldClass}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (error) setError(null);
              }}
              disabled={submitting}
              aria-invalid={error === copy.formInvalid ? true : undefined}
              aria-describedby={error === null ? undefined : "comparison-email-error"}
            />
            {/* Quieter than the page's primary action by construction: an outlined
                pill against the cobalt fill of "Start for $29". CONVERSION.md §2
                permits a secondary CTA only on that condition. */}
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex shrink-0 items-center justify-center rounded-full border border-[color:var(--fr-ink-55)]/40 px-5 py-2.5 text-[0.9375rem] font-semibold whitespace-nowrap text-[color:var(--fr-ink)] transition-colors duration-200 ease-out hover:border-[color:var(--fr-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {submitting ? copy.formSending : copy.formSubmit}
            </button>
          </div>
        </div>

        <label className="flex items-start gap-2.5 text-[0.8125rem] leading-relaxed text-[color:var(--fr-ink-70)]">
          <Checkbox
            checked={consented}
            onCheckedChange={(checked) => {
              setConsented(checked === true);
              if (error) setError(null);
            }}
            disabled={submitting}
            className="mt-0.5"
          />
          <span>{locale === "fr-CA" ? CONSENT_LABEL_FR : CONSENT_LABEL}</span>
        </label>

        {/* Nothing loads from Cloudflare until somebody starts typing. */}
        {siteKey && email !== "" && (
          <CaptchaCheck
            ref={captchaRef}
            siteKey={siteKey}
            action="comparison"
            labels={captchaCopy(locale)}
          />
        )}

        {error !== null && (
          <FormOutcome id="comparison-email-error" kind="failed" role="alert" title={error} />
        )}

        {/* Honeypot: humans never see it, and a bot that fills it gets a normal
            success from the API and nothing happens. Hidden the same way the
            contact form hides its own. */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            overflow: "hidden",
              clipPath: "inset(50%)",
            whiteSpace: "nowrap",
          }}
        >
          <label htmlFor="comparison-website">{copy.formWebsite}</label>
          <input
            id="comparison-website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>
      </form>
    </>
  );
}
