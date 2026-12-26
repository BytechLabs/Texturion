"use client";

import {
  CANCELLATION_GRACE_DAYS,
  numberReleaseAt,
  roleHasCapability,
} from "@loonext/shared";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { AttentionNotice } from "@/components/settings/attention-notice";
import { CancelSubscriptionCard } from "@/components/settings/cancel-subscription-card";
import {
  HoldSentence,
  ResubscribeButton,
  WinbackAnswer,
} from "@/components/settings/cancellation-answer";
import { ChangePlanDialog } from "@/components/settings/change-plan-dialog";
import { HeldNumbersCard } from "@/components/settings/held-numbers-card";
import { MissedWhileOff } from "@/components/settings/missed-while-off";
import { OffRampCard } from "@/components/settings/off-ramp-card";
import {
  PausedPlanCard,
  pauseQueryEnabled,
} from "@/components/settings/pause-plan";
import {
  pauseReadOf,
  planStateUnknownNote,
  readSaysPaused,
  readSaysRunning,
} from "@/components/settings/pause-read";
import { PlanModulesCard } from "@/components/settings/plan-modules-card";
import { PrepaidYearCard } from "@/components/settings/prepaid-year-card";
import { ReferralCard } from "@/components/settings/referral-card";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useBillingPortal, useCancelPlanChange, usePauseOffer } from "@/lib/api/billing";
import { companyAllows } from "@/lib/api/company-actions";
import { useCompany } from "@/lib/api/companies";
import { useExportContacts } from "@/lib/api/contacts-export-hook";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

import { planFactsFor } from "./plan-facts";

