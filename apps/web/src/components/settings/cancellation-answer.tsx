"use client";

import {
  CANCELLATION_GRACE_DAYS,
  cancellationOffer,
  isWithinCancellationGrace,
  numberReleaseAt,
} from "@loonext/shared";
import type { CancellationOffer } from '@loonext/shared';
import { ExternalLink, Info } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AttentionNotice } from "@/components/settings/attention-notice";
import { ChangePlanDialog } from "@/components/settings/change-plan-dialog";
import { sayWith, useT } from "@/i18n/provider";
import { Button } from "@/components/ui/button";
import {
  useCancellationReason,
  useCheckout,
  useDismissWinback,
} from "@/lib/api/billing";
import { companyAllows } from "@/lib/api/company-actions";
import { ApiError } from "@/lib/api/error";
import type { CompanyView, PlanId } from "@/lib/api/types";

/**
 * #277 follow-up — answering the reason somebody gave for leaving, in the two
 * places they are standing when it is worth hearing.
 *
 * # What is in this file
 *
 *   CancellationAnswer  the note itself: a heading, a body, and at most one
 *                       control. Given a `CancellationOffer` from
 *                       `@loonext/shared`, it renders it and nothing else.
 *   PlanEndedNotice     what happens to the number once the plan has ended,
 *                       with the plain "Resubscribe".
 *   ResubscribeButton   the checkout control, shared by that notice and the
 *                       win-back's "come back on Starter".
 *   WinbackAnswer       the grace-window surface: reads back what they told us,
 *                       renders the answer, and carries the "No thanks".
 *
 * # The rule that outranks the feature
 *
 * NOTHING HERE MAY MAKE LEAVING COST MORE. `cancel-subscription-card` ships
 * open on all three clients so that somebody who answers nothing reaches Stripe
 * in ONE action, and the offer is rendered AFTER the button that leaves for the
 * same reason — see that file's docblock for the arithmetic. This component
 * adds no dialog, no confirmation and no disabled state to any exit; it is a
 * paragraph with at most one outline button under it.
 *
 * # Why the words are not in this file
 *
 * Every sentence comes from `cancellationOffer`, which reads the price book and
 * the plan limits rather than restating them, and returns NULL for the four
 * cases where we have nothing honest to say. A client that substituted its own
 * copy for a null would be inventing the retention offer the shared module
 * exists to prevent, so this file has no fallback string anywhere in it.
 *
 * # Why it is a note and not a card
 *
 * Same muted, bordered block as `MissedWhileOff` directly above it on this
 * screen. Two supporting facts on one page in one visual language: the cards
 * are the workspace's own state, and these two are things we know that the
 * reader does not. A second SettingsCard here would read as a competing offer.
 */

/** The day the number goes back to the phone company, or null when nothing was cancelled. */
function releaseDay(canceledAt: string | null, locale: string): string | null {
  return (
    numberReleaseAt(canceledAt)?.toLocaleDateString(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      // The clock the daily job that gives the number back runs on, and the emails about it.
      timeZone: "UTC",
    }) ?? null
  );
}

/**
 * The plan has ended: what happens to the number, and the way back.
 *
 * Past the hold it says only that we stopped holding the number. The job that gives it back
 * runs once a day and can fail, so coming back may still bring the same one.
 */
export function PlanEndedNotice({
  company,
  canManage,
}: {
  company: CompanyView;
  canManage: boolean;
}) {
  const t = useT();
  const date = releaseDay(company.canceled_at, t.locale);
  let text = t("settings.planEndedUndated", { days: CANCELLATION_GRACE_DAYS });
  if (date) {
    text = isWithinCancellationGrace(company.canceled_at)
      ? t("settings.planEndedHeld", { date })
      : t("settings.planEndedHoldOver", { date });
  }
  return (
    <AttentionNotice
      action={
        canManage &&
        companyAllows(company, "resubscribe") && (
          <ResubscribeButton plan={company.plan ?? "starter"} />
        )
      }
    >
      {text}
    </AttentionNotice>
  );
}

