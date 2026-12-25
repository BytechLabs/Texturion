"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { ItemRow } from "@/components/ui/item-row";
import { PasswordInput } from "@/components/ui/password-input";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { keys } from "@/lib/api/keys";
import { linkedAccountsName } from "@/lib/auth/identities";
import type { LinkedAccount } from "@/lib/auth/identities";
import { authErrorMessage } from "@/lib/auth/messages";
import { needsReauth, planPasswordSubmit } from "@/lib/auth/reauth";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

function makeSchema(t: Translate) {
  return z.object({
    password: z.string().min(8, t("settings.passwordTooShort")),
    nonce: z.string(),
  });
}
type Values = z.infer<ReturnType<typeof makeSchema>>;

/** Changes the password, or adds one for somebody who only signs in with Google or Apple. */
export function PasswordRow({
  email,
  hasPassword,
  linkedAccounts,
}: {
  email: string | null;
  hasPassword: boolean;
  linkedAccounts: LinkedAccount[];
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const accounts = linkedAccountsName(linkedAccounts, t);

  return (
    <div id="change-password">
      <ItemRow
        title={t("account.password")}
        detail={
          accounts !== null &&
          t(hasPassword ? "account.alsoSignsInWith" : "account.signsInWith", { accounts })
        }
        onOpen={() => setEditing(true)}
      />
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {t(hasPassword ? "account.changePassword" : "account.addPassword")}
            </DialogTitle>
          </DialogHeader>
          <PasswordForm email={email} hasPassword={hasPassword} onClose={() => setEditing(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Supabase asks for a fresh proof when the session is older than 24 hours. The change is
 * tried first; if it asks, a code is emailed and the same change is sent again
 * with it.
 */
function PasswordForm({
  email,
  hasPassword,
  onClose,
}: {
  email: string | null;
  hasPassword: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [codeRequested, setCodeRequested] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);

  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: "", nonce: "" },
  });

  async function submit(values: Values) {
    const { auth } = getSupabaseBrowser();
    const plan = planPasswordSubmit({ reauthRequested: codeRequested, nonce: values.nonce });
    if (!plan) {
      form.setError("nonce", { message: t("settings.passwordNonceRequired") });
      return;
    }

    if (plan.kind === "update") {
      const { error } = await auth.updateUser({ password: values.password });
      if (!error) {
        finish();
        return;
      }
      if (!needsReauth(error)) {
        form.setError("password", { message: authErrorMessage(error, t) });
        return;
      }
      await emailCode();
      return;
    }

    const { error } = await auth.updateUser({ password: values.password, nonce: plan.nonce });
    if (error?.code === "same_password") {
      // Supabase spent the code on this attempt, so the next one asks for another.
      form.setValue("nonce", "");
      setCodeRequested(false);
    }
    if (error) {
      const isAboutPassword = error.code === "same_password" || error.code === "weak_password";
      form.setError(isAboutPassword ? "password" : "nonce", {
        message: authErrorMessage(error, t),
      });
      return;
    }
    finish();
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
    setCodeRequested(true);
  }

  function finish() {
    toast.success(hasPassword ? t("settings.passwordUpdated") : t("settings.passwordSet"));
    void queryClient.invalidateQueries({ queryKey: keys.me });
    onClose();
  }

  return (
    <Form {...form}>
      <form
        // method="post" keeps the password out of the URL if the form is sent
        // before the page's script has loaded.
        method="post"
        onSubmit={(event) => { void form.handleSubmit(submit)(event); }}
        className="space-y-4"
        noValidate
      >
        {/* Password managers save the new password under this address. */}
        <input type="text" name="username" autoComplete="username" value={email ?? ""} readOnly hidden />
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("settings.passwordNewLabel")}</FormLabel>
              <FormControl>
                {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- The row was just pressed, and this field is what it opens. */}
                <PasswordInput autoComplete="new-password" autoFocus {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {codeRequested && (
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
                    // oxlint-disable-next-line jsx-a11y/no-autofocus -- The code is the one thing left to type.
                    autoFocus
                    {...field}
                  />
                </FormControl>
                <FormDescription role="status">{t("settings.passwordReauthSent")}</FormDescription>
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
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {codeRequested && (
            <Button
              type="button"
              variant="outline"
              disabled={form.formState.isSubmitting || sendingCode}
              onClick={() => void emailCode()}
            >
              {t(sendingCode ? "onboarding.sending" : "onboarding.codeResend")}
            </Button>
          )}
          <Button type="submit" disabled={form.formState.isSubmitting || sendingCode}>
            {form.formState.isSubmitting
              ? t("common.saving")
              : t(hasPassword ? "account.changePassword" : "account.addPassword")}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
