"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { formatPhone, registrationPhone, registrationPostalCode, registrationTaxId } from "@loonext/shared";
import { regionNames } from "@loonext/shared/area-codes";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import type { SubmitEvent } from "react";
import { useForm, useFormContext } from "react-hook-form";
import { z } from "zod";

import { SimpleSelect } from "@/components/ui/simple-select";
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
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";
import { ApiError } from "@/lib/api/error";
import { useSaveOnboardingRegistration } from "@/lib/api/onboarding";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

import { normalizeNanpPhone, normalizeWebsite } from "../normalize";
import { LaterLink, StepError, StepLoading, StepShell } from "../step-shell";
import { BUSINESS_PARTS, stepProgress } from "../steps";
import type { BusinessPart } from "../steps";
import { useWizardStepGuard } from "../use-onboarding-state";
import { TCR_VERTICALS, verticalOptions } from "../verticals";

/**
 * The business details carriers ask for, on three short screens after checkout.
 * One form holds all three, so going back and forth keeps what was typed, and
 * the last screen saves it.
 */

function buildSchema(country: "US" | "CA", t: Translate) {
  return z
    .object({
      hasEin: z.enum(["yes", "no"]),
      companyName: z.string().trim().max(255),
      ein: z.string().trim(),
      firstName: z.string().trim().max(100),
      lastName: z.string().trim().max(100),
      street: z
        .string()
        .trim()
        .min(1, t("onboarding.bizStreetRequired"))
        .max(255),
      city: z.string().trim().min(1, t("onboarding.bizCityRequired")).max(100),
      state: z
        .string()
        .trim()
        .min(
          1,
          country === "US"
            ? t("onboarding.bizStateRequiredUs")
            : t("onboarding.bizStateRequiredCa"),
        ),
      postalCode: z
        .string()
        .trim()
        .min(
          1,
          country === "US"
            ? t("onboarding.bizPostalRequiredUs")
            : t("onboarding.bizPostalRequiredCa"),
        )
        .refine(
          (typed) => typed === "" || registrationPostalCode(country, typed) !== null,
          t(country === "US" ? "apiRefusals.registrationZip" : "apiRefusals.registrationPostalCode"),
        ),
      website: z.string().trim().max(255, t("onboarding.bizWebsiteTooLong")),
      email: z.email(t("onboarding.bizEmailInvalid")).max(320),
      phone: z.string().trim(),
      vertical: z.enum(TCR_VERTICALS),
    })
    .superRefine((v, ctx) => {
      if (v.hasEin === "yes") {
        if (v.companyName === "") {
          ctx.addIssue({
            code: "custom",
            path: ["companyName"],
            message: t("onboarding.bizLegalNameRequired"),
          });
        }
        if (registrationTaxId(country, v.ein) === null) {
          ctx.addIssue({
            code: "custom",
            path: ["ein"],
            message: t(country === "US" ? "apiRefusals.registrationEin" : "settingsMore.regCraInvalid"),
          });
        }
        if (registrationPhone(v.phone) === null) {
          ctx.addIssue({
            code: "custom",
            path: ["phone"],
            message: t("onboarding.bizPhoneInvalid"),
          });
        }
        // Website is optional on every path (G7). When present it must look
        // like a URL (checked below); empty is always valid.
      } else {
        if (v.firstName === "") {
          ctx.addIssue({
            code: "custom",
            path: ["firstName"],
            message: t("onboarding.bizFirstNameRequired"),
          });
        }
        if (v.lastName === "") {
          ctx.addIssue({
            code: "custom",
            path: ["lastName"],
            message: t("onboarding.bizLastNameRequired"),
          });
        }
        if (normalizeNanpPhone(v.phone) === null) {
          ctx.addIssue({
            code: "custom",
            path: ["phone"],
            message: t("onboarding.bizMobileInvalid"),
          });
        }
      }
      if (
        v.website !== "" &&
        !z.url().safeParse(normalizeWebsite(v.website)).success
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["website"],
          message: t("onboarding.bizWebsiteInvalid"),
        });
      }
    });
}

type FormValues = z.infer<ReturnType<typeof buildSchema>>;

const PART_FIELDS: Record<BusinessPart, (keyof FormValues)[]> = {
  legal: ["hasEin", "companyName", "ein", "firstName", "lastName"],
  address: ["street", "city", "state", "postalCode", "website"],
  contact: ["email", "phone", "vertical"],
};

const PART_TITLES = {
  legal: "onboarding.businessTitle",
  address: "onboarding.businessAddressTitle",
  contact: "onboarding.businessContactTitle",
} as const;

/** Each part has its own address, so the browser's back button works too. */
function partHref(part: BusinessPart): string {
  return part === "legal" ? "/onboarding/business" : `/onboarding/business?part=${part}`;
}

