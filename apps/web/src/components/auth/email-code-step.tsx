"use client";

import type { Session } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";

import { CodeInput } from "@/components/auth/code-input";
import { Turnstile } from "@/components/auth/turnstile";
import type { TurnstileHandle } from "@/components/auth/turnstile";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { publicEnv } from "@/env";
import { useT } from "@/i18n/provider";
import { emailCode } from "@/lib/auth/email-code";
import { authErrorMessage } from "@/lib/auth/messages";
import { MIN_EMAIL_CODE_LENGTH } from "@/lib/auth/reauth";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

const EMAIL_CODE_LENGTH = 8;
const RESEND_COOLDOWN_MS = 60_000;

/** The code we email, typed where it was asked for, so nobody has to open a link. */
export function EmailCodeStep({
  email,
  type,
  linkOpens,
  onVerified,
  onChangeEmail,
}: {
  email: string;
  type: "signup" | "recovery";
  /** The page the email's own link opens, for somebody who presses that instead. */
  linkOpens: string;
  onVerified: (session: Session) => void;
  onChangeEmail: () => void;
}) {
  const t = useT();
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_COOLDOWN_MS);
  const secondsToResend = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const waiting = secondsToResend > 0;

  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef<TurnstileHandle>(null);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  async function sendAgain() {
    setSending(true);
    setError(null);
    const captchaToken = await turnstileRef.current?.takeToken();
    if (captchaToken !== null) {
      const { error: refused } = await emailCode({ email, type, linkOpens, captchaToken });
      if (refused) {
        turnstileRef.current?.reset();
        setError(authErrorMessage(refused, t));
      } else {
        setResent(true);
        setNow(Date.now());
        setResendAt(Date.now() + RESEND_COOLDOWN_MS);
      }
    }
    setSending(false);
  }

  async function verify(digits: string) {
    setChecking(true);
    setError(null);
    const { data, error: refused } = await getSupabaseBrowser().auth.verifyOtp({
      email,
      token: digits,
      type,
    });
    if (data.session) {
      onVerified(data.session);
      return;
    }
    setError(authErrorMessage(refused, t));
    setChecking(false);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("onboarding.checkYourEmail")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(type === "signup" ? "onboarding.codeSentPrefix" : "onboarding.resetSentPrefix")}{" "}
          <span className="font-medium break-words text-foreground">{email}</span>
          {t(type === "signup" ? "onboarding.codeSentSuffix" : "onboarding.resetSentSuffix")}
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void verify(code);
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="email-code">{t("onboarding.emailedCodeLabel")}</Label>
          <CodeInput
            id="email-code"
            length={EMAIL_CODE_LENGTH}
            value={code}
            onValueChange={(digits) => {
              setCode(digits);
              setError(null);
            }}
            onComplete={(digits) => void verify(digits)}
            invalid={error !== null}
            disabled={checking}
          />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={checking || code.length < MIN_EMAIL_CODE_LENGTH}>
          {checking ? t("onboarding.checking") : t("onboarding.continue")}
        </Button>
      </form>
      <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
        <p role="status">
          {resent ? t("onboarding.codeResent") : t("onboarding.codeCheckSpam")}
        </p>
        {siteKey && !waiting && <Turnstile ref={turnstileRef} siteKey={siteKey} />}
        <button
          type="button"
          disabled={waiting || sending || checking}
          className="font-medium text-primary underline-offset-4 enabled:hover:underline disabled:font-normal disabled:text-muted-foreground"
          onClick={() => void sendAgain()}
        >
          {waiting
            ? t("onboarding.codeResendIn", { seconds: secondsToResend })
            : t("onboarding.codeResend")}
        </button>
        <button
          type="button"
          disabled={checking}
          className="font-medium text-primary underline-offset-4 hover:underline"
          onClick={onChangeEmail}
        >
          {t("onboarding.useAnotherEmail")}
        </button>
      </div>
    </div>
  );
}
