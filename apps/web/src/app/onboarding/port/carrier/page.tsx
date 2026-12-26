"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";
import { formatPhone } from "@/lib/format/phone";

import { StepError, StepLoading, StepShell } from "../../step-shell";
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    setEntityName(port.entityName ?? "");
    setAuthPersonName(port.authPersonName ?? "");
    setAccountNumber(port.accountNumber ?? "");
    setPinPasscode(port.pinPasscode ?? "");
    setBillingPhoneNumber(port.billingPhoneNumber ?? "");
  }, [ready, seeded, port]);

  if (onboarding.status === "error") {
    return <StepError onRetry={onboarding.handleRetry} />;
  }
  if (!ready || !onboarding.snapshot) return <StepLoading />;

  const isWireless = port.isWireless === true;
  const progress = stepProgress("number");

  function onContinue() {
    setError(null);
    if (!entityName.trim() || !authPersonName.trim() || !accountNumber.trim()) {
      setError(t("onboarding.portCarrierMissing"));
      return;
    }
    if (isWireless && !pinPasscode.trim()) {
      setError(t("onboarding.portPinError"));
      return;
    }
    onboarding.savePortDraft({
      entityName: entityName.trim(),
      authPersonName: authPersonName.trim(),
      accountNumber: accountNumber.trim(),
      pinPasscode: pinPasscode.trim() || undefined,
      billingPhoneNumber: billingPhoneNumber.trim() || undefined,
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
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="entity-name">
            {t("onboarding.portEntityNameLabel")}
          </Label>
          <Input
            id="entity-name"
            value={entityName}
            onChange={(e) => setEntityName(e.target.value)}
            autoComplete="organization"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="auth-person">
            {t("onboarding.portAuthPersonLabel")}
          </Label>
          <Input
            id="auth-person"
            value={authPersonName}
            onChange={(e) => setAuthPersonName(e.target.value)}
            autoComplete="name"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="account-number">
            {t("onboarding.portAccountNumberLabel")}
          </Label>
          <Input
            id="account-number"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            autoComplete="off"
            inputMode="numeric"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="billing-phone">
            {t("onboarding.portBillingPhoneLabel")}{" "}
            <span className="font-normal text-muted-foreground">
              {t("onboarding.ifDifferent")}
            </span>
          </Label>
          <Input
            id="billing-phone"
            value={billingPhoneNumber}
            onChange={(e) => setBillingPhoneNumber(e.target.value)}
            placeholder={
              port.phoneE164 ? formatPhone(port.phoneE164) : "(416) 555-0182"
            }
            inputMode="tel"
            autoComplete="tel"
            className="tabular-nums"
          />
        </div>

        {isWireless ? (
          <div className="space-y-2">
            <Label htmlFor="pin">{t("onboarding.portPinLabel")}</Label>
            <Input
              id="pin"
              value={pinPasscode}
              onChange={(e) => setPinPasscode(e.target.value)}
              autoComplete="off"
              inputMode="numeric"
              aria-describedby="pin-note"
            />
            <p id="pin-note" className="text-[13px] text-muted-foreground">
              {t("onboarding.portWirelessNote")}
            </p>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <Button size="lg" className="w-full" onClick={onContinue}>
          {t("onboarding.continue")}
        </Button>
      </div>
    </StepShell>
  );
}
