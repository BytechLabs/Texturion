"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { EmailCodeStep } from "@/components/auth/email-code-step";
import { EmailInput } from "@/components/auth/email-input";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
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
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { publicEnv } from "@/env";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import {
  trackSignupCompleted,
  trackSignupStarted,
} from "@/lib/analytics/events";
import { codeAlreadySent } from "@/lib/auth/email-code";
import { choosePasswordPath, needsPassword } from "@/lib/auth/email-link";
import { invitePath, linkToken } from "@/lib/auth/invite-link";
import { keptEmail } from "@/lib/auth/kept-email";
import { authErrorMessage } from "@/lib/auth/messages";
import { useLinkInvite } from "@/lib/auth/use-link-invite";
import { siteFromApp } from "@/lib/marketing/site";
import { planIntentSearch, stashPlanIntentFromSearch } from "@/lib/marketing/plan-intent";
import type { PlanIntent } from "@/lib/marketing/plan-intent";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/*
 * A factory rather than a module-level constant: every message below is read
 * UNDER the field by the person filling it in, so it is copy and belongs in the
 * catalogue. The type comes from the factory's return, so the form's typing does
 * not depend on which locale built the schema.
 */
function makeSchema(t: Translate) {
  return z.object({
    name: z.string().trim().min(1, t("onboarding.nameRequired")),
    email: z.email(t("onboarding.emailRequired")),
    password: z.string().min(8, t("onboarding.passwordTooShort")),
  });
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

/** What creating an account agrees to. The phones say the same under their button. */
function LegalLine() {
  const t = useT();
  const terms = t("onboarding.legalTerms");
  const policy = t("onboarding.legalUsePolicy");
  const pages: Record<string, string> = {
    [terms]: siteFromApp("/legal/terms", t.locale),
    [policy]: siteFromApp("/legal/aup", t.locale),
  };
  // The marker is not in the text, so the sentence splits around the two names.
  const parts = t("onboarding.legal", { terms: `|${terms}|`, policy: `|${policy}|` }).split("|");
  return (
    <p className="text-center text-xs text-muted-foreground">
      {parts.map((part) =>
        part in pages ? (
          <Link key={part} href={pages[part]} className="underline underline-offset-4 hover:text-foreground">
            {part}
          </Link>
        ) : (
          part
        ),
      )}
    </p>
  );
}

export default function SignupPage() {
  const t = useT();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  // Optional Turnstile check (SPEC §10 front door). When the site key is
  // configured, Supabase Auth verifies the token server-side, so submitting
  // waits for one; when it isn't, there is no check.
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const turnstileRef = useRef<TurnstileHandle>(null);

  // The /pricing plan builder lands here with ?plan=…&modules=… and promises
  // "what you build here is exactly what checkout starts from". Validate +
  // stash that intent (sessionStorage, loonext.plan_intent) and thread it
  // through BOTH auth paths below so the onboarding plan step can start from
  // it. window.location (in an effect) instead of useSearchParams keeps the
  // page out of a Suspense boundary; the effect runs before any submit can.
  const [planIntent, setPlanIntent] = useState<PlanIntent | null>(null);
  // Somebody joining a team goes back to the invitation instead of setting up a business.
  const [invitation, setInvitation] = useState<string | null>(null);
  useEffect(() => {
    setPlanIntent(stashPlanIntentFromSearch(window.location.search));
    setInvitation(invitePath(new URLSearchParams(window.location.search).get("next")));
  }, []);
  // Where a completed auth should land: onboarding, carrying the intent in
  // the URL so it survives contexts where the stash doesn't exist (the
  // confirm-email link opened in another browser/profile).
  const onboardingParams = new URLSearchParams(planIntent ? planIntentSearch(planIntent) : "");
  if (t.locale === "fr-CA") onboardingParams.set("lang", t.locale);
  const onboardingPath = onboardingParams.size > 0
    ? `/onboarding?${onboardingParams}`
    : "/onboarding";
  const landing = invitation ?? onboardingPath;

  useEffect(() => {
    document.title = `${t("onboarding.tabSignUp")} · Loonext`;
  }, [t]);

  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", email: keptEmail(), password: "" },
  });

  // The name whoever invited them gave them, unless they are already typing their own.
  const calledBy = useLinkInvite(linkToken(invitation)).data?.name;
  useEffect(() => {
    if (calledBy && !form.getFieldState("name").isDirty) form.setValue("name", calledBy);
  }, [calledBy, form]);

  function openOnboarding(session: Session) {
    trackSignupCompleted(session.user);
    router.replace(needsPassword(session.user) ? choosePasswordPath(landing) : landing);
    router.refresh();
  }

  async function onSubmit(values: FormValues) {
    setServerError(null);
    const captchaToken = await turnstileRef.current?.takeToken();
    if (captchaToken === null) return;
    trackSignupStarted("email", planIntent);
    const { data, error } = await getSupabaseBrowser().auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        // The DB trigger copies display_name into profiles (SPEC §6).
        data: { display_name: values.name, locale: t.locale },
        // Carries the plan intent through the confirm-email round trip — the
        // onboarding dispatcher re-stashes it from the URL on landing.
        emailRedirectTo: `${window.location.origin}${landing}`,
        captchaToken,
      },
    });
    if (error && !codeAlreadySent(error)) {
      // Captcha tokens are single-use — mint a fresh one before a retry.
      turnstileRef.current?.reset();
      setServerError(authErrorMessage(error, t));
      return;
    }
    if (data.session) {
      // Email confirmation disabled: straight into onboarding (SPEC §4.1).
      openOnboarding(data.session);
      return;
    }
    // Supabase emails nothing for an address that has an account, and says so only here.
    if (data.user?.identities?.length === 0) {
      turnstileRef.current?.reset();
      setServerError(t("onboarding.authEmailExists"));
      return;
    }
    setSentTo(values.email);
  }

  if (sentTo) {
    return (
      <EmailCodeStep
        email={sentTo}
        type="signup"
        linkOpens={landing}
        onVerified={openOnboarding}
        onChangeEmail={() => setSentTo(null)}
      />
    );
  }

  return (
    <div className="space-y-6" data-signup="">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("onboarding.createYourAccount")}
        </h1>
        {invitation ? (
          <p className="text-sm text-muted-foreground">{t("onboarding.signupToJoin")}</p>
        ) : null}
      </div>
      {/* SSO stacked above the email form (§1.7). A first-time OAuth user with
          no company goes through the SAME company-first onboarding as a
          password signup (D18). With a plan intent, `next` sends the callback
          to /onboarding carrying it (the PKCE round trip also keeps the
          sessionStorage stash — belt and suspenders); without one, no `next`
          keeps today's behavior: the callback lands on the default surface and
          CompanyProvider forwards a zero-membership user to /onboarding
          (where the AUP is accepted). */}
      <OAuthButtons
        next={invitation ?? (planIntent ? onboardingPath : undefined)}
        onStart={(provider) => trackSignupStarted(provider, planIntent)}
      />
      <Form {...form}>
        <form
          // Belt-and-suspenders: `handleSubmit` preventDefaults once hydrated,
          // but method="post" ensures a pre-hydration native submit sends
          // credentials in the request BODY, never the URL query string.
          method="post"
          onSubmit={(event) => { void form.handleSubmit(onSubmit)(event); }}
          className="space-y-4"
          noValidate
        >
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("onboarding.yourNameLabel")}</FormLabel>
                <FormControl hasDescription={false}>
                  <Input autoComplete="name" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("onboarding.emailLabel")}</FormLabel>
                <FormControl hasDescription={false}>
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
                <FormLabel>{t("onboarding.passwordLabel")}</FormLabel>
                <FormControl hasDescription={false}>
                  <PasswordInput
                    autoComplete="new-password"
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
              ? t("onboarding.creatingAccount")
              : t("onboarding.createAccount")}
          </Button>
          <LegalLine />
        </form>
      </Form>
      <p className="text-center text-sm text-muted-foreground">
        {t("onboarding.alreadyHaveAccount")}{" "}
        <Link
          href={invitation ? `/login?next=${encodeURIComponent(invitation)}` : "/login"}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t("onboarding.signIn")}
        </Link>
      </p>
    </div>
  );
}
