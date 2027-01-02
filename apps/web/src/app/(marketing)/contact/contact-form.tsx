"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CaptchaCheck } from "@/components/captcha/captcha-check";
import type { TurnstileHandle } from "@/components/captcha/captcha-check";
import { FormOutcome } from "@/components/marketing/form-outcome";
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
 * the form is replaced by a plain confirmation. The support address stands under
 * both, and is the page's only mention of it. All pure logic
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
      setStatus("idle");
      setFormError(copy.checkFailed);
      setErrorNonce((n) => n + 1);
      return;
    }
    const result = await submitContact(values, {
      apiBaseUrl: clientEnv.NEXT_PUBLIC_API_URL,
      copy,
      locale,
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
    "w-full rounded-[10px] bg-[color:var(--fr-frost)] px-3.5 py-2.5 text-base text-[color:var(--fr-ink)] sm:text-[0.9375rem] placeholder:text-[color:var(--fr-ink-55)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] disabled:opacity-60 aria-invalid:border-[1.5px] aria-invalid:border-[color:var(--fr-ink)]";
  const labelClass = "block text-sm font-semibold text-[color:var(--fr-ink)]";
  const submitting = status === "submitting";

  if (status === "success") {
    return (
      <FormOutcome
        ref={confirmationRef}
        kind="sent"
        role="status"
        title={copy.sentHeading}
        body={copy.sentBody}
      />
    );
  }

  const showSummary = formError !== null || hasFieldErrors(fieldErrors);

  return (
    <form onSubmit={(e) => { void onSubmit(e); }} className="space-y-5" noValidate>
      {showSummary && (
        <FormOutcome
          ref={errorRef}
          kind="failed"
          role="alert"
          title={formError ?? copy.formError}
        />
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
          <FieldError id="contact-name-error" message={fieldErrors.name} />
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
          <FieldError id="contact-email-error" message={fieldErrors.email} />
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
        <FieldError id="contact-message-error" message={fieldErrors.message} />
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
        {copy.emailAlso}{" "}
        <a
          href={buildMailto(values.name, values.company, values.message)}
          className="font-medium text-[color:var(--fr-olive)] underline decoration-[color:var(--fr-olive)]/35 underline-offset-4 hover:decoration-[color:var(--fr-olive)]"
        >
          {SUPPORT_EMAIL}
        </a>
        .
      </p>
    </form>
  );
}

/** The palette has no error red, so a wrong field has an outline and the summary's triangle. */
function FieldError({ id, message }: { id: string; message?: string }) {
  if (message === undefined) return null;
  return (
    <p id={id} className="flex gap-1.5 text-sm font-semibold text-[color:var(--fr-ink)]">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      {message}
    </p>
  );
}
