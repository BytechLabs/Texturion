"use client";

import { NANP_AREA_CODES } from "@loonext/shared";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { portabilityFailCopy } from "@/components/porting/copy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";
import { useCreateCompany } from "@/lib/api/companies";
import { useOnboardingUpdateCompany } from "@/lib/api/onboarding";
import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import { writeCompanyCookie } from "@/lib/company/cookie";
import { formatPhone } from "@/lib/format/phone";
import {
  clearReferralCode,
  referralCodeForCreate,
} from "@/lib/referral/capture";
import {
  clearFirstTouch,
  firstTouchForCreate,
} from "@/lib/marketing/first-touch";

import { StepError, StepLoading, StepShell } from "../step-shell";
import { stepProgress } from "../steps";
import { apiFetchCheck, areaCodeOf, toE164 } from "./port-shared";
import { usePortWizardGuard } from "./use-port-wizard";

/**
 * Port sub-step 1 (PORTING.md §8.1 step 1): enter the number and confirm it can
 * move. The portability check is company-scoped, so this step creates the
 * company first — using the ported number's own area code to default
 * `requested_area_code` (PORTING.md correction 2) and carrying the AUP the
 * company-create call requires — then runs the check. The check is still
 * pre-payment (the company is `incomplete`); D16 allows this one read-only
 * Telnyx call before checkout. A rejection reads plainly with the new-number
 * fallback.
 */
export default function PortNumberPage() {
  const t = useT();
  const { onboarding, port, ready } = usePortWizardGuard("number");
  const router = useRouter();
  const queryClient = useQueryClient();
  const createCompany = useCreateCompany();
  const updateCompany = useOnboardingUpdateCompany();

  const [raw, setRaw] = useState("");
  const [seeded, setSeeded] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Why the carrier won't let this number go. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { draft } = onboarding;
  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    if (port.phoneE164) {
      setRaw(formatPhone(port.phoneE164));
      // Resuming with a saved portable number: the company already exists, so
      // the guard would have redirected. If not, re-checking is one click.
    }
  }, [ready, seeded, port.phoneE164]);

  if (onboarding.status === "error") {
    return <StepError onRetry={onboarding.handleRetry} />;
  }
  if (!ready || !onboarding.snapshot) return <StepLoading />;

  const e164 = toE164(raw);
  const { company, companyId } = onboarding;
  const progress = stepProgress("number", { port: "number" });

  async function checkAndContinue() {
    setError(null);
    setRefusal(null);
    if (!e164) {
      setError(t("apiRefusals.registrationPhone"));
      return;
    }
    const areaCode = areaCodeOf(e164);
    const area = NANP_AREA_CODES[areaCode];
    if (!area?.geographic) {
      setError(t("onboarding.portTollFreeNote"));
      return;
    }
    setBusy(true);
    try {
      // Create the company on first pass (idempotent for our purposes: the
      // guard redirects once it exists). The ported number's area code defaults
      // requested_area_code (unused for a port that buys no inventory).
      let activeCompanyId = companyId;
      if (!activeCompanyId) {
        const created = await createCompany.mutateAsync({
          locale: t.locale,
          name: (draft.name ?? "").trim(),
          country: area.country,
          requested_area_code: areaCode,
          us_texting_enabled: area.country === "US",
          // #501: the link this signup arrived through, if it arrived through one.
          ...referralCodeForCreate(),
          // #296: which marketing page started this, if we recorded one.
          ...firstTouchForCreate(),
        });
        writeCompanyCookie(created.id);
        clearReferralCode();
        clearFirstTouch();
        await queryClient.invalidateQueries({ queryKey: keys.me });
        activeCompanyId = created.id;
      }

      // Run the portability check now that a company exists (§8.1 step 1).
      const check = await apiFetchCheck(activeCompanyId, e164);
      if (!check.portable) {
        setRefusal(portabilityFailCopy(check.reason, t));
        return;
      }
      if (company && (company.country !== area.country || company.chosen_number_e164)) {
        // They had picked a new number first. The one they bring decides the country now.
        await updateCompany.mutateAsync({
          companyId: activeCompanyId,
          country: area.country,
          requested_area_code: areaCode,
          chosen_number_e164: null,
          us_texting_enabled:
            area.country === "US" || (company.country === "CA" && company.us_texting_enabled),
        });
      }
      onboarding.savePortDraft({ phoneE164: e164, isWireless: check.is_wireless });
      trackOnboardingStepCompleted("port_number");
      router.push("/onboarding/port/carrier");
    } catch (error_) {
      // Actionable validation messages (e.g. not-portable, bad number) pass
      // through; a server/upstream outage (internal_error) gets a plain, calm
      // retry line instead of the raw "Something went wrong."
      const friendly = t("onboarding.portCheckFailed");
      setError(
        error_ instanceof ApiError && error_.code !== "internal_error"
          ? error_.message
          : friendly,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <StepShell
      step="port_number"
      backHref="/onboarding/number"
      index={progress.index}
      total={progress.total}
      title={t("onboarding.portNumberTitle")}
      subtitle={refusal ? undefined : t("onboarding.portNumberSubtitle")}
    >
      <form
        className="space-y-6"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !refusal) void checkAndContinue();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="port-number">
            {t("onboarding.portCurrentNumberLabel")}
          </Label>
          <Input
            id="port-number"
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value);
              setRefusal(null);
              setError(null);
            }}
            placeholder="(416) 555-0182"
            inputMode="tel"
            autoComplete="tel"
            className="h-12 text-base tabular-nums"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "port-number-error" : undefined}
          />
          {error ? (
            <p id="port-number-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        {refusal ? (
          <p role="alert" className="text-sm">
            {refusal}
          </p>
        ) : null}

        {refusal ? (
          <Button asChild size="lg" className="w-full">
            <Link href="/onboarding/number">{t("onboarding.portGetNewInstead")}</Link>
          </Button>
        ) : (
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? t("onboarding.portChecking") : t("onboarding.continue")}
          </Button>
        )}
      </form>
    </StepShell>
  );
}
