"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { MfaChallenge } from "@/components/auth/mfa-challenge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { authErrorMessage, wantsProof } from "@/lib/auth/messages";
import { needsStepUp } from "@/lib/auth/mfa-step-up";
import { safeNextPath } from "@/lib/auth/redirects";
import { useSessionState } from "@/lib/auth/use-session-ready";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/*
 * A factory rather than a module-level constant: the message below is read
 * UNDER the field by the person filling it in, so it is copy and belongs in the
 * catalogue. The type comes from the factory's return, so the form's typing does
 * not depend on which locale built the schema.
 */
function makeSchema(t: Translate) {
  return z.object({ password: z.string().min(8, t("onboarding.passwordTooShort")) });
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

/**
 * The email's link carries its own proof, so it works in any browser.
 * /auth/confirm spends it and comes back here signed in, after asking when
 * somebody else already is.
 */
function useEmailLink(): "none" | "checking" | "refused" {
  const [link, setLink] = useState<"none" | "checking" | "refused">("checking");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get("token_hash");
    if (tokenHash === null) {
      setLink(params.get("link") === "expired" ? "refused" : "none");
      return;
    }
    const query = new URLSearchParams({ type: "recovery", token_hash: tokenHash });
    window.location.replace(`/auth/confirm?${query}`);
  }, []);

  return link;
}

/** A new password, after the code or the link we emailed has signed them in. */
export default function UpdatePasswordPage() {
  const t = useT();
  const router = useRouter();
  const link = useEmailLink();
  const session = useSessionState();
  const [serverError, setServerError] = useState<string | null>(null);
  /** Null until it is known whether their authenticator has to be asked first. */
  const [needsFactor, setNeedsFactor] = useState<boolean | null>(null);
  /** They signed in too long ago for a new password. */
  const [isTooLate, setIsTooLate] = useState(false);

  const isSignedIn = link === "none" && session === "ready";
  useEffect(() => {
    if (!isSignedIn) return;
    void getSupabaseBrowser()
      .auth.mfa.getAuthenticatorAssuranceLevel()
      .then(({ data }) => setNeedsFactor(needsStepUp(data)));
  }, [isSignedIn]);

  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { password: "" },
  });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    const { error } = await getSupabaseBrowser().auth.updateUser({
      password: values.password,
    });
    if (error?.code === "mfa_reprove_required") {
      setNeedsFactor(true);
      return;
    }
    if (wantsProof(error)) {
      setIsTooLate(true);
      return;
    }
    // They remembered it after all: what they typed is their password.
    if (error && error.code !== "same_password") {
      setServerError(authErrorMessage(error, t));
      return;
    }
    toast(t("onboarding.passwordUpdated"));
    router.replace(safeNextPath(new URLSearchParams(window.location.search).get("next")));
    router.refresh();
  }

  if (isTooLate || link === "refused" || (link === "none" && session === "signed-out")) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("onboarding.linkExpiredTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("onboarding.linkExpiredBody")}
        </p>
        <Button asChild className="w-full">
          <Link href="/reset-password">{t("onboarding.resetTitle")}</Link>
        </Button>
      </div>
    );
  }

  if (needsFactor === null) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-full max-w-64" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-full" />
        </div>
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }

  if (needsFactor) return <MfaChallenge onVerified={() => setNeedsFactor(false)} />;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("onboarding.setNewPasswordTitle")}
      </h1>
      <Form {...form}>
        <form
          // method="post" so a pre-hydration native submit sends the new
          // password in the body, never the URL (handleSubmit preventDefaults).
          method="post"
          onSubmit={(event) => { void form.handleSubmit(onSubmit)(event); }}
          className="space-y-4"
          noValidate
        >
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("onboarding.newPasswordLabel")}</FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="new-password"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {serverError && (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          )}
          <Button
            type="submit"
            className="w-full"
            disabled={form.formState.isSubmitting}
          >
            {form.formState.isSubmitting
              ? t("common.saving")
              : t("onboarding.savePassword")}
          </Button>
        </form>
      </Form>
    </div>
  );
}
