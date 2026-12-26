"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  LastUsedBadge,
  useLastUsedMethod,
} from "@/components/auth/last-used-badge";
import { EmailCodeStep } from "@/components/auth/email-code-step";
import { EmailInput } from "@/components/auth/email-input";
import { MfaChallenge } from "@/components/auth/mfa-challenge";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { rememberSignInMethod } from "@/lib/auth/last-used";
import { Turnstile } from "@/components/auth/turnstile";
import type { TurnstileHandle } from "@/components/auth/turnstile";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { PasswordInput } from "@/components/ui/password-input";
import { publicEnv } from "@/env";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { codeAlreadySent, emailCode } from "@/lib/auth/email-code";
import { invitePath } from "@/lib/auth/invite-link";
import { keptEmail } from "@/lib/auth/kept-email";
import { authErrorMessage } from "@/lib/auth/messages";
import { needsStepUp } from "@/lib/auth/mfa-step-up";
import { safeNextPath } from "@/lib/auth/redirects";
import { getSupabaseBrowser } from "@/lib/supabase/browser";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";

/*
 * A factory rather than a module-level constant: every message below is read
 * UNDER the field by the person filling it in, so it is copy and belongs in the
 * catalogue. The type comes from the factory's return, so the form's typing does
 * not depend on which locale built the schema.
 */
function makeSchema(t: Translate) {
  return z.object({
    email: z.email(t("onboarding.emailRequired")),
    password: z.string().min(1, t("onboarding.passwordRequired")),
  });
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

function LoginForm() {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  // #496: the password was right and the account has a factor, so the screen
  // becomes the code entry rather than navigating.
  const [challenge, setChallenge] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);

  // Supabase's captcha setting gates signInWithPassword too, so login carries
  // the same optional Turnstile token as signup (SPEC §10 front door).
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef<TurnstileHandle>(null);

  // Surface a failed OAuth sign-in (the /auth/callback route redirects here with
  // ?error=oauth) as a calm inline message instead of a blank login page.
  useEffect(() => {
    if (searchParams.get("error") === "oauth") {
      setServerError(t("onboarding.oauthFailed"));
    } else if (searchParams.get("error") === "verification") {
      setServerError(t("onboarding.verificationLinkFailed"));
    }
  }, [searchParams, t]);

  // leaveEndedSession sends people here when their session was ended elsewhere.
  const signedOutElsewhere = searchParams.get("reason") === "signed-out";
  const lastUsed = useLastUsedMethod();
  const afterCode = invitePath(searchParams.get("next")) ?? "/onboarding";
  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: keptEmail(), password: "" },
  });

  function landAfterSignIn() {
    // Remembered only on success, so the hint always names something that
    // actually worked on this device.
    rememberSignInMethod("password");
    router.replace(safeNextPath(searchParams.get("next")));
    router.refresh();
  }

  /** They signed up and left before typing the code, so send a fresh one. */
  async function askForCode(email: string) {
    turnstileRef.current?.reset();
    const captchaToken = await turnstileRef.current?.takeToken();
    if (captchaToken === null) return;
    const { error } = await emailCode({
      email,
      type: "signup",
      linkOpens: afterCode,
      captchaToken,
    });
    if (error && !codeAlreadySent(error)) setServerError(authErrorMessage(error, t));
    else setUnconfirmedEmail(email);
  }

  async function onSubmit(values: FormValues) {
    setServerError(null);
    const captchaToken = await turnstileRef.current?.takeToken();
    if (captchaToken === null) return;
    const supabase = getSupabaseBrowser();
    const { error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
      options: { captchaToken },
    });
    if (error) {
      if (error.code === "email_not_confirmed") {
        await askForCode(values.email);
        return;
      }
      // Captcha tokens are single-use — mint a fresh one before a retry.
      turnstileRef.current?.reset();
      setServerError(authErrorMessage(error, t));
      return;
    }

    // #496 — "I am able to login without any 2fa codes even though 2fa is
    // enabled." This is where that was true. `signInWithPassword` succeeds at
    // `aal1` for an enrolled account too; GoTrue leaves demanding the factor to
    // us, and nothing here demanded it. `nextLevel` is GoTrue's own answer to
    // "should this session be aal2?", so it is read rather than re-derived.
    //
    // Failing OPEN on an error here is deliberate and safe: the API refuses
    // every company-scoped route for an aal1 session that holds a factor, so
    // the worst case is the gate inside the shell asking instead of this
    // screen. Failing closed would strand somebody on the login page over a
    // network blip.
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (needsStepUp(aal)) {
      setChallenge(true);
      return;
    }
    landAfterSignIn();
  }

  if (unconfirmedEmail) {
    return (
      <EmailCodeStep
        email={unconfirmedEmail}
        type="signup"
        linkOpens={afterCode}
        onVerified={landAfterSignIn}
        onChangeEmail={() => setUnconfirmedEmail(null)}
      />
    );
  }

  if (challenge) {
    return (
      <MfaChallenge
        onVerified={landAfterSignIn}
        footer={
          <button
            type="button"
            className="text-muted-foreground underline-offset-4 hover:underline"
            onClick={() => {
              // Revokes too: a stale session abandoned on the login screen is
              // exactly the one nobody comes back to clean up.
              void endSessionOnThisDevice(null);
              setChallenge(false);
            }}
          >
            {t("onboarding.useDifferentAccount")}
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("onboarding.logIn")}
        </h1>
        {signedOutElsewhere ? (
          <p role="status" className="text-sm">{t("onboarding.signedOutElsewhere")}</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("onboarding.loginSubtitle")}
          </p>
        )}
      </div>
      {/* SSO stacked above the email form (§1.7): the petrol "Log in" button
          below stays the one accent element on the screen. `next` carries the
          protected path a signed-out visitor was bounced from. */}
      <OAuthButtons next={searchParams.get("next")} />
      <Form {...form}>
        <form
          // method="post" so a pre-hydration native submit sends credentials
          // in the body, never the URL (handleSubmit preventDefaults once live).
          method="post"
          onSubmit={(event) => { void form.handleSubmit(onSubmit)(event); }}
          className="space-y-4"
          noValidate
        >
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("onboarding.emailLabel")}</FormLabel>
                <FormControl>
                  <EmailInput {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between">
                  <FormLabel>{t("onboarding.passwordLabel")}</FormLabel>
                  <Link
                    href="/reset-password"
                    className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {t("onboarding.forgotPassword")}
                  </Link>
                </div>
                <FormControl>
                  <PasswordInput
                    autoComplete="current-password"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {siteKey && <Turnstile ref={turnstileRef} siteKey={siteKey} />}
          {serverError && (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting
              ? t("onboarding.loggingIn")
              : t("onboarding.logIn")}
            {lastUsed === "password" && <LastUsedBadge className="ml-auto" />}
          </Button>
        </form>
      </Form>
      <p className="text-center text-sm text-muted-foreground">
        {t("onboarding.newToLoonext")}{" "}
        <Link
          href="/signup"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t("onboarding.createAccount")}
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams requires a Suspense boundary at build time.
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
