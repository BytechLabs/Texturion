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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { ItemRow } from "@/components/ui/item-row";
import { PasswordInput } from "@/components/ui/password-input";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { keys } from "@/lib/api/keys";
import { useChangeSignIn } from "@/lib/auth/change-sign-in";
import { linkedAccountsName } from "@/lib/auth/identities";
import type { LinkedAccount } from "@/lib/auth/identities";
import { authErrorMessage } from "@/lib/auth/messages";

function makeSchema(t: Translate) {
  return z.object({ password: z.string().min(8, t("settings.passwordTooShort")) });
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
  const changeSignIn = useChangeSignIn();

  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: "" },
  });

  async function submit({ password }: Values) {
    const error = await changeSignIn({ password });
    if (error) {
      form.setError("password", { message: authErrorMessage(error, t) });
      return;
    }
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
        <DialogFooter>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting
              ? t("common.saving")
              : t(hasPassword ? "account.changePassword" : "account.addPassword")}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
