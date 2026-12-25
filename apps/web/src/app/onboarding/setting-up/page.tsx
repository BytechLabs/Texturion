"use client";

import {
  SIGNUP_SOURCE_LABELS,
  SIGNUP_SOURCE_PROMPT,
  SIGNUP_SOURCES,
} from "@loonext/shared";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, Circle, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { portVoiceExceptionCopy } from "@/components/porting/copy";
import {
  provisioningWaitCopy,
  REGISTRATION_COPY,
} from "@/components/registration/copy";
import { useNow } from "@/lib/use-now";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberReveal } from "@/components/ui/number-reveal";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { trackCheckoutCompleted } from "@/lib/analytics/events";
import { ApiError } from "@/lib/api/error";
import { keys } from "@/lib/api/keys";
import {
  useConfirmCheckout,
  useOnboardingResendOtp,
  useOnboardingUpdateCompany,
  useOnboardingVerifyOtp,
} from "@/lib/api/onboarding";
import { usePortRequestsForCompany } from "@/lib/api/porting";
import { formatPhone } from "@/lib/format/phone";
import { cn } from "@/lib/utils";

import { StepError, StepLoading } from "../step-shell";
import { hasPaid, owesUsRegistration, pendingRegistrationStep } from "../steps";
import { useOnboardingState } from "../use-onboarding-state";
import { setupHeadline } from "./headline";
import { portChecklistCopy, resolvePortChecklistItem } from "./port-item";
import type { PortChecklistItem } from "./port-item";
import { useProvisioningEvents } from "./use-provisioning-events";

/**
 * /onboarding/setting-up — the realtime checklist (G7 step 6, SPEC §4.1
 * step 6): three rows animating pending→done off `number.updated` /
 * `registration.updated` Broadcast events. The number reveals in 36px
 * tabular type with a copy button; the US registration row stays honestly
 * pending with the SPEC §4.4 sentence; the sole-prop OTP input appears here
 * while the code is outstanding; CA-only goes straight to done.
 *
 * A port-in signup (PORTING.md §8.1) swaps the "Creating your number" row for
 * an honest transfer item: the Telnyx order rests at `draft` until the LOA +
 * a recent bill are uploaded and submitted (§3.5/§4 P5), so the required
 * document step is surfaced LOUDLY here — nothing advances by itself until
 * the owner acts. Once submitted, the row carries the honest multi-week
 * window and a link to the Settings → Numbers tracker.
 */

type RowStatus = "done" | "working" | "waiting" | "action" | "stalled";

function RowIcon({ status, order = 0 }: { status: RowStatus; order?: number }) {
  if (status === "done") {
    return (
      <span
        // §3.4 signature moment: the gentle green check cascade, via the
        // tokens-track `app-motion-check-cascade` class + `--cascade-delay` so
        // rows settle in order. A done step is a genuine positive, so it turns
        // the encouraging success green (§2.1), not petrol. The globals.css
        // reduced-motion base rule zeroes the animation for free.
        className="app-motion-check-cascade flex size-6 items-center justify-center rounded-full bg-success text-white"
        style={{ "--cascade-delay": `${order * 140}ms` } as React.CSSProperties}
      >
        <Check className="size-4" strokeWidth={2.25} aria-hidden />
      </span>
    );
  }
  if (status === "working") {
    return (
      <span className="flex size-6 items-center justify-center text-primary">
        <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
      </span>
    );
  }
  if (status === "action" || status === "stalled") {
    // "action" needs the user; "stalled" means provisioning is taking longer
    // than usual (automatic retries are still running / the number just hasn't
    // landed). Either way a spinner would promise progress that isn't visibly
    // happening — the calm amber alert is honest. Matches the port card's
    // exception treatment.
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-warning/15 text-amber-800 dark:text-warning">
        <AlertTriangle className="size-4" strokeWidth={2} aria-hidden />
      </span>
    );
  }
  return (
    <span className="flex size-6 items-center justify-center text-tertiary">
      <Circle className="size-5" strokeWidth={1.75} aria-hidden />
    </span>
  );
}

function ChecklistRow({
  status,
  title,
  order = 0,
  children,
}: {
  status: RowStatus;
  title: string;
  /** Position in the list — drives the check-cascade stagger (§3.4). */
  order?: number;
  children?: React.ReactNode;
}) {
  const t = useT();
  return (
    <li className="flex gap-4 py-5 first:pt-0 last:pb-0">
      <RowIcon status={status} order={order} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p
          className={cn(
            "text-sm font-medium transition-colors duration-200 ease-out",
            status === "waiting" && "text-muted-foreground",
          )}
        >
          {title}
          <span className="sr-only">
            {status === "done"
              ? t("onboarding.rowDone")
              : (status === "action"
                ? t("onboarding.rowNeedsAttention")
                : t("onboarding.rowInProgress"))}
          </span>
        </p>
        {children}
      </div>
    </li>
  );
}

