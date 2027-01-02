"use client";

import { needsTransferPin, registrationPhone } from "@loonext/shared";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";
import { formatPhone } from "@/lib/format/phone";

import { StepError, StepLoading, StepShell } from "../../step-shell";
import { StepProblem, useStepProblems } from "../../step-problem";
import { stepProgress } from "../../steps";
import { usePortWizardGuard } from "../use-port-wizard";

/**
 * Port sub-step 2 (PORTING.md §8.1 step 2): the losing-carrier account details
 * that must match the current bill, including a port-out PIN for wireless.
 */
export default function PortCarrierPage() {
  const t = useT();
  const { onboarding, port, ready } = usePortWizardGuard("carrier");
  const router = useRouter();

  const [entityName, setEntityName] = useState("");
  const [authPersonName, setAuthPersonName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [pinPasscode, setPinPasscode] = useState("");
  const [billingPhoneNumber, setBillingPhoneNumber] = useState("");
  const [seeded, setSeeded] = useState(false);
  const { problems, wrong, findWrong } = useStepProblems();

  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    setEntityName(port.entityName ?? "");
    setAuthPersonName(port.authPersonName ?? "");
    setAccountNumber(port.accountNumber ?? "");
    setPinPasscode(port.pinPasscode ?? "");
    setBillingPhoneNumber(formatPhone(port.billingPhoneNumber ?? ""));
  }, [ready, seeded, port]);

  if (onboarding.status === "error") {
    return <StepError onRetry={onboarding.handleRetry} />;
  }
  if (!ready || !onboarding.snapshot) return <StepLoading />;

  const isWireless = port.isWireless === true;
  const needsPin = needsTransferPin({
    country: onboarding.company?.country ?? "US",
    is_wireless: isWireless,
  });
  const progress = stepProgress("number", { port: "carrier" });

  function onContinue() {
    const isWrong = findWrong([
      ["entity-name", entityName.trim() !== "", t("onboarding.portEntityNameRequired")],
      ["auth-person", authPersonName.trim() !== "", t("onboarding.portAuthPersonRequired")],
      ["account-number", accountNumber.trim() !== "", t("onboarding.portAccountNumberRequired")],
      [
        "billing-phone",
        billingPhoneNumber.trim() === "" || registrationPhone(billingPhoneNumber) !== null,
        t("apiRefusals.registrationPhone"),
      ],
      ["pin", !needsPin || pinPasscode.trim() !== "", t("onboarding.portPinError")],
    ]);
    if (isWrong) return;
    onboarding.savePortDraft({
      entityName: entityName.trim(),
      authPersonName: authPersonName.trim(),
      accountNumber: accountNumber.trim(),
      pinPasscode: pinPasscode.trim() || undefined,
      billingPhoneNumber: registrationPhone(billingPhoneNumber) ?? undefined,
    });
    trackOnboardingStepCompleted("port_carrier");
    router.push("/onboarding/port/address");
  }

  return (
    <StepShell
      step="port_carrier"
      backHref="/onboarding/port"
      index={progress.index}
      total={progress.total}
      title={t("onboarding.portCarrierTitle")}
      subtitle={t("onboarding.portCarrierSubtitle")}
    >
      <form
        className="space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onContinue();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="entity-name">
            {t("onboarding.portEntityNameLabel")}
          </Label>
          <Input
            id="entity-name"
            {...wrong("entity-name")}
            value={entityName}
            onChange={(e) => setEntityName(e.target.value)}
            autoComplete="organization"
          />
          <StepProblem of="entity-name" problems={problems} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="auth-person">
            {t("onboarding.portAuthPersonLabel")}
          </Label>
          <Input
            id="auth-person"
            {...wrong("auth-person")}
            value={authPersonName}
            onChange={(e) => setAuthPersonName(e.target.value)}
            autoComplete="name"
          />
          <StepProblem of="auth-person" problems={problems} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="account-number">
            {t("onboarding.portAccountNumberLabel")}
          </Label>
          <Input
            id="account-number"
            {...wrong("account-number")}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            autoComplete="off"
            inputMode="numeric"
          />
          <StepProblem of="account-number" problems={problems} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="billing-phone" className="block">
            {t("onboarding.portBillingPhoneLabel")}{" "}
            <span className="font-normal text-muted-foreground">
              {t("onboarding.ifDifferent")}
            </span>
          </Label>
          <Input
            id="billing-phone"
            {...wrong("billing-phone")}
            value={billingPhoneNumber}
            onChange={(e) => setBillingPhoneNumber(e.target.value)}
            placeholder={
              port.phoneE164 ? formatPhone(port.phoneE164) : "(416) 555-0182"
            }
            inputMode="tel"
            autoComplete="tel"
            className="tabular-nums"
          />
          <StepProblem of="billing-phone" problems={problems} />
        </div>

        {isWireless ? (
          <div className="space-y-2">
            <Label htmlFor="pin" className="block">
              {t("onboarding.portPinLabel")}
              {needsPin ? null : (
                <span className="font-normal text-muted-foreground"> {t("onboarding.ifYouHaveOne")}</span>
              )}
            </Label>
            <Input
              id="pin"
              value={pinPasscode}
              onChange={(e) => setPinPasscode(e.target.value)}
              autoComplete="off"
              inputMode="numeric"
              aria-describedby={needsPin ? "pin-note" : undefined}
              {...wrong("pin")}
            />
            {needsPin && !problems.pin ? (
              <p id="pin-note" className="text-sm text-muted-foreground">
                {t("onboarding.portWirelessNote")}
              </p>
            ) : null}
            <StepProblem of="pin" problems={problems} />
          </div>
        ) : null}

        <Button type="submit" size="lg" className="w-full">
          {t("onboarding.continue")}
        </Button>
      </form>
    </StepShell>
  );
}