function fullDate(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(locale, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function PendingStarterNotice({ effectiveAt }: { effectiveAt: string }) {
  const t = useT();
  const cancel = useCancelPlanChange();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted px-3 py-2 text-sm">
      <p>{t("appShell.billingStarterStarts", { date: fullDate(effectiveAt, t.locale) ?? "" })}</p>
      <Button
        size="sm"
        variant="outline"
        disabled={cancel.isPending}
        onClick={() => cancel.mutate(undefined, {
          onSuccess: () => toast.success(t("appShell.billingKeepingPro")),
          onError: (cause) => toast.error(
            cause instanceof ApiError ? cause.message : t("appShell.billingKeepProFailed"),
          ),
        })}
      >
        {t("appShell.billingKeepPro")}
      </Button>
    </div>
  );
}

/** Opens Stripe's own page, where the card and the invoices are. */
function usePortal() {
  const t = useT();
  const portal = useBillingPortal();
  const [error, setError] = useState<string | null>(null);
  return {
    isOpening: portal.isPending,
    error: error && (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    ),
    open: () => {
      setError(null);
      portal.mutate(undefined, {
        onSuccess: ({ url }) => window.location.assign(url),
        onError: (cause) =>
          setError(cause instanceof ApiError ? cause.message : t("appShell.billingPortalFailed")),
      });
    },
  };
}

function PortalButton({
  label,
  variant,
}: {
  label: string;
  variant: "outline" | "default";
}) {
  const t = useT();
  const { isOpening, error, open } = usePortal();
  return (
    <div className="space-y-2">
      <Button variant={variant} disabled={isOpening} onClick={open}>
        {isOpening ? t("appShell.billingOpening") : label}
        <ExternalLink strokeWidth={1.75} aria-hidden />
      </Button>
      {error}
    </div>
  );
}

/** The last line of whichever plan card is showing. */
function PaymentRow() {
  const t = useT();
  const { isOpening, error, open } = usePortal();
  return (
    <div id="payment-invoices" className="-mb-3 border-t border-border-subtle pt-1">
      <ItemRow
        title={t("appShell.billingPaymentTitle")}
        value={isOpening ? t("appShell.billingOpening") : undefined}
        disabled={isOpening}
        onOpen={open}
      />
      {error}
    </div>
  );
}

function ExportContactsButton() {
  const t = useT();
  const exportContacts = useExportContacts();
  return (
    <Button
      variant="outline"
      disabled={exportContacts.isPending}
      onClick={() =>
        // "" is every contact.
        exportContacts.mutate("", {
          onError: (cause) =>
            toast.error(cause instanceof ApiError ? cause.message : t("settings.cancelExportFailed")),
        })
      }
    >
      {exportContacts.isPending ? t("settings.cancelExporting") : t("settings.cancelExportAction")}
    </Button>
  );
}

/** Whether the payment failed and this reader can put a new card in. */
function asksForCard(company: CompanyView, canManage: boolean): boolean {
  return (
    canManage &&
    paymentFailed(company) &&
    companyAllows(company, "update_payment_method")
  );
}

function paymentFailed(company: CompanyView): boolean {
  return company.subscription_status === "past_due" || company.subscription_status === "unpaid";
}

function StatusNotices({
  company,
  canManage,
  isOwner,
}: {
  company: CompanyView;
  canManage: boolean;
  isOwner: boolean;
}) {
  const t = useT();
  if (paymentFailed(company)) {
    return (
      <AttentionNotice
        action={
          asksForCard(company, canManage) && (
            <PortalButton label={t("shell.needsYouUpdateCard")} variant="default" />
          )
        }
      >
        {t("shell.needsYouPaymentFailed")}
      </AttentionNotice>
    );
  }
  // Stripe keeps the subscription active until the period ends.
  if (company.subscription_status === "active" && company.cancel_at_period_end) {
    const release = numberReleaseAt(company.current_period_end);
    return (
      <AttentionNotice
        // Only the owner's Stripe page can undo a cancellation.
        action={
          isOwner && (
            <div className="flex flex-wrap gap-2">
              <PortalButton label={t("appShell.billingKeepPlan")} variant="outline" />
              <ExportContactsButton />
            </div>
          )
        }
      >
        {release
          ? t("appShell.billingPlanEnds", {
              date: fullDate(company.current_period_end, t.locale) ?? "",
              release: fullDate(release.toISOString(), t.locale) ?? "",
            })
          : t("appShell.billingPlanEndsUndated", { days: CANCELLATION_GRACE_DAYS })}
      </AttentionNotice>
    );
  }
  return null;
}

export default function BillingSettingsPage() {
  const t = useT();
  const { role } = useActiveCompany();
  const company = useCompany();
  /**
   * #315: billing is an AXIS, not a rung on a ladder.
   *
   * `roleHasCapability(role, "billing.manage")` is the same answer a rank check
   * gave for owner and admin, and a different one for the preset that exists
   * precisely for this screen. The bookkeeper carries `billing.manage` and
   * nothing else: every route behind these controls is gated on that one
   * capability (`billingRoutes.use("*", requireCapability("billing.manage"))`,
   * and `referralRoutes` the same), and `withBillingRedacted` serves them
   * `canceled_at`, `cancel_at_period_end` and `winback_dismissed_at` on that
   * same test. So a rank check here served the data, allowed the call, and then
   * hid the card from the one role built to use it — `company-view.ts` warns
   * against exactly this ("a rank check here would lock the one role built for
   * this out of it") a few lines above the field list it guards.
   *
   * Cancelling stays owner-only below, and that is not a rank check standing
   * in for a capability — it is #421: `POST /v1/billing/portal` hands an owner
   * the full portal and everybody else `flow_data.type =
   * "payment_method_update"`, which has no cancellation surface on it at all.
   */
  const canManage = roleHasCapability(role, "billing.manage");
  // #328: the plan card quotes the currency this workspace is actually
  // charged in. Reading "$29/mo" beside a Canadian invoice for $39 is a
  // contradiction on the one screen where the number is the whole content.
  // Falls back to USD while the company is still loading, which is also what
  // every workspace that predates the column is on.
  const planFacts = planFactsFor(company.data?.billing_currency, t)[
    company.data?.plan ?? "starter"
  ];
  /**
   * #277: whether this workspace is on a paid pause, and may it take one.
   *
   * ASKED HERE AND NOWHERE ELSE ON THIS PAGE. `GET /v1/billing/pause` round-trips
   * to Stripe twice — the subscription, then the price — and this screen renders
   * it on every visit, so the gate is deliberately narrow: somebody who can
   * manage billing, on a workspace with a plan and a live subscription. That is
   * also the only shape a paused workspace can have, because a pause is a price
   * swap and leaves `subscription_status` genuinely `active`. The cancel card
   * asks for the same key, so the two surfaces cost one request between them.
   *
   * THE PREDICATE IS SHARED WITH THAT CARD rather than re-typed here. Both
   * surfaces enable the same query key, so react-query fires the request if
   * either says yes — two hand-kept gates cannot be two opinions, only the wider
   * one. See `pauseQueryEnabled`.
   */
  const showPause = pauseQueryEnabled(canManage, company.data);
  /**
   * WHAT WAS READ, not what a missing answer looks like.
   *
   * This was `usePauseOffer(showPause).data?.paused_at != null`, and that
   * expression is false in three different situations: nobody asked, the read
   * has not landed, and the read failed. None of them is "not paused" — so a
   * genuinely paused workspace on a cold start got the green Active badge, the
   * allowance lines of a plan that is not running, and a "Switch to Starter"
   * that `POST /v1/billing/change-plan` refuses with a 409 by design. See
   * `pause-read.ts` for the four states and what each one licenses.
   */
  const pauseQuery = usePauseOffer(showPause);
  const pause = pauseReadOf(showPause, pauseQuery);
  const unknownNote = planStateUnknownNote(pause);
  /**
   * The plan's own terms, which are only true of a plan that is running.
   *
   * `unasked` keeps them, and it is the one carve-out: nobody asked because
   * nobody could (a member cannot read `GET /v1/billing/pause` at all), and
   * blanking a plan's contents would punish the one reader who has no control
   * on this card to be misled about.
   */
  const showsPlanTerms = readSaysRunning(pause) || pause.state === "unasked";
  // The notices already give the date of a plan that is ending or changing.
  const nextBill =
    company.data?.subscription_status === "active" &&
    !company.data.cancel_at_period_end &&
    !company.data.pending_plan
      ? fullDate(company.data.current_period_end, t.locale)
      : null;

  // "Update card" at the top opens the same page.
  const paymentRow =
    company.data && canManage && !asksForCard(company.data, canManage) ? <PaymentRow /> : null;

  return (
    <SettingsPage title={t("appShell.billingTitle")}>
      {company.isPending ? (
        <div className="space-y-4" aria-label={t("appShell.billingLoading")}>
          <Skeleton className="h-40 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
      ) : (company.isError ? (
        <LoadError onRetry={() => void company.refetch()} />
      ) : (
        <div className="space-y-6">
          <StatusNotices
            company={company.data}
            canManage={canManage}
            isOwner={role === "owner"}
          />

          {/* #277: the paid pause, when this workspace is on one. It is the
              state of the whole screen — it is why nothing can be sent — so it goes at the top, and it
              renders nothing at all otherwise.

              BELOW the payment notices rather than above them: a card that has
              stopped working is the one thing more urgent than the pause, and it
              is the one thing that can end a pause badly. */}
          <PausedPlanCard
            show={showPause}
            canResume={companyAllows(company.data, "resume")}
          />

          {/* #490: directly under the status notice that says the line is off,
              because it is the consequence of that sentence rather than a
              separate topic. Renders nothing when nobody called. */}
          <MissedWhileOff show={company.data.subscription_status !== "active"} />

          {/* #481: only for a workspace on its way out — the card returns null
              otherwise. Directly under the count of customers who rang into
              nothing, because this is what to DO about that. */}
          <OffRampCard />

          {company.data.subscription_status === "canceled" ? (
            <SettingsCard id="subscription" title={t("appShell.billingSubscription")}>
              <div className="space-y-3">
                <p className="text-sm">{t("appShell.billingCanceled")}</p>

                {/* #277 follow-up: the answer to what they told us on the way
                    out, said once more while the number can still be saved.
                    ABOVE the deadline line on purpose — the shared seasonal
                    copy points at "the date below", and the date is the next
                    thing in this card. Gated on billing.manage because both the
                    reason route and `winback_dismissed_at` are. Renders nothing
                    for the four reasons we have nothing honest to add to, once
                    it has been dismissed, and once the hold has expired. */}
                {canManage && <WinbackAnswer company={company.data} />}

                <HoldSentence company={company.data} />

                {canManage && companyAllows(company.data, "resubscribe") && (
                  <ResubscribeButton plan={company.data.plan ?? "starter"} />
                )}
                {paymentRow}
              </div>
            </SettingsCard>
          ) : (company.data.plan === null ? (
            <SettingsCard id="plan" title={t("appShell.billingPlan")}>
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  {t("appShell.billingNoPlanYet")}
                </p>
                {paymentRow}
              </div>
            </SettingsCard>
          ) : (
            <SettingsCard id="plan" title={t("appShell.billingPlan")}>
              <div className="space-y-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="text-lg font-semibold">
                    {planFacts.name}
                  </p>
                  <p className="text-lg font-semibold tabular-nums">
                    {planFacts.price}
                  </p>
                  {readSaysPaused(pause) && (
                    <Badge className="border-transparent bg-warning/10 text-amber-800 dark:bg-warning/15 dark:text-warning">
                      {t("appShell.billingBadgePaused")}
                    </Badge>
                  )}
                </div>
                {pause.state === "loading" && (
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-full max-w-md" />
                    <Skeleton className="h-4 w-48" />
                  </div>
                )}
                {showsPlanTerms && (
                  <p className="max-w-prose text-sm text-muted-foreground">
                    {planFacts.terms}{" "}
                    <Link
                      href="/legal/fair-use"
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      {t("appShell.billingFairUsePolicy")}
                    </Link>
                  </p>
                )}
                {/* Asked, and the ask failed. One sentence and a way to ask
                    again. */}
                {unknownNote && (
                  <LoadError
                    variant="inline"
                    message={unknownNote}
                    onRetry={() => void pauseQuery.refetch()}
                  />
                )}
                {nextBill && (
                  <p className="text-sm">
                    {t("appShell.billingNextBill", { date: nextBill })}
                  </p>
                )}
                {canManage && company.data.pending_plan === "starter" && company.data.pending_plan_effective_at && (
                  <PendingStarterNotice effectiveAt={company.data.pending_plan_effective_at} />
                )}
          {/* #277: only on a plan we have been TOLD is running. `POST
              /v1/billing/change-plan` answers 409 while `paused_at` is set and
              names the two steps instead ("resume first, then switch plans"),
              so a switcher here would be a control whose only outcome is a
              refusal — and that was equally true of the window before the read
              landed, which is why the gate is `readSaysRunning` rather than "no
              pause in hand". The same fact takes the second one off the cancel
              card below. */}
          {canManage &&
                  company.data.subscription_status === "active" &&
                  !company.data.pending_plan &&
                  readSaysRunning(pause) && (
                    <ChangePlanDialog company={company.data} />
                  )}
                {paymentRow}
              </div>
            </SettingsCard>
          ))}

          {/* #523: numbers held back because the plan they resubscribed onto
              covers fewer than they hold. DIRECTLY UNDER the plan card, because
              it is a consequence of the allowance stated on it and one of its
              two routes back is the "Upgrade to Pro" control inside it —
              putting it further down would separate the problem from the
              button that solves it. *Applying: Prioritize Intent.*

              Gated on `billing.manage` because the route is: a member gets a
              403 from it, and enabling the query for them would spend a request
              to render nothing.

              Gated on an ACTIVE subscription for a sharper reason than saving a
              request. `over_plan_allowance` is the only reason this card
              renders for, and the server can only produce it on a live
              subscription — a cancelled workspace's numbers are suspended for
              the grace window instead, which the win-back card above owns. So
              this predicate is the client half of the same distinction, not a
              second opinion about it.

              Owners and admins see every number, so none suspended means none
              held; other billing roles may see a filtered list, so they ask. */}
          <HeldNumbersCard
            show={
              canManage &&
              company.data.subscription_status === "active" &&
              (!(role === "owner" || role === "admin") ||
                company.data.numbers.some((n) => n.status === "suspended"))
            }
          />

          {/* #400/D107: the prepaid year, below the plan it applies to. Gated
              on an owner/admin with a healthy subscription — the server checks
              the rest (activated, no plan change pending, no year already
              running, catalog provisioned) and the card renders nothing until
              all of it says yes. */}
          {canManage &&
            company.data.plan !== null &&
            company.data.subscription_status === "active" && (
              <PrepaidYearCard />
            )}

          {/* Add-ons wait for the read, the same as the plan switch above. A
              pause leaves `subscription_status` genuinely "active" (it is a
              price swap, not a cancellation), so this gate cannot see one on
              its own. `POST /v1/billing/modules` refuses to turn an add-on ON
              while paused, and the card's own promise that "changes prorate to
              today" is false in that state, so offering the toggle is offering
              a 409 under a sentence that is not true. */}
          {canManage &&
            company.data.plan !== null &&
            company.data.subscription_status === "active" &&
            readSaysRunning(pause) && <PlanModulesCard />}

          {canManage ? (
            <>
              {/* #277: open on arrival, so leaving costs one press. Hidden once
                  the cancellation is scheduled: the notice at the top says so. */}
              {company.data.subscription_status === "active" &&
                !company.data.cancel_at_period_end && (
                  <CancelSubscriptionCard
                    isOwner={role === "owner"}
                    company={company.data}
                  />
                )}

              {/* #399: the referral link. On the billing screen because the
                  reward is a month off the invoice. Below the cancel card, as on
                  the phones, so it never stands between an owner and leaving. */}
              {company.data.plan !== null &&
                company.data.subscription_status === "active" && <ReferralCard />}
            </>
          ) : (
            /* Not "only owners and admins": since #315 a bookkeeper manages
               billing without being either, so a sentence that lists ranks is
               a sentence that goes stale the next time a preset is added. The
               owner is named because the owner holds every capability by
               definition, so "ask the owner" cannot become wrong. */
            <p className="text-sm text-muted-foreground">
              {t("appShell.billingNotYourRole")}
            </p>
          )}
        </div>
      ))}
    </SettingsPage>
  );
}
