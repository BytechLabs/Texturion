"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { billingCurrencyOf, readRejection } from "@loonext/shared";
import { Check, CircleDashed, PauseCircle } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { pauseQueryEnabled } from "@/components/settings/pause-plan";
import { pauseReadOf } from "@/components/settings/pause-read";
import { RegistrationFixForm } from "@/components/settings/registration-fix-form";
import { RejectionNotice } from "@/components/settings/rejection-notice";
import { SettingsCard } from "@/components/settings/section";
import { WarnBadge } from "@/components/settings/warn-badge";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import {
  usRegistrationFee,
  usRegistrationPausedTerms,
  usRegistrationStarted,
  usRegistrationTail,
  usRegistrationTerms,
  usRegistrationTiming,
} from "@/components/settings/us-registration-timing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { usePauseOffer } from "@/lib/api/billing";
import { ApiError } from "@/lib/api/error";
import {
  useEnableUsTexting,
  useRegistration,
  useResendRegistrationOtp,
  useVerifyRegistrationOtp,
} from "@/lib/api/registration";
import type {
  CompanyView,
  RegistrationRow,
  RegistrationState,
} from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";
import { cn } from "@/lib/utils";

function shortDate(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
  });
}

type StepState = "done" | "active" | "todo";

function Step({
  state,
  label,
  detail,
  last = false,
}: {
  state: StepState;
  label: string;
  detail?: string;
  last?: boolean;
}) {
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border",
            state === "done" && "border-transparent bg-success/15 text-success",
            state === "active" && "border-warning/50 bg-warning/10 text-warning",
            state === "todo" && "border-border text-muted-foreground",
          )}
          aria-hidden
        >
          {state === "done" ? (
            <Check className="size-3.5" strokeWidth={2.5} />
          ) : (
            <CircleDashed className="size-3.5" strokeWidth={1.75} />
          )}
        </span>
        {!last && <span className="w-px flex-1 bg-border" aria-hidden />}
      </div>
      <div className={cn("pb-4", last && "pb-0")}>
        <p
          className={cn(
            "text-sm font-medium",
            state === "todo" && "text-muted-foreground",
          )}
        >
          {label}
        </p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
    </li>
  );
}

/** The code that proves a sole proprietor's mobile is theirs (SPEC §4.2). */
function CodeForm({ brand }: { brand: RegistrationRow }) {
  const t = useT();
  const verify = useVerifyRegistrationOtp();
  const resend = useResendRegistrationOtp();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const phone = brand.data?.mobilePhone;

  return (
    <form
      // A submit before the page is ready sends the code in the body, never the address.
      method="post"
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        verify.mutate(code, {
          onSuccess: () => toast.success(t("settingsMore.regOtpVerified")),
          onError: (cause) =>
            setError(
              cause instanceof ApiError ? cause.message : t("settingsMore.regOtpFailed"),
            ),
        });
      }}
    >
      <Label htmlFor="otp-code" className="leading-normal">
        {typeof phone === "string"
          ? t("settingsMore.regOtpLead", { phone: formatPhone(phone).replace(" ", "\u00A0") })
          : t("settingsMore.regOtpCodeInvalid")}
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="otp-code"
          value={code}
          onChange={(event) =>
            setCode(event.target.value.replaceAll(/\D/g, "").slice(0, 6))
          }
          inputMode="numeric"
          autoComplete="one-time-code"
          // The usual outline all but disappears on a dark card.
          className="w-36 tabular-nums dark:border-control"
        />
        <Button type="submit" disabled={verify.isPending || code.length < 6}>
          {verify.isPending
            ? t("settingsMore.regOtpChecking")
            : t("settingsMore.regOtpVerify")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={resend.isPending}
        onClick={() =>
          resend.mutate(undefined, {
            onSuccess: () => toast.success(t("settingsMore.regOtpResent")),
            onError: (cause) =>
              toast.error(
                cause instanceof ApiError
                  ? cause.message
                  : t("settingsMore.regOtpResendFailed"),
              ),
          })
        }
      >
        {resend.isPending
          ? t("settingsMore.regOtpSending")
          : t("settingsMore.regOtpResend")}
      </Button>
    </form>
  );
}

