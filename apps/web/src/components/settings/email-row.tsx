"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { SettingRow } from "@/components/settings/setting-row";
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

type Step = "closed" | "editing" | "sent";

/**
 * The address you sign in with. Supabase writes to both the old and the new one, and
 * the change counts once both are confirmed (D18).
 *
 * An Apple private-relay address has no Change button: Apple makes it.
 */
export function EmailRow({ email }: { email: string | null }) {
  const t = useT();
  const relay = isApplePrivateRelay(email);
  const [step, setStep] = useState<Step>("closed");

  return (
    <SettingRow
      label={t("account.email")}
      hint={email ?? undefined}
      control={
        !relay &&
        step !== "editing" && (
          <Button
            variant="outline"
            size="sm"
            aria-label={t("account.changeEmail")}
            onClick={() => setStep("editing")}
          >
            {t("account.change")}
          </Button>
        )
      }
    >
      {relay && <p className="text-sm text-muted-foreground">{t("settings.emailRelayNote")}</p>}
      {step === "editing" && (
        <EmailForm email={email} onSent={() => setStep("sent")} onCancel={() => setStep("closed")} />
      )}
      {step === "sent" && (
        <p role="status" className="text-sm">
          {t("settings.emailChangeSent")}
        </p>
      )}
    </SettingRow>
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
        className="space-y-3 sm:max-w-md"
        noValidate
      >
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("settings.emailNewLabel")}</FormLabel>
              <FormControl>
                {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- Change was just pressed, and this field is what it opens. */}
                <Input type="email" autoComplete="email" inputMode="email" autoFocus {...field} />
              </FormControl>
              <FormDescription>{t("settings.emailConfirmBoth")}</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting
              ? t("settings.emailSending")
              : t("account.changeEmail")}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        </div>
      </form>
    </Form>
  );
}
