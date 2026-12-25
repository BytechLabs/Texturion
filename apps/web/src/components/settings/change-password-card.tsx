"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { keys } from "@/lib/api/keys";
import { linkedAccountsName } from "@/lib/auth/identities";
import type { LinkedAccount } from "@/lib/auth/identities";
import { authErrorMessage } from "@/lib/auth/messages";
import { needsReauth, planPasswordSubmit } from "@/lib/auth/reauth";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/*
 * A factory rather than a module-level constant: both messages below are read
 * under the field by the person filling it in, so they are copy and belong in
 * the catalogue. The type comes from the factory's return, so the form's typing
 * does not depend on which locale built the schema.
 */
function makeSchema(t: Translate) {
  return z
    .object({
      password: z.string().min(8, t("settings.passwordTooShort")),
      confirm: z.string(),
      // Only consulted once a reauth is required (§1.6). Always seeded to "" by
      // the form's defaultValues, so a plain string keeps input/output types
      // aligned for the resolver.
      nonce: z.string(),
    })
    .refine((values) => values.password === values.confirm, {
      path: ["confirm"],
      error: t("settings.passwordMismatch"),
    });
}
type Values = z.infer<ReturnType<typeof makeSchema>>;

/**
 * Changes the password, or adds one for somebody who only signs in with Google or Apple.
 *
 * Supabase asks for a fresh proof when the session is older than 24 hours. The update is
 * tried first; if it asks, a code is emailed and the same change is sent again
 * with it.
 */
export function ChangePasswordCard({
  hasPassword,
  linkedAccounts,
}: {
  hasPassword: boolean;
  linkedAccounts: LinkedAccount[];
}) {
  const t = useT();
  const queryClient = useQueryClient();
  // Once true, the nonce field is shown and required (stale-session path).
  const [reauthRequested, setReauthRequested] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);

  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: "", confirm: "", nonce: "" },
  });

  async function onSubmit(values: Values) {
    const supabase = getSupabaseBrowser();
    const plan = planPasswordSubmit({
      reauthRequested,
      nonce: values.nonce,
    });
    if (!plan) {
      form.setError("nonce", {
        message: t("settings.passwordNonceRequired"),
      });
      return;
    }

    if (plan.kind === "update") {
      const { error } = await supabase.auth.updateUser({
        password: values.password,
      });
      if (!error) {
        finishSuccess();
        return;
      }
      if (needsReauth(error)) {
        // Stale session (>24h): trigger the nonce email, reveal the field.
        await emailCode();
        return;
      }
      form.setError("password", { message: authErrorMessage(error, t) });
      return;
    }

    // reauth_then_update: session is stale and the user supplied the nonce.
    const { error } = await supabase.auth.updateUser({
      password: values.password,
      nonce: plan.nonce,
    });
    if (error?.code === "same_password") {
      // Supabase spent the code on this attempt, so the next one asks for another.
      form.setValue("nonce", "");
      setReauthRequested(false);
    }
    if (error) {
      const isAboutPassword = error.code === "same_password" || error.code === "weak_password";
      form.setError(isAboutPassword ? "password" : "nonce", {
        message: authErrorMessage(error, t),
      });
      return;
    }
    finishSuccess();
  }

  async function emailCode() {
    setSendingCode(true);
    form.clearErrors();
    const { error } = await getSupabaseBrowser().auth.reauthenticate();
    setSendingCode(false);
    if (error) {
      form.setError("root", { message: authErrorMessage(error, t) });
      return;
    }
    form.setValue("nonce", "");
    setReauthRequested(true);
  }

  function finishSuccess() {
    toast.success(
      hasPassword ? t("settings.passwordUpdated") : t("settings.passwordSet"),
    );
    void queryClient.invalidateQueries({ queryKey: keys.me });
    form.reset({ password: "", confirm: "", nonce: "" });
    setReauthRequested(false);
  }

  const cta = hasPassword
    ? t("settings.passwordChangeAction")
    : t("settings.passwordSetAction");
  const accounts = linkedAccountsName(linkedAccounts, t);

  return (
    <SettingsCard id="change-password"
      title={cta}
      description={
        accounts === null
          ? undefined
          : t(hasPassword ? "settings.passwordAlsoAccounts" : "settings.passwordOnlyAccounts", {
              accounts,
            })
      }
    >
      <Form {...form}>
        <form
          // method="post" so a pre-hydration native submit sends the passwords
          // in the body, never the URL (handleSubmit preventDefaults once live).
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
                <FormLabel>{t("settings.passwordNewLabel")}</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="confirm"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("settings.passwordConfirmLabel")}</FormLabel>
                <FormControl>
                  <PasswordInput autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {reauthRequested && (
            <FormField
              control={form.control}
              name="nonce"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("settings.passwordCodeLabel")}</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="12345678"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    {t("settings.passwordReauthSent")}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          {form.formState.errors.root && (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.root.message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={form.formState.isSubmitting || sendingCode}>
              {form.formState.isSubmitting ? t("common.saving") : cta}
            </Button>
            {reauthRequested && (
              <Button
                type="button"
                variant="outline"
                disabled={form.formState.isSubmitting || sendingCode}
                onClick={() => void emailCode()}
              >
                {t(sendingCode ? "onboarding.sending" : "onboarding.codeResend")}
              </Button>
            )}
          </div>
        </form>
      </Form>
    </SettingsCard>
  );
}
