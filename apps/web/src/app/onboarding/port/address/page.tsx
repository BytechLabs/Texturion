"use client";

import { registrationPostalCode } from "@loonext/shared";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";

import { StepError, StepLoading, StepShell } from "../../step-shell";
import { StepProblem, useStepProblems } from "../../step-problem";
import { stepProgress } from "../../steps";
import { usePortWizardGuard } from "../use-port-wizard";

/**
 * Port sub-step 3 (PORTING.md §8.1 step 3): the SERVICE address on file with
 * the losing carrier — not the billing address. An address mismatch is the #1
 * rejection cause, so the copy says so plainly.
 */
export default function PortAddressPage() {
  const t = useT();
  const { onboarding, port, ready } = usePortWizardGuard("address");
  const router = useRouter();

  const [street, setStreet] = useState("");
  const [extended, setExtended] = useState("");
  const [locality, setLocality] = useState("");
  const [adminArea, setAdminArea] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [seeded, setSeeded] = useState(false);
  const { problems, wrong, findWrong } = useStepProblems();

  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    setStreet(port.serviceStreet ?? "");
    setExtended(port.serviceExtended ?? "");
    setLocality(port.serviceLocality ?? "");
    setAdminArea(port.serviceAdminArea ?? "");
    setPostalCode(port.servicePostalCode ?? "");
  }, [ready, seeded, port]);

  if (onboarding.status === "error") {
    return <StepError onRetry={onboarding.handleRetry} />;
  }
  if (!ready || !onboarding.snapshot) return <StepLoading />;

  const country = onboarding.company?.country ?? "US";
  const regionLabel =
    country === "US"
      ? t("onboarding.stateLabel")
      : t("onboarding.provinceLabel");
  const postalLabel =
    country === "US" ? t("onboarding.zipLabel") : t("onboarding.postalLabel");
  const progress = stepProgress("number", { port: "address" });

  function onContinue() {
    const isUs = country === "US";
    const isWrong = findWrong([
      ["street", street.trim() !== "", t("onboarding.bizStreetRequired")],
      ["locality", locality.trim() !== "", t("onboarding.bizCityRequired")],
      [
        "admin-area",
        adminArea.trim() !== "",
        t(isUs ? "onboarding.portStateRequired" : "onboarding.portProvinceRequired"),
      ],
      [
        "postal-code",
        registrationPostalCode(country, postalCode) !== null,
        t(isUs ? "apiRefusals.registrationZip" : "apiRefusals.registrationPostalCode"),
      ],
    ]);
    if (isWrong) return;
    onboarding.savePortDraft({
      serviceStreet: street.trim(),
      serviceExtended: extended.trim() || undefined,
      serviceLocality: locality.trim(),
      serviceAdminArea: adminArea.trim(),
      servicePostalCode: postalCode.trim(),
    });
    trackOnboardingStepCompleted("port_address");
    router.push("/onboarding/port/timing");
  }

  return (
    <StepShell
      step="port_address"
      backHref="/onboarding/port/carrier"
      index={progress.index}
      total={progress.total}
      title={t("onboarding.portAddressTitle")}
      subtitle={t("onboarding.portAddressSubtitle")}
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
          <Label htmlFor="street">{t("onboarding.streetLabel")}</Label>
          <Input
            id="street"
            {...wrong("street")}
            value={street}
            onChange={(e) => setStreet(e.target.value)}
            autoComplete="street-address"
          />
          <StepProblem of="street" problems={problems} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="extended" className="block">
            {t("onboarding.suiteLabel")}{" "}
            <span className="font-normal text-muted-foreground">
              {t("onboarding.optional")}
            </span>
          </Label>
          <Input
            id="extended"
            value={extended}
            onChange={(e) => setExtended(e.target.value)}
            autoComplete="address-line2"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="locality">{t("onboarding.cityLabel")}</Label>
          <Input
            id="locality"
            {...wrong("locality")}
            value={locality}
            onChange={(e) => setLocality(e.target.value)}
            autoComplete="address-level2"
          />
          <StepProblem of="locality" problems={problems} />
        </div>

        <div className="grid items-start gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="admin-area">{regionLabel}</Label>
            <Input
              id="admin-area"
              {...wrong("admin-area")}
              value={adminArea}
              onChange={(e) => setAdminArea(e.target.value)}
              autoComplete="address-level1"
            />
            <StepProblem of="admin-area" problems={problems} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="postal-code">{postalLabel}</Label>
            <Input
              id="postal-code"
              {...wrong("postal-code")}
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              autoComplete="postal-code"
              inputMode={country === "US" ? "numeric" : "text"}
              className="tabular-nums"
            />
            <StepProblem of="postal-code" problems={problems} />
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full">
          {t("onboarding.continue")}
        </Button>
      </form>
    </StepShell>
  );
}
