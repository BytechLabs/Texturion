"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, Info } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";

import { ModuleCard } from "@/components/billing/module-card";
import { PORT_CHECKOUT_TIMELINE_KEYS } from "@/components/porting/copy";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { choiceSurface, SelectDot } from "@/components/ui/select-dot";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useT } from "@/i18n/provider";
import {
  trackCheckoutStarted,
  trackPlanBuilderViewed,
  trackPlanModuleToggled,
  trackPlanSelected,
  trackPlanTierChanged,
} from "@/lib/analytics/events";
import {
  currencyForCountry,
  formatMoney,
  US_REGISTRATION_FEE_CENTS,
} from "@loonext/shared";
import { areaCodeHint } from "@loonext/shared/area-codes";

import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import {
  useOnboardingCheckout,
  useOnboardingCheckoutCurrencies,
  useOnboardingUpdateCompany,
} from "@/lib/api/onboarding";
import { usePortRequestsForCompany } from "@/lib/api/porting";
import { PLAN_MODULE_CARDS } from "@/lib/api/types";
import type { PlanId, PlanModule } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";
import { consumePlanIntent, stashPlanIntent } from "@/lib/marketing/plan-intent";
import type { PlanIntent } from "@/lib/marketing/plan-intent";
import { cn } from "@/lib/utils";

import { StepError, StepLoading, StepShell } from "../step-shell";
import { owesUsRegistration, pendingRegistrationStep, previousStepHref, stepProgress } from "../steps";
import { useWizardStepGuard } from "../use-onboarding-state";
import { planCards } from "./plans";

/** The add-on cards this step may offer: the catalog minus regions_ca, which
 *  is inert in the single-region model and refused by the checkout API. */
const offerableModuleCards = PLAN_MODULE_CARDS.filter(
  (mod) => mod.id !== "regions_ca",
);