/** CA companies with US texting off: the owner's enable-US flow (SPEC §4.2). */
function EnableUsCard({ company }: { company: CompanyView }) {
  const t = useT();
  const { role } = useActiveCompany();
  const enable = useEnableUsTexting();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * #525 — is this workspace paused, and may we say so?
   *
   * `paused_at` is a `billing.manage` fact behind `GET /v1/billing/pause` and
   * deliberately NOT on `company_view`, so it is read here the same way the
   * billing screen reads it and run through `PauseRead` rather than a boolean.
   * An owner holds `billing.manage`, so the one reader who can buy this can
   * always ask.
   *
   * ASKED FROM THE CARD RATHER THAN FROM THE DIALOG, and that costs two Stripe
   * round trips server-side on a screen that is otherwise cheap. It is worth
   * it: the answer decides whether this card INVITES the purchase at all, so a
   * dialog-time read would leave the invitation missing from the surface that
   * has to carry it, and would settle the terms a beat after the reader started
   * reading them. `pauseQueryEnabled` keeps it off every workspace that cannot
   * be paused, the query key is shared with the billing screen (one request
   * answers both within a session), and this card only exists for a CA
   * workspace that has not enabled US texting.
   */
  const askPause = pauseQueryEnabled(role === "owner", company);
  const pauseQuery = usePauseOffer(askPause);
  const timing = usRegistrationTiming(pauseReadOf(askPause, pauseQuery));

  const currency = billingCurrencyOf(company.billing_currency);
  const fee = usRegistrationFee(currency, t.locale);
  const tail = usRegistrationTail(timing, t);

  return (
    <SettingsCard id="us-texting"
      title={t("settingsMore.regUsTextingTitle")}
      description={t("settingsMore.regUsTextingDescription")}
    >
      {role === "owner" ? (
        <div className="space-y-4">
          {/* #525: ABOVE the control, because it answers the question a paused
              owner asks before pressing anything — "is this even open to me
              right now" — and an answer that arrives after the press is an
              answer they never got. It leads with the reason to do it now; what
              the pause blocks is a term of the sale and is stated in the dialog
              where they agree to it. Rendered only on a CONFIRMED pause: on a
              read still in flight or one that failed, the card is the card it
              has always been. *Applying: Prioritize Intent & the PauseRead rule
              that a screen may not state a fact it has not read.* */}
          {timing === "paused" && (
            <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
              <PauseCircle
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden
              />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {t("settingsMore.usRegPausedHeading")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t("settingsMore.usRegPausedNote")}
                </p>
              </div>
            </div>
          )}
          <Button
            className="h-auto min-h-9 max-w-full whitespace-normal"
            onClick={() => setConfirming(true)}
          >
            {t("settingsMore.regEnableUsAction", { fee })}
          </Button>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            tone="default"
            title={t("settingsMore.regEnableUsConfirmTitle")}
            // The terms every reader gets. `tail` is null while the pause is
            // unread: the sentence it would add ("we email you when it's live")
            // is the one a pause makes misleading, so it is withheld.
            description={`${usRegistrationTerms(currency, t)}${tail ? ` ${tail}` : ""}`}
            cancelLabel={t("settingsMore.regNotNow")}
            confirmLabel={t("settingsMore.regEnableUs")}
            pendingLabel={t("settingsMore.regStarting")}
            pending={enable.isPending}
            onConfirm={() => {
              setError(null);
              enable.mutate(undefined, {
                onSuccess: () => {
                  setConfirming(false);
                  toast.success(usRegistrationStarted(timing, t));
                },
                onError: (cause) =>
                  setError(
                    cause instanceof ApiError
                      ? cause.message
                      : t("settingsMore.regEnableUsFailed"),
                  ),
              });
            }}
          >
          {/* #525: three facts as three lines. Only the last one changes an
              expectation, and a clause buried at the end of a long
              paragraph is the clause that gets skimmed past — at the moment
              somebody is agreeing to a charge. *Applying: Chunking.* */}
          {timing === "paused" && (
            <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
              <PauseCircle
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden
              />
              <ul className="space-y-2">
                {usRegistrationPausedTerms(currency, t).map((line) => (
                  <li key={line} className="text-sm text-muted-foreground">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          </ConfirmDialog>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("settingsMore.regAskOwnerEnableUs", { fee })}
        </p>
      )}
    </SettingsCard>
  );
}

/** Whether this business texts US numbers, or has yet to turn that on (Canada only). */
export function needsRegistration(company: CompanyView): boolean {
  return company.country !== "CA" || company.us_texting_enabled;
}

/**
 * Whether carriers still have to approve this business before it can text US
 * customers. False for one that never asked to, which is offered it instead.
 */
export function isRegistrationUnfinished(
  company: CompanyView,
  registration: RegistrationState | undefined,
): boolean {
  return needsRegistration(company) && (registration === undefined || !isApproved(registration));
}

function isApproved({ brand, campaign }: RegistrationState): boolean {
  return (
    brand?.status !== "rejected" &&
    campaign?.status === "approved" &&
    campaign.deactivated_at === null
  );
}

/**
 * Whether everything is sent and only the carriers' answer is missing. The texts stay a
 * draft until the business is approved, and then the server sends them by itself.
 */
function isInReview(company: CompanyView, { brand, campaign }: RegistrationState): boolean {
  return (
    brand !== null &&
    campaign !== null &&
    ["submitted", "pending", "approved"].includes(brand.status) &&
    ["draft", "submitted", "pending"].includes(campaign.status) &&
    campaign.deactivated_at === null &&
    !company.registration.completion_step
  );
}

/** The registration once there is nothing left to do about it: one line (D211). */
export function ApprovedRegistrationRow() {
  const t = useT();
  const approvedAt = useRegistration().data?.campaign?.approved_at;
  return (
    <div id="us-registration">
      <ItemRow
        title={t("settingsMore.regSectionTitle")}
        detail={
          approvedAt
            ? t("settingsMore.regApprovedOn", {
                date: new Date(approvedAt).toLocaleDateString(t.locale, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }),
              })
            : t("settingsMore.regLive")
        }
      />
    </div>
  );
}

/** The registration while it is unfinished, or the offer to start one in Canada. */
export function RegistrationSection({ company }: { company: CompanyView }) {
  const t = useT();
  const { role } = useActiveCompany();
  const registration = useRegistration();
  const canEdit = role === "owner" || role === "admin";
  // #352: the notice focuses the field the rejection concerns, scoped to the
  // form rather than reaching across the document for a name attribute.
  // Declared here, above every early return — hooks must run in the same order
  // on every render, and this component returns early four times below.
  const fixFormRef = useRef<HTMLDivElement | null>(null);

  // No registration owed: CA company that hasn't enabled US texting.
  if (!needsRegistration(company)) {
    // #328: signed in, so the currency is the company's own, not the visitor
    // country signal the marketing pages read. #525: the whole row goes in
    // rather than the currency alone — the card also needs `plan` and
    // `subscription_status` to decide whether asking about a pause is even a
    // question this workspace can have.
    return <EnableUsCard company={company} />;
  }

  if (registration.isPending) {
    return (
      <SettingsCard id="us-registration" title={t("settingsMore.regSectionTitle")}>
        <Skeleton className="h-24 w-full" />
      </SettingsCard>
    );
  }
  if (registration.isError) {
    return (
      <SettingsCard id="us-registration" title={t("settingsMore.regSectionTitle")}>
        <LoadError onRetry={() => void registration.refetch()} />
      </SettingsCard>
    );
  }

  const { brand, campaign } = registration.data;

  // The code is all this waits for, so it is all there is to see.
  const isWaitingForCode =
    brand?.sole_proprietor && (brand.status === "submitted" || brand.status === "pending");
  if (isWaitingForCode && canEdit) {
    return (
      <SettingsCard id="us-registration" title={t("settingsMore.regSectionTitle")}>
        <CodeForm brand={brand} />
      </SettingsCard>
    );
  }

  if (isInReview(company, registration.data)) {
    return (
      <section id="us-registration" className="rounded-lg border bg-card px-5 sm:px-6">
        <ItemRow
          title={t("settingsMore.regSectionTitle")}
          detail={t("settingsMore.regInReviewSince", {
            date: shortDate(brand?.submitted_at ?? null, t.locale) ?? "",
          })}
        />
      </section>
    );
  }

  if (!brand && !campaign) {
    return (
      <SettingsCard id="us-registration" title={t("settingsMore.regSectionTitle")}>
        <p className="text-sm text-muted-foreground">
          {t("settingsMore.regNotStartedYet")}
        </p>
      </SettingsCard>
    );
  }

  // #722: the rows say whether this member may edit and submit them in their
  // state; an older server (no list on either row) falls back to the role.
  const listedRows = [brand, campaign].filter(
    (row) => row?.allowed_actions !== undefined,
  );
  const mayEditRegistration =
    listedRows.length > 0
      ? listedRows.some(
          (row) =>
            row?.allowed_actions?.includes("edit") ||
            row?.allowed_actions?.includes("submit"),
        )
      : canEdit;

  const rejectedRow =
    brand?.status === "rejected"
      ? brand
      : (campaign?.status === "rejected"
        ? campaign
        : null);
  const deactivated = campaign?.deactivated_at !== null && campaign !== null;
  const suspended = !rejectedRow && campaign?.status === "suspended";
  const suspension = readRejection("registration", campaign?.rejection_reason);
  const suspendedReason =
    suspension.known.map((guidance) => t(guidance.whatKey)).join(" ") || suspension.said;
  const isDraft =
    !rejectedRow &&
    (brand?.status === "draft" || campaign?.status === "draft");

  const submittedAt = isDraft ? null : (brand?.submitted_at ?? campaign?.submitted_at ?? null);

  const steps: { state: StepState; label: string; detail?: string }[] = [
    {
      state: submittedAt ? "done" : (isDraft ? "active" : "todo"),
      label: t("settingsMore.regStepSubmitted"),
      detail: submittedAt
        ? t("settingsMore.regStepSubmittedOn", {
            date: shortDate(submittedAt, t.locale) ?? "",
          })
        : t("settingsMore.regStepNotSubmitted"),
    },
    { state: "todo", label: t("settingsMore.regStepReview") },
    { state: "todo", label: t("settingsMore.regStepLive") },
  ];

  return (
    <SettingsCard id="us-registration"
      title={t("settingsMore.regSectionTitle")}
      description={suspended ? undefined : t("settingsMore.regSectionDescription")}
    >
      <div className="space-y-4">
        {suspended ? (
          <div className="space-y-2 text-sm">
            <WarnBadge>{t("settingsMore.regSuspended")}</WarnBadge>
            <p>{t("settingsMore.regSuspendedDetail")}</p>
            {suspendedReason && (
              <p className="break-words">
                {t("settingsMore.regSuspendedReason", { reason: suspendedReason })}
              </p>
            )}
          </div>
        ) : (
          <ol className="pt-1">
            {steps.map((step, index) => (
              <Step
                key={step.label}
                state={step.state}
                label={step.label}
                detail={step.detail}
                last={index === steps.length - 1}
              />
            ))}
          </ol>
        )}

        {deactivated && !rejectedRow && (
          <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">
            {t("settingsMore.regDeactivated")}
          </p>
        )}

        {rejectedRow && (
          <div className="space-y-3">
            <RejectionNotice
              reason={rejectedRow.rejection_reason}
              submissionCount={rejectedRow.submission_count}
              formRef={fixFormRef}
            />
            {mayEditRegistration ? (
              <div ref={fixFormRef}>
                <RegistrationFixForm
                  brand={brand}
                  campaign={campaign}
                  country={company.country}
                />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("settingsMore.regAskOwnerResubmit")}
              </p>
            )}
          </div>
        )}

        {isDraft && !rejectedRow && (
          <div className="space-y-3">
            {mayEditRegistration ? (
              <RegistrationFixForm
                brand={brand}
                campaign={campaign}
                country={company.country}
                submitLabel="settingsMore.regSubmitAction"
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("settingsMore.regAskOwnerSubmit")}
              </p>
            )}
          </div>
        )}
      </div>
    </SettingsCard>
  );
}
