"use client";

import { useEffect, useRef, useState } from "react";

import { CaptchaCheck } from "@/components/captcha/captcha-check";
import type { TurnstileHandle } from "@/components/captcha/captcha-check";
import { captchaCopy } from "@/i18n/marketing/captcha";
import { contactCopy } from "@/i18n/marketing/contact";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { clientEnv } from "@/public-env";
import { SUPPORT_EMAIL } from "@/lib/marketing/business";
import { trackContactSubmitted } from "@/lib/analytics/events";

import { buildMailto, hasFieldErrors, submitContact, validateContactForm } from "./contact-form-logic";
import type { ContactFieldErrors, ContactFormValues } from "./contact-form-logic";

/**
 * The contact work-order form (COPY-DECK v2 /contact): name, email, business,
 * message, styled after the composer's shape (one card, a big message box, one
 * send action). Submitting POSTs to the real PUBLIC endpoint
 * `${NEXT_PUBLIC_API_URL}/contact` (a plain fetch, no auth headers); on success
 * the form is replaced by a plain confirmation. A pre-filled mailto stays as a
 * fallback link for people who prefer their own mail client. All pure logic
 * (validation, request body, honeypot pass-through, error mapping, submit)
 * lives in ./contact-form-logic so it can be unit-tested in the node runner.
 */

const EMPTY: ContactFormValues = {
  name: "",
  email: "",
  message: "",
  company: "",
  website: "",
};

type Status = "idle" | "submitting" | "success";