/** Sole-prop OTP row (§4.2): 6-digit input + resend with a 60s cooldown. */
function OtpRow({
  companyId,
  phone,
  canEnter,
}: {
  companyId: string;
  phone: string | null;
  canEnter: boolean;
}) {
  const t = useT();
  const verify = useOnboardingVerifyOtp();
  const resend = useOnboardingResendOtp();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function onVerify() {
    setError(null);
    setNotice(null);
    if (!/^\d{6}$/.test(code)) {
      setError(t("onboarding.otpCodeError"));
      return;
    }
    try {
      await verify.mutateAsync({ companyId, code });
      // Success flips the brand row — the checklist re-renders from state.
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("onboarding.genericError"),
      );
    }
  }

  async function onResend() {
    setError(null);
    setNotice(null);
    try {
      await resend.mutateAsync({ companyId });
      setCooldown(60);
      setNotice(t("onboarding.otpResent"));
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("onboarding.genericError"),
      );
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {REGISTRATION_COPY.otpPending(phone ? formatPhone(phone) : t("onboarding.yourMobileFallback"), t)}
        {phone && <CopyablePhoneNumber number={phone} iconOnly className="ms-2 align-middle" />}
      </p>
      {canEnter ? (
        <>
          <div className="flex items-center gap-2">
            <Input
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replaceAll(/\D/g, "").slice(0, 6))
              }
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              aria-label={t("onboarding.otpAria")}
              className="w-32 tabular-nums"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => { void onVerify(); }}
              disabled={verify.isPending}
            >
              {verify.isPending
                ? t("onboarding.checking")
                : t("onboarding.otpVerify")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { void onResend(); }}
              disabled={cooldown > 0 || resend.isPending}
            >
              {cooldown > 0
                ? t("onboarding.otpResendIn", { seconds: cooldown })
                : t("onboarding.otpResend")}
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          {t("onboarding.otpOwnerOnly")}
        </p>
      )}
    </div>
  );
}