/**
 * The control named by `offer.action`.
 *
 * The mapping is the contract, and it lives in ONE place because both surfaces
 * need it and the actions differ per phase: `change_plan` only ever comes back
 * while the subscription is live, `resubscribe_starter` only after it has
 * ended. Each arm reuses the control that already exists on the billing screen
 * rather than building a second one.
 *
 * An unrecognised action renders NOTHING rather than guessing. If a later
 * shared build adds a fourth code, this client shows the words without a
 * button, which is a quiet degradation; a fallback control would be a button
 * that does something other than what its label says.
 */
function OfferControl({
  offer,
  company,
}: {
  offer: CancellationOffer;
  company: CompanyView;
}) {
  const { action, actionLabel } = offer;

  // The plan switcher already on this screen. Its trigger reads "Switch to
  // Starter" for a Pro workspace, which is the shared `actionLabel` — pinned by
  // a test, because two places typing the same words is how they stop matching.
  if (action === "change_plan") return <ChangePlanDialog company={company} />;

  // STARTER, not `company.plan`. They left because Pro was too expensive; the
  // one control that answers that must not put them back on Pro.
  if (action === "resubscribe_starter") {
    // #722: the server's list says whether this workspace may resubscribe.
    if (!companyAllows(company, "resubscribe")) return null;
    return (
      <ResubscribeButton
        plan="starter"
        label={actionLabel ?? undefined}
        variant="outline"
      />
    );
  }

  if (action === "open_help") {
    return (
      <Button variant="outline" asChild>
        <Link href="/settings/help">{actionLabel}</Link>
      </Button>
    );
  }

  // null: the words are the whole answer. The seasonal offer is deliberately
  // like this — there is no pause to buy and nothing to press.
  return null;
}

/**
 * The block every answer on this screen is drawn as: an icon, a heading, a body,
 * and at most one row of controls.
 *
 * Exported because #277's paid pause answers the seasonal reason in the SAME
 * place, in place of the offer below, and it has to be the same object visually
 * — the reader is looking at one answer to one question they just gave, and two
 * slightly different bordered notes in that slot would read as two competing
 * things. It is a layout and nothing else: no words, no controls, no decision
 * about when to appear. See `pause-plan.tsx` for the other caller.
 *
 * Muted and bordered, matching `MissedWhileOff` further up the same screen —
 * the cards are the workspace's own state, and these are things we know that the
 * reader does not. A SettingsCard here would read as a competing offer.
 */
