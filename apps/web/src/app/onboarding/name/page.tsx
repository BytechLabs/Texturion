"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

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
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";

import { StepError, StepLoading, StepShell } from "../step-shell";
import { stepProgress } from "../steps";
import { useWizardStepGuard } from "../use-onboarding-state";

/*
 * A factory rather than a module-level constant: both messages are read under
 * the field by the person filling it in, so they are copy and belong in the
 * catalogue.
 */
function buildSchema(t: Translate) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, t("onboarding.companyNameRequired"))
      .max(200, t("onboarding.companyNameTooLong")),
  });
}

type FormValues = z.infer<ReturnType<typeof buildSchema>>;

/**
 * G7 step 1: the company name, and nothing else. It lives in the local draft
 * until POST /v1/companies, which needs the name and the area code together.
 */
export default function CompanyNamePage() {
  const t = useT();
  const { state, ready } = useWizardStepGuard("name");
  const router = useRouter();

  const schema = useMemo(() => buildSchema(t), [t]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "" },
  });

  const draftName = state.draft.name ?? "";
  useEffect(() => {
    if (draftName && form.getValues("name") === "") {
      form.reset({ name: draftName });
    }
  }, [draftName, form]);

  if (state.status === "error") return <StepError onRetry={state.handleRetry} />;
  if (!ready || !state.snapshot) return <StepLoading />;

  const progress = stepProgress("name");

  function onSubmit(values: FormValues) {
    state.saveDraft({ name: values.name });
    trackOnboardingStepCompleted("name");
    router.push("/onboarding/number");
  }

  return (
    <StepShell
      step="name"
      index={progress.index}
      total={progress.total}
      title={t("onboarding.nameTitle")}
      subtitle={t("onboarding.nameSubtitle")}
    >
      <Form {...form}>
        <form
          onSubmit={(event) => { void form.handleSubmit(onSubmit)(event); }}
          className="space-y-6"
          noValidate
        >
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="sr-only">{t("onboarding.companyNameLabel")}</FormLabel>
                <FormControl>
                  <Input
                    autoComplete="organization"
                    placeholder={t("onboarding.companyNamePlaceholder")}
                    className="h-12 text-base"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" size="lg" className="w-full">
            {t("onboarding.continue")}
          </Button>
        </form>
      </Form>
      <p className="text-center text-sm text-muted-foreground">
        {t("onboarding.joiningTeamHint")}
      </p>
    </StepShell>
  );
}