function PlanStep() {
  const t = useT();
  const { state, ready } = useWizardStepGuard("plan");
  const searchParams = useSearchParams();
  const checkout = useOnboardingCheckout();
  const update = useOnboardingUpdateCompany();
  const currencies = useOnboardingCheckoutCurrencies(
    ready ? state.companyId : null,
    state.company?.billing_currency,
  );
  const queryClient = useQueryClient();
  const ports = usePortRequestsForCompany(state.companyId);
  const [choosing, setChoosing] = useState<PlanId | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [planIntent, setPlanIntent] = useState<PlanIntent | null | undefined>(
    undefined,
  );
  const [modules, setModules] = useState<PlanModule[]>([]);
  const [planOverride, setPlanOverride] = useState<PlanId | null>(null);
  const selectedPlan = planOverride ?? planIntent?.plan ?? "starter";

  useEffect(() => {
    if (!ready || planIntent !== undefined) return;
    const intent = consumePlanIntent(window.location.search);
    setPlanIntent(intent);
    setModules(intent?.modules ?? []);
    trackPlanBuilderViewed(
      "onboarding",
      intent?.plan ?? "starter",
      intent?.modules ?? [],
    );
  }, [ready, planIntent]);

  // Changing the number leaves this page, and the choice has to survive it.
  useEffect(() => {
    if (planIntent !== undefined) stashPlanIntent({ plan: selectedPlan, modules });
  }, [planIntent, selectedPlan, modules]);

  function toggleModule(id: PlanModule) {
    setModules((current) => {
      const on = !current.includes(id);
      // #255: the same signal as the marketing builder, kept separate by
      // surface. A stranger on /pricing and somebody who has already signed up
      // abandon for different reasons, and averaging the two describes neither.
      trackPlanModuleToggled("onboarding", id, on);
      return on ? [...current, id] : current.filter((m) => m !== id);
    });
  }

  /** Choosing a tier before committing. Moving down is a price objection. */
  function selectPlan(next: PlanId) {
    if (next !== selectedPlan) trackPlanTierChanged("onboarding", next);
    setPlanOverride(next);
  }

  if (state.status === "error") return <StepError onRetry={state.handleRetry} />;
  if (currencies.isError) return <StepError onRetry={() => void currencies.refetch()} />;
  // Wait for the port status too: without it a port-in user briefly sees the
  // non-port checkout copy + an editable number before it swaps (the gate
  // short-circuits on !companyId first, so the query is always enabled here).
  if (
    !ready ||
    planIntent === undefined ||
    !state.snapshot ||
    !state.company ||
    !state.companyId ||
    !currencies.data ||
    ports.isPending
  ) {
    return <StepLoading />;
  }

  const { company } = state;
  const { companyId } = state;
  const { data: planCurrencies } = currencies;
  const progress = stepProgress("plan");
  const owes = owesUsRegistration(company);
  const priceAudience = currencyForCountry(company.country);
  const registrationFee = formatMoney(
    US_REGISTRATION_FEE_CENTS.usd,
    "usd",
    priceAudience,
    t.locale,
  );

  const owesFee = owes && company.registration_fee_paid_at === null;
  const needsRegistrationDetails = pendingRegistrationStep(state.snapshot) !== null;
  const soleProp = state.registration?.brand?.sole_proprietor === true;
  const canceledReturn = searchParams.get("checkout") === "canceled";
  // A pending (non-cancelled) port swaps the checkout copy to the porting
  // window (PORTING.md §8.1) — honest that a transfer takes days.
  const porting = (ports.data?.data ?? []).some(
    (p) => p.status !== "cancelled",
  );
  const beforeFirstCheckout =
    company.subscription_status === "incomplete" ||
    company.subscription_status === "incomplete_expired";
  const campaign = state.registration?.campaign ?? company.registration.campaign;
  const timeline = porting
    ? PORT_CHECKOUT_TIMELINE_KEYS.map((key) => t(key))
    : [t(company.country === "US" ? "onboarding.afterYouPayWorksUs" : "onboarding.afterYouPayWorksCa")];
  if (needsRegistrationDetails) timeline.push(t("onboarding.afterYouPayRegistration"));
  if (!porting && owes && campaign?.status !== "approved") {
    timeline.push(t("onboarding.afterYouPayUsTexting"));
  }
  const areaLabel =
    areaCodeHint(company.requested_area_code, null, t.locale)?.label ??
    company.requested_area_code;

  async function saveUsTexting(usTexting: boolean) {
    try {
      await update.mutateAsync({ companyId, us_texting_enabled: usTexting });
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : t("onboarding.saveChangeFailed"),
      );
    }
  }

  async function choose(plan: PlanId) {
    setFormError(null);
    setChoosing(plan);
    // Funnel: the committed selection (hydrated intent or hand-picked) —
    // plan/module enums only (D8).
    trackPlanSelected(plan, modules);
    try {
      const { url } = await checkout.mutateAsync({ companyId, plan, modules, currency: planCurrencies[plan] });
      // Funnel: a hosted Checkout session exists and the redirect begins.
      trackCheckoutStarted(plan, modules);
      window.location.assign(url);
      // Keep the button in its busy state while the browser navigates.
    } catch (error) {
      setChoosing(null);
      if (error instanceof ApiError && error.code === "conflict") {
        // A live subscription or missing draft changed under us — the message
        // is specific and actionable; surface it inline (no retry — refetch
        // re-routes the step guard to the honest surface).
        setFormError(error.message);
        void queryClient.invalidateQueries({
          queryKey: keys.company(companyId),
        });
        void queryClient.invalidateQueries({
          queryKey: keys.registration(companyId),
        });
        void currencies.refetch();
        return;
      }
      // G10 error toast: what happened + what to do, with a one-tap retry.
      const message =
        error instanceof ApiError
          ? error.message
          : t("onboarding.checkoutOpenFailed");
      toast.error(message, {
        action: {
          label: t("common.retry"),
          onClick: () => void choose(plan),
        },
      });
    }
  }

  return (
    <StepShell
      step="plan"
      backHref={previousStepHref("plan", state.snapshot) ?? undefined}
      index={progress.index}
      total={progress.total}
      title={t("onboarding.planTitle")}
      subtitle={t("onboarding.planSubtitle")}
    >
      <div className="space-y-6">
        {canceledReturn ? (
          <p
            role="status"
            className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground"
          >
            {t("onboarding.checkoutCanceled")}
          </p>
        ) : null}

        <div className="space-y-3">
          <div
            role="radiogroup"
            aria-label={t("onboarding.planGroupAria")}
            className="space-y-2"
          >
            {planCards(t, planCurrencies, priceAudience).map((plan) => {
              const selected = selectedPlan === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => selectPlan(plan.id)}
                  disabled={choosing !== null}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-lg border bg-card p-4 text-left transition-colors",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    choiceSurface(selected),
                  )}
                >
                  <span className="mt-1.5">
                    <SelectDot on={selected} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{plan.name}</span>
                      <span className="whitespace-nowrap">
                        <span className="text-2xl font-semibold tabular-nums">{plan.price}</span>
                        <span className="text-sm text-muted-foreground">
                          {t("onboarding.perMonth")}
                        </span>
                      </span>
                    </span>
                    <span className="block text-sm text-muted-foreground">{plan.fits}</span>
                    {plan.id === "pro" && soleProp ? (
                      <span className="mt-2 block text-[13px] text-muted-foreground">
                        {t("onboarding.soleProp1Number")}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-[13px] text-muted-foreground">
            {t("onboarding.plansInclude")}{" "}
            <Link
              href="/legal/fair-use"
              target="_blank"
              className="underline underline-offset-2 hover:text-foreground"
            >
              {t("onboarding.plansIncludeLink")}
            </Link>
          </p>
        </div>

        {/* #12 plan builder: opt-in add-ons. Toggle before choosing a plan;
            the selection rides into checkout. Calm selectable rows — hairline
            border, a petrol check when on, price on the right. #134/D42:
            calling retired into every plan, and regions_ca stays inert in the
            single-region model (numbers are fixed to the company's country),
            so nothing is offerable today — the whole box hides rather than
            render a heading over an empty list. */}
        {offerableModuleCards.length > 0 && (
          <div className="rounded-lg border border-border bg-card p-5">
            <h2 className="text-[15px] font-medium">
              {t("onboarding.addOnsTitle")}
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {t("onboarding.addOnsHint")}
            </p>
            <div className="mt-4 space-y-2">
              {offerableModuleCards.map((mod) => (
                <ModuleCard
                  key={mod.id}
                  label={mod.label}
                  price={mod.price}
                  blurb={mod.blurb}
                  detail={mod.detail}
                  on={modules.includes(mod.id)}
                  onToggle={() => toggleModule(mod.id)}
                />
              ))}
            </div>
          </div>
        )}

        {beforeFirstCheckout && !porting ? (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <div className="min-w-0">
              <p className="text-[13px] text-muted-foreground">
                {t("onboarding.businessNumberLabel")}
              </p>
              <p className="font-medium tabular-nums">
                {company.chosen_number_e164 ? (
                  <CopyablePhoneNumber
                    number={company.chosen_number_e164}
                    label={formatPhone(company.chosen_number_e164)}
                  />
                ) : areaLabel}
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href="/onboarding/number">{t("onboarding.change")}</Link>
            </Button>
          </div>
        ) : null}

        {beforeFirstCheckout && company.country === "CA" ? (
          <label
            htmlFor="us-texting"
            className="flex items-start gap-3 border-t border-border pt-4 text-sm"
          >
            <Checkbox
              id="us-texting"
              className="mt-0.5"
              checked={
                update.isPending
                  ? update.variables.us_texting_enabled === true
                  : company.us_texting_enabled
              }
              onCheckedChange={(checked) => void saveUsTexting(checked === true)}
              disabled={update.isPending || choosing !== null}
            />
            <span>
              <span className="font-medium">{t("onboarding.alsoTextUsLabel")}</span>
              <span className="mt-0.5 block text-[13px] text-muted-foreground">
                {t("onboarding.alsoTextUsHint", { fee: registrationFee })}
              </span>
            </span>
          </label>
        ) : (owesFee ? (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {t("onboarding.registrationFeeLine", { fee: registrationFee })}
            <Tooltip>
              <TooltipTrigger
                aria-label={t("onboarding.registrationFeeAria")}
                className="rounded-full focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Info className="size-4" strokeWidth={1.75} aria-hidden />
              </TooltipTrigger>
              <TooltipContent className="max-w-64">
                {t("onboarding.registrationFeeTooltip")}
              </TooltipContent>
            </Tooltip>
          </p>
        ) : null)}

        <div className="space-y-3">
          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}
          <Button
            size="lg"
            className="w-full"
            onClick={() => void choose(selectedPlan)}
            disabled={choosing !== null || update.isPending}
          >
            {choosing === null
              ? t("onboarding.continueToCheckout")
              : t("onboarding.sendingToCheckout")}
          </Button>
          {beforeFirstCheckout ? (
            <p className="text-center text-[13px] text-muted-foreground">
              {t("onboarding.moneyBack")}
            </p>
          ) : null}
        </div>

        <div>
          <h2 className="text-[15px] font-medium">
            {porting
              ? t("onboarding.portingTimelineTitle")
              : t("onboarding.afterYouPayTitle")}
          </h2>
          <ul className="mt-3 space-y-2">
            {timeline.map((line) => (
              <li
                key={line}
                className="flex items-start gap-2.5 text-sm text-muted-foreground"
              >
                <Check
                  className="mt-0.5 size-4 shrink-0 text-success"
                  strokeWidth={1.75}
                  aria-hidden
                />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </StepShell>
  );
}

export default function PlanStepPage() {
  // useSearchParams requires a Suspense boundary during prerender.
  return (
    <Suspense fallback={<StepLoading />}>
      <PlanStep />
    </Suspense>
  );
}