/** Human date for the confirmed switch-over (mirrors the Settings port card). */
function switchDate(iso: string | null, t: Translate): string {
  if (!iso) return t("onboarding.switchDateFallback");
  return new Date(iso).toLocaleDateString(t.locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/**
 * The port item body (PORTING.md §8.1/§9). The user-gated phases get a loud
 * petrol CTA into Settings → Numbers (where the documents form and submit
 * live); the carrier-side phases reuse the §9 banner copy plus a quiet
 * tracking link. Members see who acts instead of a button they can't use.
 */
function PortRow({
  item,
  canAct,
}: {
  item: PortChecklistItem;
  canAct: boolean;
}) {
  const t = useT();
  const copy = portChecklistCopy(t);
  const { port, phase } = item;

  if (phase === "needs_documents" || phase === "needs_submit") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {canAct
            ? (phase === "needs_documents"
              ? copy.needsDocuments
              : copy.needsSubmit)
            : copy.memberDocuments}
        </p>
        {canAct ? (
          <Button asChild>
            <Link href="/settings/numbers">
              {phase === "needs_documents"
                ? copy.needsDocumentsCta
                : copy.needsSubmitCta}
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  if (phase === "needs_fix") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {portVoiceExceptionCopy(port.rejection_reason, t)}
        </p>
        {canAct ? (
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/numbers">
              {t("onboarding.fixAndResubmit")}
            </Link>
          </Button>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {t("onboarding.fixMemberNote")}
          </p>
        )}
      </div>
    );
  }

  // Carrier-side phases — honest §9 copy, nothing for the user to do here.
  let body;
  if (phase === "date_confirmed") {
    body = t("settingsMore.portStateFocConfirmed", {
      date: switchDate(port.foc_date, t),
    });
  } else if (phase === "texting_activating") {
    body = t("settingsMore.portStateNumberSwitched");
  } else if (phase === "texting_delayed") {
    body = t("settingsMore.portStateMessagingException");
  } else {
    body = `${t("settingsMore.portStateSubmitted")} ${copy.inReviewWindow}`;
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{body}</p>
      <Link
        href="/settings/numbers"
        className="inline-block text-[13px] font-medium text-primary underline-offset-4 hover:underline"
      >
        {copy.trackLink}
      </Link>
    </div>
  );
}

function SettingUp() {
  const t = useT();
  const state = useOnboardingState();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const checkoutSuccess = searchParams.get("checkout") === "success";
  const sessionId = searchParams.get("session_id");
  const confirmCheckout = useConfirmCheckout();
  const confirmInFlight = useRef(false);

  useProvisioningEvents(state.companyId);
  // Ticks the progressive provisioning copy (before any early return — hook order).
  const now = useNow();
  // A port-in signup replaces the provisioning row (PORTING.md §8.1) — the
  // list rides the same cache the Settings tracker uses, refreshed by the
  // `port.updated` broadcast wired in useProvisioningEvents.
  const ports = usePortRequestsForCompany(state.companyId);

  const { company } = state;
  // Redirect guard: this screen is the post-payment surface only. A
  // just-returned checkout (webhook still processing) is allowed through and
  // shows the "confirming payment" row until the subscription flips.
  const paid = company ? hasPaid(company.subscription_status) : false;
  const confirming = company !== null && !paid && checkoutSuccess;
  const registrationStep = paid && state.snapshot ? pendingRegistrationStep(state.snapshot) : null;

  // Funnel: the checkout return confirmed as paid (client view; the Stripe
  // webhook's server-side event stays authoritative). The helper's
  // once-per-tab guard absorbs this screen's constant poll-driven re-renders.
  useEffect(() => {
    if (checkoutSuccess && paid) trackCheckoutCompleted();
  }, [checkoutSuccess, paid]);
  let redirectTo: string | null = null;
  if (state.status === "ready") {
    if (company === null) {
      redirectTo = "/onboarding";
    } else if (checkoutSuccess && registrationStep && state.snapshot?.canManageRegistration) {
      redirectTo = `/onboarding/${registrationStep}`;
    } else if (!paid && !checkoutSuccess) {
      redirectTo = "/onboarding/plan";
    }
  }
  useEffect(() => {
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  // Resilience nudge: on the return from Checkout, actively confirm the session
  // so the subscription flips active WITHOUT waiting on the webhook (delayed in
  // prod, never forwarded in local dev). Retries on a 4s cadence until paid;
  // the endpoint is idempotent and owner/admin-only, and a ref keeps at most
  // one request in flight. Once `confirming` clears (paid), the interval tears
  // down. This is what stops the setting-up screen sitting forever on
  // "Confirming your payment" and /for-you bouncing back to /onboarding/plan.
  const isOwnerAdmin = state.role === "owner" || state.role === "admin";
  const shouldConfirm =
    state.status === "ready" && confirming && sessionId !== null && isOwnerAdmin;
  const confirmMutateAsync = confirmCheckout.mutateAsync;
  useEffect(() => {
    const cid = state.companyId;
    if (!shouldConfirm || !cid || !sessionId) return;
    let cancelled = false;
    const run = async () => {
      if (confirmInFlight.current) return;
      confirmInFlight.current = true;
      try {
        await confirmMutateAsync({ companyId: cid, sessionId });
        if (!cancelled) {
          void queryClient.invalidateQueries({
            queryKey: keys.company(cid),
            refetchType: "active",
          });
        }
      } catch {
        // Best-effort — the 4s poll and (in prod) the webhook remain backstops.
      } finally {
        confirmInFlight.current = false;
      }
    };
    void run();
    const timer = setInterval(() => void run(), 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [shouldConfirm, state.companyId, sessionId, confirmMutateAsync, queryClient]);

  // Quiet fallback for the moments with no Broadcast signal: the checkout
  // webhook hasn't run yet (no company update event exists) and the window
  // before the phone_numbers row's first status UPDATE. Poll until an ACTIVE
  // number exists so a missed broadcast (or a local dev provisioning nudge)
  // still converges the checklist; realtime drives everything else.
  const needsNudge =
    state.status === "ready" &&
    company !== null &&
    (confirming || !company.numbers.some((n) => n.status === "active"));
  const { companyId } = state;
  useEffect(() => {
    if (!needsNudge || !companyId) return;
    const timer = setInterval(() => {
      void queryClient.invalidateQueries({
        queryKey: keys.company(companyId),
        refetchType: "active",
      });
      void queryClient.invalidateQueries({
        queryKey: keys.registration(companyId),
        refetchType: "active",
      });
    }, 4000);
    return () => clearInterval(timer);
  }, [needsNudge, companyId, queryClient]);

  if (state.status === "error") return <StepError onRetry={state.handleRetry} />;
  if (
    state.status !== "ready" ||
    !company ||
    !companyId ||
    redirectTo ||
    // Wait for the port list too — rendering "Creating your number — under a
    // minute" and then swapping to the transfer item would flash a lie. On a
    // ports error we fall back to the plain row rather than blocking setup.
    ports.isPending
  ) {
    return <StepLoading />;
  }

  const activeNumber = company.numbers.find((n) => n.status === "active");
  const provisionFailed =
    !activeNumber && company.numbers.some((n) => n.status === "provision_failed");
  // A failed provision the retry loop can't fix (no inventory / out of attempts):
  // the user must CHOOSE another number. Honest + actionable, never a passive
  // "stalled, nothing to do" row.
  const failedNeedsChoice = activeNumber
    ? undefined
    : company.numbers.find(
        (n) =>
          n.status === "provision_failed" &&
          (n.failure_reason === "no_inventory" ||
            (n.provision_attempts ?? 0) >= 5),
      );
  const numberActionNeeded = Boolean(failedNeedsChoice);
  const provisioningNumber = company.numbers.find(
    (n) => n.status === "provisioning",
  );
  // Non-cancelled port + no active number → the honest transfer item replaces
  // the provisioning row. Everyone else keeps today's behavior.
  const portItem = resolvePortChecklistItem(
    company.numbers,
    ports.data?.data ?? [],
  );

  const owes = owesUsRegistration(company);
  const brand = state.registration?.brand ?? null;
  const campaign = state.registration?.campaign ?? null;
  const campaignApproved =
    campaign?.status === "approved" && campaign.deactivated_at === null;
  const registrationRejected =
    brand?.status === "rejected" || campaign?.status === "rejected";
  const rejectionReason =
    (campaign?.status === "rejected"
      ? campaign.rejection_reason
      : brand?.rejection_reason) ?? t("onboarding.rejectionFallback");
  const otpPending =
    brand?.sole_proprietor === true &&
    (brand.status === "submitted" || brand.status === "pending");
  const otpPhone =
    typeof brand?.data?.mobilePhone === "string"
      ? brand.data.mobilePhone
      : null;
  const canActOnRegistration = state.role === "owner" || state.role === "admin";

  let numberStatus: RowStatus;
  if (activeNumber) {
    numberStatus = "done";
  } else if (numberActionNeeded) {
    numberStatus = "action";
  } else if (provisionFailed) {
    numberStatus = "stalled";
  } else if (portItem?.actionNeeded) {
    numberStatus = "action";
  } else {
    numberStatus = "working";
  }
  let registrationStatus: RowStatus;
  if (!owes || campaignApproved) {
    registrationStatus = "done";
  } else if (registrationStep || otpPending) {
    registrationStatus = "action";
  } else if (confirming) {
    registrationStatus = "waiting";
  } else {
    registrationStatus = "working";
  }
  const inboxStatus: RowStatus = activeNumber ? "done" : "waiting";

  // The §3.4 peak: once the number lands, the heading carries the app's ONE
  // exclamation mark (G10) and the number reveals below. Until then it stays a
  // calm, honest present-tense status line.
  const numberReady = Boolean(activeNumber?.number_e164);
  // The number landing is not the whole checklist. Carrier registration runs
  // for days after it, so claiming every row is live the moment the number
  // arrives contradicts the row right underneath, which is still counting
  // business days (and, on the OTP path, is waiting on the reader).
  const everyRowDone =
    numberStatus === "done" &&
    registrationStatus === "done" &&
    inboxStatus === "done";
  const aRowNeedsYou =
    numberActionNeeded || portItem?.actionNeeded || otpPending || registrationStep !== null;

  let setupAction;
  if (owes) {
    if (campaignApproved) {
      setupAction = (
        <p className="text-sm text-muted-foreground">
          {t("shell.regApproved")}
        </p>
      );
    } else if (registrationStep) {
      setupAction = (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {t(registrationStep === "business" ? "shell.regBusinessDetailsNeeded" : "shell.regTextingDetailsNeeded")}
          </p>
          {canActOnRegistration ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/onboarding/${registrationStep}`}>
                {t("shell.regFinishRegistration")}
              </Link>
            </Button>
          ) : null}
        </div>
      );
    } else if (registrationRejected) {
      setupAction = (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {REGISTRATION_COPY.rejected(rejectionReason, t)}
          </p>
          {canActOnRegistration ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/numbers">
                {t("onboarding.fixAndResubmit")}
              </Link>
            </Button>
          ) : null}
        </div>
      );
    } else if (otpPending) {
      setupAction = (
        <OtpRow
          companyId={companyId}
          phone={otpPhone}
          canEnter={canActOnRegistration}
        />
      );
    } else {
      setupAction = (
        <p className="text-sm text-muted-foreground">
          {t("shell.regPending")}
        </p>
      );
    }
  } else {
    setupAction = (
      <p className="text-sm text-muted-foreground">
        {t("onboarding.registrationNotNeeded")}
      </p>
    );
  }

  function renderNumberStatus() {
    if (activeNumber?.number_e164) {
      return (
        // §3.4 number reveal via the tokens-track primitive: the
        // emotional-number scale + fade-rise + copy button.
        <NumberReveal
          value={formatPhone(activeNumber.number_e164)}
          copyValue={activeNumber.number_e164}
          copyable
        />
      );
    }
    if (confirming) {
      return (
        <p className="text-sm text-muted-foreground">
          {t("onboarding.confirmingPayment")}
        </p>
      );
    }
    if (numberActionNeeded) {
      return (
        <div className="space-y-2">
          <p className="text-sm text-foreground">
            {REGISTRATION_COPY.numberActionNeeded(
              // Only interpolate the area code for a real no-inventory
              // failure; a 'timeout' flip must read the honest generic line,
              // never a false "couldn't get a number in area code X".
              failedNeedsChoice?.failure_reason === "no_inventory"
                ? (failedNeedsChoice?.requested_area_code ?? null)
                : null,
              t,
            )}
          </p>
          <Link
            href="/settings/numbers"
            className="inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("onboarding.chooseYourNumber")}
          </Link>
        </div>
      );
    }
    return (
      <p className="text-sm text-muted-foreground">
        {provisionFailed
          ? t("shell.regNumberDelayed")
          : provisioningWaitCopy(provisioningNumber?.created_at, now, t)}
      </p>
    );
  }

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        {/* §3.4: the hero line carries the app's ONE exclamation mark once the
            number lands (G10). */}
        <h1 className="app-hero-line">
          {numberReady
            ? t("onboarding.numberReadyTitle")
            : t("onboarding.settingUpTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {setupHeadline({ numberReady, everyRowDone, aRowNeedsYou }, t)}
        </p>
      </div>

      <ul
        className="divide-y divide-border-subtle rounded-lg border border-border bg-card px-6 py-5"
        aria-live="polite"
      >
        {portItem ? (
          // Port-in: the honest transfer item (PORTING.md §8.1) — never the
          // "under a minute" provisioning copy, which would flatly contradict
          // the multi-week transfer window.
          <ChecklistRow
            status={numberStatus}
            order={0}
            title={portChecklistCopy(t).title}
          >
            <PortRow item={portItem} canAct={canActOnRegistration} />
          </ChecklistRow>
        ) : (
          <ChecklistRow
            status={numberStatus}
            order={0}
            title={t("onboarding.rowCreatingNumber")}
          >
            {renderNumberStatus()}
          </ChecklistRow>
        )}

        <ChecklistRow
          status={registrationStatus}
          order={1}
          title={t("onboarding.rowRegistering")}
        >
          {setupAction}
        </ChecklistRow>

        <ChecklistRow
          status={inboxStatus}
          order={2}
          title={t("onboarding.rowInboxReady")}
        >
          <div className={cn("space-y-3", activeNumber && "animate-in fade-in duration-300 ease-out")}>
            <p className="text-sm text-muted-foreground">
              {t(activeNumber ? "onboarding.inboxReadyHint" : "onboarding.inboxWaitingHint")}
            </p>
            <Button asChild size={activeNumber ? "lg" : "sm"} variant={activeNumber ? "default" : "outline"}>
              <Link href="/inbox">{t("onboarding.openInbox")}</Link>
            </Button>
          </div>
        </ChecklistRow>
      </ul>

      {paid && state.role === "owner" && company.signup_source === null ? (
        <SourceQuestion companyId={companyId} />
      ) : null}
    </div>
  );
}

/** #288: one tap, once. It goes away as soon as it is answered. */
function SourceQuestion({ companyId }: { companyId: string }) {
  const t = useT();
  const update = useOnboardingUpdateCompany();
  return (
    <fieldset className="space-y-3" disabled={update.isPending}>
      <legend className="text-sm font-medium">{t(SIGNUP_SOURCE_PROMPT)}</legend>
      <div className="flex flex-wrap gap-2">
        {SIGNUP_SOURCES.map((source) => (
          <Button
            key={source}
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              update.mutate(
                { companyId, signup_source: source },
                { onError: () => toast.error(t("onboarding.saveChangeFailed")) },
              )
            }
          >
            {t(SIGNUP_SOURCE_LABELS[source])}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

export default function SettingUpPage() {
  // useSearchParams requires a Suspense boundary during prerender.
  return (
    <Suspense fallback={<StepLoading />}>
      <SettingUp />
    </Suspense>
  );
}
