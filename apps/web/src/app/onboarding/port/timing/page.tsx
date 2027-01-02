"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepCompleted } from "@/lib/analytics/events";
import {
  openPort,
  useCreatePortRequestForCompany,
  usePortRequestsForCompany,
  useWithdrawPortForCompany,
} from "@/lib/api/porting";
import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import type { CreatePortRequestInput } from "@/lib/api/types";

import { StepError, StepLoading, StepShell } from "../../step-shell";
import { stepProgress } from "../../steps";
import { usePortWizardGuard } from "../use-port-wizard";

/**
 * Port sub-step 4 (PORTING.md §8.1 steps 5–6): an optional requested switch-over
 * date, the honest window, and the opt-in "tide-me-over" number. Submitting
 * creates the `POST /v1/port-requests` draft (the server re-validates + re-runs
 * the portability check as its gate) — during onboarding the company is
 * `incomplete`, so the Telnyx order is DEFERRED to the paid checkout webhook
 * (paid-first, D16). The signed LOA + recent bill are uploaded AFTER payment
 * (§3.2) — we set that expectation here rather than collecting files pre-pay.
 * On success the draft is cleared and the standard dispatcher takes over into
 * registration (or straight to the plan for CA-no-US).
 */
export default function PortTimingPage() {
  const t = useT();
  const { onboarding, port, ready } = usePortWizardGuard("timing");
  const router = useRouter();
  const queryClient = useQueryClient();
  const createPort = useCreatePortRequestForCompany();
  const ports = usePortRequestsForCompany(onboarding.companyId);
  const withdrawPort = useWithdrawPortForCompany();
  const bridgeId = useId();

  const [focDate, setFocDate] = useState("");
  const [wantsBridge, setWantsBridge] = useState(false);
  const [seeded, setSeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One idempotency key per port ATTEMPT (this mounted flow): minted lazily on
  // first submit and REUSED across retries so a retried submit replays the same
  // row (§7) instead of creating a duplicate port. A genuinely new attempt is a
  // fresh mount → a fresh key.
  const idempotencyKeyRef = useRef<string | null>(null);
  /** The request this one replaces, noted on the first try so a retry can't withdraw the new one. */
  const replacedRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!ready || seeded) return;
    setSeeded(true);
    if (port.focDatetimeRequested) {
      setFocDate(port.focDatetimeRequested.slice(0, 10));
    }
    if (port.wantsBridgeNumber !== undefined) {
      setWantsBridge(port.wantsBridgeNumber);
    }
  }, [ready, seeded, port]);

  if (onboarding.status === "error") {
    return <StepError onRetry={onboarding.handleRetry} />;
  }
  if (!ready || !onboarding.snapshot || ports.isLoading) return <StepLoading />;

  const { companyId } = onboarding;
  const progress = stepProgress("number", { port: "timing" });

  async function onSubmit() {
    setError(null);
    if (!companyId) {
      setError(t("onboarding.portWorkspaceError"));
      return;
    }
    if (
      !port.phoneE164 ||
      !port.entityName ||
      !port.authPersonName ||
      !port.accountNumber ||
      !port.serviceStreet ||
      !port.serviceLocality ||
      !port.serviceAdminArea ||
      !port.servicePostalCode
    ) {
      setError(t("onboarding.portDetailsMissing"));
      return;
    }

    const body: CreatePortRequestInput = {
      phone_e164: port.phoneE164,
      entity_name: port.entityName,
      auth_person_name: port.authPersonName,
      account_number: port.accountNumber,
      service_street: port.serviceStreet,
      service_locality: port.serviceLocality,
      service_admin_area: port.serviceAdminArea,
      service_postal_code: port.servicePostalCode,
      wants_bridge_number: wantsBridge,
      ...(port.serviceExtended ? { service_extended: port.serviceExtended } : {}),
      ...(port.billingPhoneNumber
        ? { billing_phone_number: port.billingPhoneNumber }
        : {}),
      ...(port.pinPasscode ? { pin_passcode: port.pinPasscode } : {}),
      ...(focDate
        ? { foc_datetime_requested: new Date(`${focDate}T12:00:00Z`).toISOString() }
        : {}),
    };

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }
    if (replacedRef.current === undefined) {
      replacedRef.current = openPort(ports.data?.data)?.id ?? null;
    }
    try {
      if (replacedRef.current) {
        await withdrawPort.mutateAsync({ companyId, portId: replacedRef.current });
        replacedRef.current = null;
      }
      await createPort.mutateAsync({
        companyId,
        body,
        // Stable per port attempt so a retry replays the same row (§7).
        idempotencyKey: idempotencyKeyRef.current,
      });
      // The port draft now exists (deferred to the paid webhook). Clear the
      // local draft and hand off to the dispatcher → registration or plan.
      onboarding.clearDraft();
      await queryClient.invalidateQueries({ queryKey: keys.company(companyId) });
      trackOnboardingStepCompleted("port_timing");
      router.push("/onboarding");
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("onboarding.portSaveFailed"),
      );
    }
  }

  return (
    <StepShell
      step="port_timing"
      backHref="/onboarding/port/address"
      index={progress.index}
      total={progress.total}
      title={t("onboarding.portTimingTitle")}
      subtitle={t("onboarding.portTimingSubtitle")}
    >
      <div className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="foc-date" className="block">
            {t("onboarding.portFocDateLabel")}{" "}
            <span className="font-normal text-muted-foreground">
              {t("onboarding.optional")}
            </span>
          </Label>
          <Input
            id="foc-date"
            type="date"
            value={focDate}
            // A switch-over date can only be today or later — a past date is
            // never a valid port request.
            min={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setFocDate(e.target.value)}
            className="tabular-nums"
          />
        </div>

        {/* Opt-in tide-me-over number (D16 / §8.1 step 6), default OFF. */}
        <label htmlFor={bridgeId} className="flex items-center gap-3">
          <Checkbox
            id={bridgeId}
            checked={wantsBridge}
            onCheckedChange={(checked) => setWantsBridge(checked === true)}
          />
          {t("onboarding.portBridgeLabel")}
        </label>

        {/* Documents come after payment (§3.2 / D16). */}
        <p className="text-sm text-muted-foreground">
          {t("onboarding.portDocumentsNote")}
        </p>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <Button
          size="lg"
          className="w-full"
          onClick={() => void onSubmit()}
          disabled={createPort.isPending || withdrawPort.isPending}
        >
          {createPort.isPending
            ? t("onboarding.portSavingTransfer")
            : t("onboarding.continue")}
        </Button>
      </div>
    </StepShell>
  );
}