const EMPTY_VALUES: FormValues = {
  hasEin: "yes",
  companyName: "",
  ein: "",
  firstName: "",
  lastName: "",
  street: "",
  city: "",
  state: "",
  postalCode: "",
  website: "",
  email: "",
  phone: "",
  vertical: "PROFESSIONAL",
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

type InputProps = Omit<React.ComponentProps<typeof Input>, "name" | "className">;

function TextField({
  name,
  label,
  hint,
  className,
  autoComplete,
  ...input
}: InputProps & {
  name: keyof FormValues;
  label: string;
  hint?: string;
  className?: string;
  /** Required, so every field says what a browser may fill in (WCAG 1.3.5). */
  autoComplete: string;
}) {
  const { control } = useFormContext<FormValues>();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input autoComplete={autoComplete} {...input} {...field} />
          </FormControl>
          {hint ? <FormDescription>{hint}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function BusinessIdentity() {
  const t = useT();
  const router = useRouter();
  const wanted = useSearchParams().get("part");
  const part = BUSINESS_PARTS.find((p) => p === wanted) ?? "legal";
  const { state, ready } = useWizardStepGuard("business");
  const saveRegistration = useSaveOnboardingRegistration();
  const [formError, setFormError] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);

  useEffect(() => {
    document.title = `${t("onboarding.tabBusinessDetails")} · Loonext`;
  }, [t]);

  const country = state.company?.country ?? "US";
  const schema = useMemo(() => buildSchema(country, t), [country, t]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY_VALUES,
  });

  const brandRow = state.registration?.brand ?? null;

  // Seed once: saved draft data (resume / fix-and-resubmit) + the owner's
  // account email as the brand contact prefill.
  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    const data = brandRow?.data ?? {};
    const sole = brandRow?.sole_proprietor === true && "firstName" in data;
    const email = asString(data.email);
    form.reset({
      ...EMPTY_VALUES,
      hasEin: sole ? "no" : "yes",
      companyName: sole ? "" : asString(data.companyName),
      ein: sole ? "" : asString(data.ein),
      firstName: asString(data.firstName),
      lastName: asString(data.lastName),
      street: asString(data.street),
      city: asString(data.city),
      state: asString(data.state),
      postalCode: asString(data.postalCode),
      website: asString(data.website),
      email,
      phone: formatPhone((sole && asString(data.mobilePhone)) || asString(data.phone)),
      vertical: TCR_VERTICALS.includes(data.vertical as never)
        ? (data.vertical as FormValues["vertical"])
        : "PROFESSIONAL",
    });
    if (email) return;
    void getSupabaseBrowser().auth.getUser().then(({ data: auth }) => {
      const accountEmail = auth.user?.email;
      if (accountEmail && form.getValues("email") === "") {
        form.setValue("email", accountEmail);
      }
    });
  }, [ready, seeded, brandRow, form]);

  if (state.status === "error") return <StepError onRetry={state.handleRetry} />;
  if (!ready || !state.snapshot || !state.company || !state.companyId) return <StepLoading />;

  const { company, companyId } = state;
  const progress = stepProgress("business", part);
  const at = BUSINESS_PARTS.indexOf(part);
  const soleProp = form.watch("hasEin") === "no";
  const inUs = country === "US";
  const regionLabel = t(inUs ? "onboarding.stateLabel" : "onboarding.provinceLabel");
  const einQuestion = t("onboarding.hasEinLabel", {
    idName: t(inUs ? "onboarding.einNameUs" : "onboarding.einQuestionCa"),
  });

  async function onSubmit(values: FormValues) {
    setFormError(null);
    const website = normalizeWebsite(values.website);
    const mobile = normalizeNanpPhone(values.phone);

    const brand: Record<string, unknown> = {
      displayName: company.name,
      email: values.email,
      vertical: values.vertical,
      street: values.street,
      city: values.city,
      state: values.state,
      postalCode: values.postalCode,
      country,
      // Left out when blank: the API reads an empty address as a wrong one.
      ...(website ? { website } : {}),
      ...(values.hasEin === "no"
        ? {
            firstName: values.firstName,
            lastName: values.lastName,
            phone: mobile,
            mobilePhone: mobile,
          }
        : {
            companyName: values.companyName,
            ein: values.ein,
            phone: values.phone,
          }),
    };

    try {
      await saveRegistration.mutateAsync({ companyId, brand });
      trackOnboardingStepCompleted("business");
    } catch (error) {
      setFormError(
        error instanceof ApiError
          ? error.message
          : t("onboarding.genericError"),
      );
    }
  }

  async function onContinue(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (part !== "contact") {
      const isFilled = await form.trigger(PART_FIELDS[part], { shouldFocus: true });
      if (isFilled) router.push(partHref(BUSINESS_PARTS[at + 1]));
      return;
    }
    await form.handleSubmit(onSubmit, (errors) => {
      // Someone who reloaded on a later part has nothing in the earlier ones.
      const unfilled = BUSINESS_PARTS.find((p) => PART_FIELDS[p].some((name) => name in errors));
      if (unfilled && unfilled !== part) router.push(partHref(unfilled));
    })();
  }

  const saving = form.formState.isSubmitting;

  return (
    <StepShell
      step="business"
      backHref={at > 0 ? partHref(BUSINESS_PARTS[at - 1]) : undefined}
      index={progress.index}
      total={progress.total}
      title={t(PART_TITLES[part])}
      subtitle={part === "legal" ? t("onboarding.businessSubtitle") : undefined}
    >
      <Form {...form}>
        <form
          onSubmit={(event) => { void onContinue(event); }}
          className="space-y-6"
          noValidate
        >
          {part === "legal" ? (
            <>
              <FormField
                control={form.control}
                name="hasEin"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{einQuestion}</FormLabel>
                    <SegmentedControl
                      value={field.value}
                      onChange={(value) => field.onChange(value)}
                      fill
                      ariaLabel={einQuestion}
                      options={[
                        { value: "yes", label: t("onboarding.yes") },
                        { value: "no", label: t("onboarding.no") },
                      ]}
                    />
                    <FormDescription>
                      {soleProp
                        ? t("onboarding.solePropDetail")
                        : t(inUs ? "onboarding.einHintUs" : "onboarding.einHintCa")}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {soleProp ? (
                <div className="grid grid-cols-2 gap-3">
                  <TextField name="firstName" label={t("onboarding.legalFirstName")} autoComplete="given-name" />
                  <TextField name="lastName" label={t("onboarding.legalLastName")} autoComplete="family-name" />
                </div>
              ) : (
                <>
                  <TextField name="companyName" label={t("onboarding.legalBusinessName")} autoComplete="organization" />
                  <TextField
                    name="ein"
                    label={t(inUs ? "onboarding.einNameUs" : "onboarding.einNameCa")}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={inUs ? "12-3456789" : "123456789"}
                  />
                </>
              )}
            </>
          ) : null}

          {part === "address" ? (
            <>
              <TextField name="street" label={t("onboarding.streetLabel")} autoComplete="street-address" />
              <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3">
                <TextField name="city" label={t("onboarding.cityLabel")} autoComplete="address-level2" />
                <FormField
                  control={form.control}
                  name="state"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{regionLabel}</FormLabel>
                      <FormControl>
                        <SimpleSelect
                          value={field.value}
                          onValueChange={(value) => field.onChange(value)}
                          placeholder={regionLabel}
                          options={Object.entries(regionNames(country, t.locale)).map(([code, name]) => ({
                            value: code,
                            label: name,
                          }))}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <TextField
                  name="postalCode"
                  label={t(inUs ? "onboarding.zipLabel" : "onboarding.postalLabel")}
                  autoComplete="postal-code"
                  className="col-span-2 sm:col-span-1"
                />
              </div>
              <TextField
                name="website"
                label={t("onboarding.websiteLabel")}
                type="url"
                inputMode="url"
                autoComplete="url"
              />
            </>
          ) : null}

          {part === "contact" ? (
            <>
              <TextField name="email" label={t("onboarding.contactEmailLabel")} type="email" autoComplete="email" />
              <TextField
                name="phone"
                label={t(soleProp ? "onboarding.mobileLabel" : "onboarding.contactPhoneLabel")}
                hint={soleProp ? t("onboarding.mobileHint") : undefined}
                type="tel"
                autoComplete="tel"
                placeholder={inUs ? "(512) 555-0182" : "(416) 555-0182"}
              />
              <FormField
                control={form.control}
                name="vertical"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("onboarding.verticalLabel")}</FormLabel>
                    <FormControl>
                      <SimpleSelect
                        value={field.value}
                        onValueChange={(value) => field.onChange(value)}
                        options={verticalOptions(t)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </>
          ) : null}

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <div className="space-y-2">
            <Button type="submit" size="lg" className="w-full" disabled={saving}>
              {saving ? t("common.saving") : t("onboarding.continue")}
            </Button>
            <LaterLink />
          </div>
        </form>
      </Form>
    </StepShell>
  );
}

export default function BusinessIdentityPage() {
  // useSearchParams requires a Suspense boundary during prerender.
  return (
    <Suspense fallback={<StepLoading />}>
      <BusinessIdentity />
    </Suspense>
  );
}
