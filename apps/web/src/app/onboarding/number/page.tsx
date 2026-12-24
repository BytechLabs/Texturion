"use client";

import { NANP_AREA_CODES } from "@loonext/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { isFullNumber, NumberPicker, pickedAreaCode } from "@/components/numbers/number-picker";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";
import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import { useCreateCompany } from "@/lib/api/companies";
import { useLocalAreaCode } from "@/lib/api/numbers";
import { useOnboardingUpdateCompany } from "@/lib/api/onboarding";
import { writeCompanyCookie } from "@/lib/company/cookie";
import {
  clearReferralCode,
  referralCodeForCreate,
} from "@/lib/referral/capture";
import {
  clearFirstTouch,
  firstTouchForCreate,
} from "@/lib/marketing/first-touch";

import { StepError, StepLoading, StepShell } from "../step-shell";
import { previousStepHref, stepProgress } from "../steps";
import { useWizardStepGuard } from "../use-onboarding-state";

/**
 * G7 step 2: pick a number. The area code decides the country, so the step
 * asks one thing. Bringing an existing number leaves for the port sub-wizard
 * (D16, PORTING.md §8.1).
 *
 * #79: this step stays editable until checkout, and it is where the plan
 * step's Change link leads. Continue then updates the existing company.
 */
export default function NumberStepPage() {
  const t = useT();
  const { state, ready } = useWizardStepGuard("number");
  const router = useRouter();
  const queryClient = useQueryClient();
  const createCompany = useCreateCompany();
  const updateCompany = useOnboardingUpdateCompany();

  const [picked, setPicked] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);
  // Held across the whole submit-then-navigate window so a double-click can't
  // create a second company (mutation isPending flips false the instant the
  // POST resolves, before the me refetch + router.push complete).
  const [submitting, setSubmitting] = useState(false);

  const { draft, company } = state;
  const earlierPick = company
    ? (company.chosen_number_e164 ?? company.requested_area_code)
    : (draft.chosenNumber ?? draft.areaCode ?? null);
  const localAreaCode = useLocalAreaCode({ enabled: ready && earlierPick === null });

  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    setPicked(earlierPick);
  }, [ready, seeded, earlierPick]);

  if (state.status === "error") return <StepError onRetry={state.handleRetry} />;
  if (!ready || !seeded || !state.snapshot || localAreaCode.isLoading) return <StepLoading />;

  const progress = stepProgress("number");
  // Porting creates the company on its own first step, so someone who comes
  // Back from there can still return to it.
  const canBringNumber = company === null || draft.mode === "port";

  function onError(cause: unknown) {
    setSubmitting(false);
    setFormError(
      cause instanceof ApiError ? cause.message : t("onboarding.genericError"),
    );
  }

  function bringNumber() {
    state.saveDraft({ mode: "port" });
    trackOnboardingStepCompleted("number");
    router.push("/onboarding/port");
  }

  async function onContinue() {
    setFormError(null);
    if (picked === null) {
      setFormError(t("onboarding.pickNumberError"));
      return;
    }
    const areaCode = pickedAreaCode(picked);
    const { country } = NANP_AREA_CODES[areaCode];
    const chosenNumber = isFullNumber(picked) ? picked : null;
    setSubmitting(true);

    if (company && state.companyId) {
      try {
        await updateCompany.mutateAsync({
          companyId: state.companyId,
          country,
          requested_area_code: areaCode,
          chosen_number_e164: chosenNumber,
          us_texting_enabled:
            country === "US" ||
            (company.country === "CA" && company.us_texting_enabled),
        });
        if (draft.mode === "port") state.saveDraft({ mode: "new" });
        trackOnboardingStepCompleted("number");
        router.push("/onboarding/plan");
      } catch (error) {
        onError(error);
      }
      return;
    }

    state.saveDraft({
      areaCode,
      chosenNumber: chosenNumber ?? undefined,
      mode: "new",
    });

    try {
      const created = await createCompany.mutateAsync({
        locale: t.locale,
        name: (draft.name ?? "").trim(),
        country,
        requested_area_code: areaCode,
        ...(chosenNumber ? { chosen_number_e164: chosenNumber } : {}),
        us_texting_enabled: country === "US",
        // #501: the link this signup arrived through, if it arrived through one.
        ...referralCodeForCreate(),
        // #296: which marketing page started this, if we recorded one.
        ...firstTouchForCreate(),
      });
      writeCompanyCookie(created.id);
      clearReferralCode();
      clearFirstTouch();
      // The next step's guard resolves the company through GET /v1/me —
      // wait for the membership to be visible before navigating.
      await queryClient.invalidateQueries({ queryKey: keys.me });
      state.clearDraft();
      trackOnboardingStepCompleted("number");
      router.push("/onboarding/plan");
    } catch (error) {
      onError(error);
    }
  }

  return (
    <StepShell
      step="number"
      backHref={previousStepHref("number", state.snapshot) ?? undefined}
      index={progress.index}
      total={progress.total}
      title={t("onboarding.numberTitle")}
    >
      <div className="space-y-6">
        <NumberPicker
          initialAreaCode={earlierPick === null ? (localAreaCode.data ?? null) : pickedAreaCode(earlierPick)}
          selected={picked}
          onSelect={(value) => {
            setPicked(value);
            setFormError(null);
          }}
        />

        {formError ? (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        ) : null}

        <Button
          size="lg"
          className="w-full"
          onClick={() => void onContinue()}
          disabled={submitting}
        >
          {submitting ? t("onboarding.settingUpWorkspace") : t("onboarding.continue")}
        </Button>

        {canBringNumber ? (
          <button
            type="button"
            onClick={bringNumber}
            disabled={submitting}
            className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-accent/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">
                {t("onboarding.bringNumberLabel")}
              </span>
              <span className="mt-0.5 block text-[13px] text-muted-foreground">
                {t("onboarding.bringNumberHint")}
              </span>
            </span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              strokeWidth={1.75}
              aria-hidden
            />
          </button>
        ) : null}

        <p className="text-[13px] text-muted-foreground">
          {t("shell.emergencyCallsUnavailable", { code: "911" })}
        </p>
      </div>
    </StepShell>
  );
}