export function AnswerNote({
  heading,
  body,
  children,
}: {
  heading: string;
  body: string;
  /** The control row, or null when the words are the whole answer. */
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/40 px-4 py-3">
      <div className="flex items-start gap-3">
        <Info
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden
        />
        {/* Heading and body are one thought, so they sit tight; the control is
            a separate move, so it gets the wider gap. */}
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium">{heading}</p>
            <p className="text-sm text-muted-foreground">{body}</p>
          </div>
          {children && (
            <div className="flex flex-wrap items-center gap-2">{children}</div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * One offer, rendered. `children` is for controls the surface owns rather than
 * the offer (today: the win-back's "No thanks"), so they sit on the same row as
 * the action instead of below it.
 */
export function CancellationAnswer({
  offer,
  company,
  children,
}: {
  offer: CancellationOffer;
  company: CompanyView;
  children?: React.ReactNode;
}) {
  const controls = offer.action !== null || Boolean(children);
  return (
    <AnswerNote heading={offer.heading} body={offer.body}>
      {controls ? (
        <>
          <OfferControl offer={offer} company={company} />
          {children}
        </>
      ) : null}
    </AnswerNote>
  );
}

/**
 * Start a checkout for `plan`.
 *
 * `variant` exists so the win-back's control can be an outline under the
 * notice's filled Resubscribe. The louder button stays the neutral one —
 * "come back on exactly what you had" — because making the cheaper plan the
 * prominent choice would be steering somebody who has already left.
 */
export function ResubscribeButton({
  plan,
  label,
  variant = "default",
}: {
  plan: PlanId;
  label?: string;
  variant?: "default" | "outline";
}) {
  const t = useT();
  const checkout = useCheckout();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant={variant}
        disabled={checkout.isPending}
        onClick={() => {
          setError(null);
          checkout.mutate(plan, {
            onSuccess: ({ url }) => window.location.assign(url),
            onError: (cause) =>
              setError(
                cause instanceof ApiError
                  ? cause.message
                  : t("settings.checkoutFailed"),
              ),
          });
        }}
      >
        {checkout.isPending
          ? t("settings.opening")
          : (label ?? t("settings.resubscribe"))}
        <ExternalLink strokeWidth={1.75} aria-hidden />
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The same answer again, while the number can still be saved.
 *
 * # Why here and not in the mail
 *
 * The day 1/15/27 grace emails already point at this screen, so it receives
 * win-back traffic on a cadence and had nothing to say when they arrived. It
 * stays IN THE APP for reasons that are legal rather than tasteful:
 * `MAILING_ADDRESS` is null in `business-identity.ts` and our one commercial
 * sender refuses on that basis; the grace emails ride the critical reputation
 * stream and carry no unsubscribe by design; and the only opt-out list is
 * global, so declining a win-back by email would also silence that workspace's
 * payment-failure and security mail. A card is not an electronic message and
 * carries none of that.
 *
 * # Why not in OffRampCard
 *
 * That card's docblock forbids persuasion in as many words — "a screen that
 * argues with them about leaving... is the last thing they will remember about
 * us" — and it is right. This has the last card on the page to itself.
 *
 * # The three gates, in the order they cost something
 *
 *   1. dismissed        a press this session, or a stored stamp NEWER than this
 *                       cancellation. The comparison is what makes the
 *                       dismissal belong to ONE cancellation: somebody who
 *                       waves this away, comes back, and leaves again a year
 *                       later gets it again, because the second `canceled_at`
 *                       is newer than the stamp. Nothing has to clear it.
 *   2. within grace     past the release the number is back in carrier
 *                       inventory and reassignable to another business (#413),
 *                       so "come back and keep your number" stops being true at
 *                       exactly that boundary.
 *   3. a stated reason  the query is `enabled` on gates 1 and 2 having passed,
 *                       so a healthy workspace never asks and a dismissed one
 *                       stops asking.
 *
 * `winback_dismissed_at` is a `billing.manage`-only field and is ABSENT rather
 * than null for anybody else, which is why it is read as optional — and why the
 * caller renders this only for a member who can manage billing at all.
 *
 * A FAILED DISMISSAL IS SILENT, and the card hides anyway. There is no error
 * box on a wind-down screen for a preference: the worst case is that it
 * reappears on the next visit, which is strictly better than an alert telling
 * somebody who is leaving that our server would not take their "no thanks".
 */
export function WinbackAnswer({ company }: { company: CompanyView }) {
  const t = useT();
  // #228: cancellationOffer names its sentences and takes the lookup, so this
  // note says them in the reader's language.
  const say = sayWith(t);
  const [dismissedNow, setDismissedNow] = useState(false);
  const dismiss = useDismissWinback();

  const canceledAt = company.canceled_at;
  const dismissedAt = company.winback_dismissed_at ?? null;
  // Newer than THIS cancellation, so a stamp left over from a previous one
  // suppresses nothing.
  const dismissedBefore =
    canceledAt !== null &&
    dismissedAt !== null &&
    Date.parse(dismissedAt) >= Date.parse(canceledAt);

  const open =
    !dismissedNow && !dismissedBefore && isWithinCancellationGrace(canceledAt);

  const stated = useCancellationReason(open);

  // No skeleton and no error state, for the reason `MissedWhileOff` gives: this
  // is a supporting note on somebody else's screen, and a broken box where a
  // sentence should be makes the billing itself look broken.
  if (!open || !stated.data) return null;

  const offer = cancellationOffer({
    locale: t.locale,
    reason: stated.data.reason,
    plan: company.plan,
    phase: "grace",
    billingCurrency: company.billing_currency,
    country: company.country,
    registrationFeePaidAt: company.registration_fee_paid_at,
  }, say);
  // Null is a real answer: they said "switched", or "not using it", or they are
  // already on the cheapest plan. Nothing honest to add, so nothing is added.
  if (!offer) return null;

  return (
    <CancellationAnswer offer={offer} company={company}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          // Hidden first, sent second — the same order the cancel card uses for
          // the reason. A press must never wait on a round trip.
          setDismissedNow(true);
          dismiss.mutate();
        }}
      >
        {t("settings.winbackNoThanks")}
      </Button>
    </CancellationAnswer>
  );
}