export function ContactForm({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const copy = contactCopy(locale);
  const [values, setValues] = useState<ContactFormValues>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<ContactFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  // Bumped on every error event so the alert is (re)focused only then, not on
  // each keystroke that clears a field's error.
  const [errorNonce, setErrorNonce] = useState(0);

  const siteKey = clientEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const captchaRef = useRef<TurnstileHandle>(null);
  /** Nothing loads from Cloudflare until somebody starts writing. */
  const started = values.name !== "" || values.email !== "" || values.message !== "";

  const errorRef = useRef<HTMLDivElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (errorNonce > 0) errorRef.current?.focus();
  }, [errorNonce]);

  useEffect(() => {
    if (status === "success") confirmationRef.current?.focus();
  }, [status]);

  function update(key: keyof ContactFormValues, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    // Clear this field's inline error as the visitor corrects it.
    setFieldErrors((errs) => {
      if (!(key in errs)) return errs;
      const { [key as keyof ContactFieldErrors]: _corrected, ...next } = errs;
      return next;
    });
  }

  async function onSubmit(e: React.SubmitEvent) {
    e.preventDefault();
    if (status === "submitting") return; // prevent double submit

    const errors = validateContactForm(values, copy);
    setFieldErrors(errors);
    setFormError(null);
    if (hasFieldErrors(errors)) {
      setErrorNonce((n) => n + 1);
      return;
    }

    setStatus("submitting");
    const turnstileToken = await captchaRef.current?.takeToken();
    if (turnstileToken === null) {
      // The check says on its own what went wrong.
      setStatus("idle");
      return;
    }
    const result = await submitContact(values, {
      apiBaseUrl: clientEnv.NEXT_PUBLIC_API_URL,
      copy,
      turnstileToken,
    });
    if (result.ok) {
      // #312: the hand-raise, counted. Fire-and-forget and PII-free — see the
      // event's own note on why nothing about the submitter travels with it.
      trackContactSubmitted();
      setStatus("success");
      return;
    }
    captchaRef.current?.reset();
    setStatus("idle");
    setFormError(result.message);
    setErrorNonce((n) => n + 1);
  }

  // 16px below sm: Mobile Safari zooms the page on focus into anything smaller.
  const fieldClass =
    "w-full rounded-[10px] bg-[color:var(--fr-frost)] px-3.5 py-2.5 text-base text-[color:var(--fr-ink)] sm:text-[0.9375rem] placeholder:text-[color:var(--fr-ink-55)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] disabled:opacity-60";
  const labelClass = "block text-sm font-semibold text-[color:var(--fr-ink)]";
  // The FR palette has no error red (§2: nine colors are the law; flare is
  // whitelist-only, never body text). Errors read through weight, the alert
  // role, and aria-invalid, not a bespoke color.
  const errorTextClass = "text-sm font-semibold text-[color:var(--fr-ink)]";
  const submitting = status === "submitting";

  if (status === "success") {
    return (
      <div
        ref={confirmationRef}
        tabIndex={-1}
        role="status"
        className="rounded-xl bg-[color:var(--fr-frost)] p-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] sm:p-8"
      >
        <h2 className="fr-h3 text-[color:var(--fr-ink)]">{copy.sentHeading}</h2>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-[color:var(--fr-ink-70)]">
          {copy.sentBody}{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-medium text-[color:var(--fr-olive)] underline decoration-[color:var(--fr-olive)]/35 underline-offset-4 hover:decoration-[color:var(--fr-olive)]"
          >
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
      </div>
    );
  }

  const showSummary = formError !== null || hasFieldErrors(fieldErrors);

  return (
    <form onSubmit={(e) => { void onSubmit(e); }} className="space-y-5" noValidate>
      {showSummary && (
        <div
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="rounded-[10px] bg-[color:var(--fr-frost)] px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]"
        >
          <p className={errorTextClass}>
            {formError ?? copy.formError}
          </p>
          {hasFieldErrors(fieldErrors) && (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-[color:var(--fr-ink-70)]">
              {fieldErrors.name && <li>{fieldErrors.name}</li>}
              {fieldErrors.email && <li>{fieldErrors.email}</li>}
              {fieldErrors.message && <li>{fieldErrors.message}</li>}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="contact-name" className={labelClass}>
            {copy.nameLabel}
          </label>
          <input
            id="contact-name"
            className={fieldClass}
            value={values.name}
            onChange={(e) => update("name", e.target.value)}
            autoComplete="name"
            disabled={submitting}
            aria-invalid={fieldErrors.name ? true : undefined}
            aria-describedby={fieldErrors.name ? "contact-name-error" : undefined}
          />
          {fieldErrors.name && (
            <p id="contact-name-error" className={errorTextClass}>
              {fieldErrors.name}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="contact-email" className={labelClass}>
            {copy.emailLabel}
          </label>
          <input
            id="contact-email"
            type="email"
            className={fieldClass}
            value={values.email}
            onChange={(e) => update("email", e.target.value)}
            autoComplete="email"
            disabled={submitting}
            aria-invalid={fieldErrors.email ? true : undefined}
            aria-describedby={
              fieldErrors.email ? "contact-email-error" : undefined
            }
          />
          {fieldErrors.email && (
            <p id="contact-email-error" className={errorTextClass}>
              {fieldErrors.email}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="contact-business" className={labelClass}>
          {copy.businessLabel}{" "}
          <span className="font-normal text-[color:var(--fr-ink-55)]">
            {copy.optional}
          </span>
        </label>
        <input
          id="contact-business"
          className={fieldClass}
          value={values.company}
          onChange={(e) => update("company", e.target.value)}
          autoComplete="organization"
          placeholder={copy.businessPlaceholder}
          disabled={submitting}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="contact-message" className={labelClass}>
          {copy.messageLabel}
        </label>
        <textarea
          id="contact-message"
          className={fieldClass}
          value={values.message}
          onChange={(e) => update("message", e.target.value)}
          rows={6}
          disabled={submitting}
          aria-invalid={fieldErrors.message ? true : undefined}
          aria-describedby={
            fieldErrors.message ? "contact-message-error" : undefined
          }
        />
        {fieldErrors.message && (
          <p id="contact-message-error" className={errorTextClass}>
            {fieldErrors.message}
          </p>
        )}
      </div>

      {/* Honeypot: off-screen, hidden from the a11y tree, never tab-focusable,
          and excluded from autofill. A human never sees or fills it; a bot that
          does gets a silent 201 from the server. */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          left: "-9999px",
          width: 1,
          height: 1,
          overflow: "hidden",
        }}
      >
        <label htmlFor="contact-website">{copy.websiteLabel}</label>
        <input
          id="contact-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={values.website}
          onChange={(e) => update("website", e.target.value)}
        />
      </div>

      {siteKey && started && (
        <CaptchaCheck
          ref={captchaRef}
          siteKey={siteKey}
          action="contact"
          labels={captchaCopy(locale)}
        />
      )}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center rounded-full bg-[color:var(--fr-olive)] px-7 py-3.5 text-[0.9375rem] font-semibold whitespace-nowrap text-[color:var(--fr-on-olive)] transition-colors duration-200 ease-out hover:bg-[color:var(--fr-olive-deep)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto"
      >
        {submitting ? copy.submitting : copy.submit}
      </button>

      <p className="text-sm leading-relaxed text-[color:var(--fr-ink-70)]">
        {copy.mailtoBefore}{" "}
        <a
          href={buildMailto(values.name, values.company, values.message)}
          className="font-medium text-[color:var(--fr-olive)] underline decoration-[color:var(--fr-olive)]/35 underline-offset-4 hover:decoration-[color:var(--fr-olive)]"
        >
          {copy.mailtoLink.replace("{email}", SUPPORT_EMAIL)}
        </a>{" "}
        {copy.mailtoAfter}
      </p>
    </form>
  );
}
