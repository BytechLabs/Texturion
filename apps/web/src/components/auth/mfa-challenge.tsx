"use client";

import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { CodeInput } from "@/components/auth/code-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/translate";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/error";
import { wayTo } from "@/lib/auth/second-step-ways";
import type { SecondStepWay } from "@/lib/auth/second-step-ways";
import { NoAuthenticatorError, proveFactor } from "@/lib/supabase/prove-factor";
import { askForPasskey, secondFactors } from "@/lib/supabase/second-factor";
import type { SecondFactors } from "@/lib/supabase/second-factor";

const AUTHENTICATOR_CODE_LENGTH = 6;

const WORDS: Record<SecondStepWay, { title: MessageKey; body: MessageKey }> = {
  passkey: {
    title: "onboarding.mfaPasskeyTitle",
    body: "onboarding.mfaPasskeyBody",
  },
  code: {
    title: "onboarding.mfaCodeTitle",
    body: "onboarding.mfaCodeBody",
  },
  recovery: {
    title: "onboarding.mfaRecoveryTitle",
    body: "onboarding.mfaRecoveryBody",
  },
};

/**
 * #496 — the second step of signing in, for somebody who has a factor.
 *
 * GoTrue signs a password login in at `aal1` and expects the APPLICATION to
 * ask for the code; nothing in it refuses the session on its own. Before this
 * nothing asked, so "two-factor is on" meant a factor existed and a password
 * still opened the whole product. This is what asks.
 *
 * Used in two places, because there are two ways to arrive at an `aal1`
 * session that needs lifting: straight after sign-in (the login page renders
 * this instead of navigating), and on a session that was already open when the
 * factor was added elsewhere (the shell's gate renders it when the API answers
 * `mfa_challenge_required`).
 *
 * The design constraint is not friction, it is LOCKOUT. Somebody whose
 * authenticator is on a phone they no longer have must be able to see the way
 * out without hunting for it, so the recovery path is on the screen rather
 * than behind a menu — and it is honest about what it does, because burning a
 * code REMOVES the factor rather than letting them past it once.
 *
 * Somebody with a passkey is asked for that first: it is one touch.
 */
export function MfaChallenge({
  onVerified,
  /** Sign out — always offered, as on every other gate in this app (#207). */
  footer,
}: {
  onVerified: () => void;
  footer?: React.ReactNode;
}) {
  const t = useT();
  /** Null while we ask, "failed" when we couldn't. */
  const [factors, setFactors] = useState<SecondFactors | "failed" | null>(null);
  const [mode, setMode] = useState<SecondStepWay>("code");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recoveryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === "recovery") recoveryRef.current?.focus();
  }, [mode]);

  const load = useCallback(async () => {
    setFactors(null);
    try {
      const found = await secondFactors();
      setMode(found.passkey ? "passkey" : (found.code ? "code" : "recovery"));
      setFactors(found);
    } catch {
      setFactors("failed");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function prove(ask: () => Promise<boolean>, problem: MessageKey) {
    setBusy(true);
    setError(null);
    try {
      // Closing the browser's window proves nothing either, and silence would look stuck.
      if (await ask()) onVerified();
      else setError(t(problem));
    } catch (error_) {
      // Deliberately one message for every other failure mode. Telling a wrong code
      // apart from an expired one helps an attacker more than the owner of the
      // phone, who tries the next code either way.
      setError(t(error_ instanceof NoAuthenticatorError ? "onboarding.mfaNoFactor" : problem));
    } finally {
      setBusy(false);
    }
  }

  async function redeemRecoveryCode(code: string) {
    setBusy(true);
    setError(null);
    try {
      // `apiFetch` rather than a hook: this renders on the login page, outside
      // the app shell's query provider. The route is company-exempt server-side
      // precisely so it is reachable from here.
      await apiFetch("/v1/mfa/recover", { method: "POST", body: { code } });
      // The factor is gone, so this session no longer needs lifting. The caller
      // continues; Settings will show two-factor as off, which is the honest
      // state and the prompt to set it up again.
      onVerified();
    } catch (error_) {
      setError(
        error_ instanceof ApiError && error_.code === "rate_limited"
          ? t("onboarding.mfaRateLimited")
          : (error_ instanceof ApiError
            ? t("onboarding.mfaCodeInvalid")
            : t("onboarding.mfaNetwork")),
      );
    } finally {
      setBusy(false);
    }
  }

  if (factors === null) {
    return (
      <div className="space-y-6" aria-busy>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (factors === "failed") {
    return (
      <div className="space-y-6">
        <LoadError onRetry={() => { void load(); }} />
        <div className="flex justify-center text-sm">{footer}</div>
      </div>
    );
  }
  const { passkey, code: app } = factors;

  function submit(raw: string) {
    const code = raw.trim();
    if (busy) return;
    if (mode === "passkey") {
      if (passkey) void prove(async () => askForPasskey(passkey), "onboarding.mfaPasskeyFailed");
    } else if (!code) {
      // Nothing to send yet.
    } else if (mode === "recovery") {
      void redeemRecoveryCode(code);
    } else if (app) {
      void prove(async () => { await proveFactor(code); return true; }, "onboarding.mfaCodeMismatch");
    }
  }

  const ways: SecondStepWay[] = ["recovery"];
  if (app) ways.unshift("code");
  if (passkey) ways.unshift("passkey");
  // One other way at a time: after the last comes the first again. Somebody who typed
  // nothing yet may have left the passkey by mistake, so the code names both.
  const next = ways[(ways.indexOf(mode) + 1) % ways.length];
  const others = ways.filter((way) => way !== mode && (mode === "code" || way === next));

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <ShieldCheck
          className="size-7 text-primary"
          strokeWidth={1.5}
          aria-hidden
        />
        <h1 className="text-2xl font-semibold tracking-tight">{t(WORDS[mode].title)}</h1>
        <p className="text-sm text-muted-foreground">
          {factors.passkeyElsewhere && !app && `${t("onboarding.mfaPasskeyElsewhere")} `}
          {t(WORDS[mode].body)}
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit(value);
        }}
      >
        {mode === "code" && (
          <CodeInput
            label={t("onboarding.sixDigitCode")}
            length={AUTHENTICATOR_CODE_LENGTH}
            value={value}
            onValueChange={(digits) => {
              setValue(digits);
              setError(null);
            }}
            onComplete={submit}
            invalid={error !== null}
            disabled={busy}
          />
        )}
        {mode === "recovery" && (
          <Input
            ref={recoveryRef}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            autoComplete="off"
            maxLength={20}
            aria-label={t("onboarding.mfaRecoveryAria")}
            aria-invalid={error ? true : undefined}
            disabled={busy}
          />
        )}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          className="w-full"
          disabled={busy || (mode !== "passkey" && !value.trim())}
        >
          {t(
            busy
              ? "onboarding.checking"
              : ({
                  passkey: "onboarding.mfaUsePasskey",
                  code: "onboarding.continue",
                  recovery: "onboarding.mfaUseThisCode",
                } as const)[mode],
          )}
        </Button>
      </form>

      <div className="flex flex-col items-center gap-3 text-sm">
        {others.map((other) => (
          <button
            key={other}
            type="button"
            className="text-muted-foreground underline-offset-4 hover:underline"
            disabled={busy}
            onClick={() => {
              setMode(other);
              setValue("");
              setError(null);
            }}
          >
            {t(wayTo(other, mode))}
          </button>
        ))}
        {footer}
      </div>
    </div>
  );
}
