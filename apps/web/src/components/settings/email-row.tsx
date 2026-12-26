"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { authErrorMessage } from "@/lib/auth/messages";
import { isApplePrivateRelay } from "@/lib/auth/identities";
import { isEmailChanged } from "@/lib/auth/reauth";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

function makeSchema(t: Translate) {
  return z.object({
    email: z.email(t("settings.emailInvalid")),
  });
}
type Values = z.infer<ReturnType<typeof makeSchema>>;

/**
 * The address you sign in with. Supabase writes to both the old and the new one, and
 * the change counts once both are confirmed (D18).
 *
 * An Apple private-relay address can't be changed: Apple makes it.
 */
export function EmailRow({ email }: { email: string | null }) {
  const t = useT();
  const relay = isApplePrivateRelay(email);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);

  function edit() {
    setSent(false);
    setOpen(true);
  }

  return (
    <div>
      <ItemRow title={t("account.email")} detail={email} onOpen={relay ? undefined : edit} />
      {relay && (
        <p className="pb-3 text-sm text-muted-foreground">{t("settings.emailRelayNote")}</p>
      )}
      {sent && (
        <p role="status" className="pb-3 text-sm">
          {t("settings.emailChangeSent")}
        </p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("account.changeEmail")}</DialogTitle>
            <DialogDescription>{t("settings.emailConfirmBoth")}</DialogDescription>
          </DialogHeader>
          <EmailForm
            email={email}
            onSent={() => {
              setSent(true);
              setOpen(false);
            }}
            onCancel={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EmailForm({
  email,
  onSent,
  onCancel,
}: {
  email: string | null;
  onSent: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const schema = useMemo(() => makeSchema(t), [t]);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "" },
  });

  async function submit(values: Values) {
    if (!isEmailChanged(email, values.email)) {
      form.setError("email", { message: t("settings.emailAlreadyYours") });
      return;
    }
    const { error } = await getSupabaseBrowser().auth.updateUser({
      email: values.email.trim(),
      data: { locale: t.locale },
    });
    if (error) {
      form.setError("email", { message: authErrorMessage(error) });
      return;
    }
    onSent();
  }

  return (
    <Form {...form}>
      <form
        // method="post" keeps the address out of the URL if the form is sent
        // before the page's script has loaded.
        method="post"
        onSubmit={(event) => { void form.handleSubmit(submit)(event); }}
        className="space-y-4"
        noValidate
      >
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("settings.emailNewLabel")}</FormLabel>
              <FormControl>
                {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- The row was just pressed, and this field is what it opens. */}
                <Input type="email" autoComplete="email" inputMode="email" autoFocus {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting
              ? t("settings.emailSending")
              : t("account.changeEmail")}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
