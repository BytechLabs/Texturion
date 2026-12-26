"use client";

import {
  CANCELLATION_GRACE_DAYS,
  cancellationOffer,
  DEFAULT_LOCALE,
} from "@loonext/shared";
import { ChevronDown, ExternalLink } from "lucide-react";
import { useState } from "react";

import { CancellationAnswer } from "@/components/settings/cancellation-answer";
import {
  pauseQueryEnabled,
  SeasonalPauseAnswer,
} from "@/components/settings/pause-plan";
import {
  pauseReadOf,
  readAllowsPlanChange,
  readSaysPaused,
} from "@/components/settings/pause-read";
import { SettingsCard } from "@/components/settings/section";
import { makeTranslate, sayWith, useT } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/provider';
import { Button } from "@/components/ui/button";
import { ChoiceCards } from "@/components/ui/choice-cards";
import { Textarea } from "@/components/ui/textarea";
import {
  useBillingPortal,
  usePauseOffer,
  useRecordCancellationReason,
} from "@/lib/api/billing";
import { companyAllows } from "@/lib/api/company-actions";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";

/**
 * #228: English is the DEFAULT on this card, not the only option.
 *
 * Every sentence below moved into `i18n/sections/settings.ts`, in both
 * languages, and the card itself reads the catalogue through `useT()`. The
 * English is still EXPORTED, because `billing.test.tsx` asserts the shipped
 * wording — the anchor on the 30-day hold, the absence of an unqualified
 * "texting stops" — and those guards read a constant rather than a paraphrase.
 * Rendering with no provider gives English, so they read exactly what they read
 * before.
 */
const EN = makeTranslate(DEFAULT_LOCALE);

/** One answer: the code that gets recorded, and the key its label is read from. */
function reason<C extends string, K extends MessageKey>(code: C, labelKey: K) {
  return { code, labelKey, label: EN(labelKey) } as const;
}

/**
 * The six answers, and the codes stored for them.
 *
 * The label is only what this screen shows; the CODE is what is recorded, and
 * it is the same string on every client so one report counts one thing. Each
 * stays inside the 40 characters the route accepts — which is why the code is a
 * literal here and never derived from the label, whose length now depends on
 * the reader's language.
 */
export const CANCELLATION_REASONS = [
  reason("too_expensive", "settings.cancelReasonTooExpensive"),
  reason("seasonal", "settings.cancelReasonSeasonal"),
  reason("missing_feature", "settings.cancelReasonMissingFeature"),
  reason("switched", "settings.cancelReasonSwitched"),
  reason("not_using", "settings.cancelReasonNotUsing"),
  reason("other", "settings.cancelReasonOther"),
] as const;

export type CancellationReasonCode =
  (typeof CANCELLATION_REASONS)[number]["code"];

/**
 * The route's cap on the free-text note. Trimmed as it is typed, so a long
 * note becomes a short one rather than a 422 discovered at the last click.
 */
const DETAIL_MAX = 2000;

/** Shown once the end is in sight, not from the first character. */
const DETAIL_COUNTDOWN_FROM = 200;

/**
 * The words this card owns, exported so the tests read what ships.
 *
 * The hold is counted from the end of the plan, and the sentence says so. It
 * doesn't say whether texting is on: that would need the pause read, and nothing
 * above the way out may wait for it (EXIT-R1 to R3 in billing.test.tsx).
 */
export const CANCEL_CONSEQUENCE = EN("settings.cancelConsequence", {
  days: CANCELLATION_GRACE_DAYS,
});
export const CANCEL_QUESTION = EN("settings.cancelQuestion");
export const CANCEL_ACTION = EN("settings.cancelAction");
/** For somebody who can't cancel: who can, and the same two facts. */
export const CANCEL_ADMIN_CONSEQUENCE = EN("settings.cancelAdminConsequence", {
  days: CANCELLATION_GRACE_DAYS,
});

/**
 * #277: the optional question, folded, then the way out.
 *
 * - The question comes first, because the button leaves the page and nobody comes back to
 *   answer. Folded it is one line, so the button stays in view.
 * - One press from landing on Billing reaches Stripe, answering nothing. The
 *   button is never folded away, never waits for an answer or for the pause
 *   read, and only its own request disables it. Regulators hold a cancel path to
 *   no more steps than subscribing took.
 * - Its card has no other button until a reason is picked, so nothing is louder
 *   than it. There is no "Never mind": nothing has started.
 * - No reason is picked for anybody. A default would be an answer we made up.
 * - The portal call goes first and the reason rides beside it, unawaited.
 * - What we can say back to a reason comes last, under the button.
 * - Only the owner's portal can cancel (#421), so others are told who can.
 */
export function CancelSubscriptionCard({
  isOwner,
  company,
}: {
  isOwner: boolean;
  company: CompanyView;
}) {
  const t = useT();
  // #228: cancellationOffer names its sentences and takes the lookup, so the
  // cancel card says them in the reader's language.
  const say = sayWith(t);
  // The exit-path test uses this binding to find the button in either language.
  const cancelActionLabel = t("settings.cancelAction");
  const portal = useBillingPortal();
  const record = useRecordCancellationReason();
  const [selectedReason, setSelectedReason] = useState<CancellationReasonCode | null>(null);
  const [detail, setDetail] = useState("");
  const [error, setError] = useState<string | null>(null);

  /**
   * #277's paid pause, when there is one to offer — the better answer to
   * "quiet season".
   *
   * ASKED ONLY FOR THE OWNER, because only the owner branch of this card can
   * render it, and the route costs two Stripe round trips on a screen that is
   * visited to check a plan. The non-owner branch returns above without ever
   * having a use for it.
   *
   * AND ONLY FOR A WORKSPACE THAT COULD PAUSE, which is `pauseQueryEnabled`'s
   * half of the gate and is not this card's opinion to hold. The billing page
   * enables the SAME query key, so react-query fires the request if either
   * caller says yes: when this card asked for any owner while the page asked
   * only for a workspace with a plan and a live subscription, the wider answer
   * won and an owner who never finished checkout bought two Stripe round trips
   * for an answer that could only be `no_subscription`.
   *
   * `eligible` IS THE WHOLE GATE, and it is the server's word: it already means
   * "may pause AND we can quote it", so a price we cannot read reports false and
   * nothing appears. The `monthly_cents` check is not a second opinion — it is
   * what narrows the type, and it means a future response that says yes without
   * a figure renders nothing rather than a control with a hole in it. Never
   * render Pause when this is null; never invent the number.
   *
   * NOTHING ABOUT LEAVING WAITS FOR THIS. While the query is loading, in flight,
   * failed, or disabled, `pauseOffer` is null and there is no Pause control —
   * the shared seasonal answer stands in its place, the same six reasons are
   * there, and `Continue to cancel` is one press away, exactly as it was before
   * the pause existed. The one thing an unanswered read DOES withhold is the
   * plan switch, and only that: see `answer` below for why a control the API
   * would refuse is worse than no control.
   */
  const pauseAsked = pauseQueryEnabled(isOwner, company);
  const pauseQuery = usePauseOffer(pauseAsked);
  const pause = pauseReadOf(pauseAsked, pauseQuery);
  const pauseOffer =
    selectedReason === "seasonal" &&
    // #722: the server's list says this workspace may pause now.
    companyAllows(company, "pause") &&
    pauseQuery.data?.eligible === true &&
    pauseQuery.data.monthly_cents !== null
      ? pauseQuery.data.monthly_cents
      : null;

  /**
   * What we can honestly say about the reason they just picked, or null.
   *
   * Computed from the LOCAL selection rather than read back from the server:
   * the answer belongs to the click, and a round trip would put a spinner in
   * the middle of a cancel screen. Null for four of the six reasons — see the
   * shared module for why each one has nothing worth saying.
   *
   * `paused` IS A FACT WE HAVE READ, never the absence of one. It changes two
   * of the six answers at the source: a paused workspace cannot switch plans
   * (`POST /v1/billing/change-plan` answers 409 while `companies.paused_at` is
   * set, and names the order instead), and it has already taken the option the
   * seasonal answer exists to describe — that answer's load-bearing clause, "a
   * quiet season longer than that outruns the hold", is false for somebody
   * whose hold has no clock on it, and it would sit twelve lines under a card
   * on this same screen saying exactly that. See `readSaysPaused`: an unread
   * pause is not a "no".
   */
  const offer = cancellationOffer({
    locale: t.locale,
    reason: selectedReason,
    plan: company.plan,
    billingCurrency: company.billing_currency,
    country: company.country,
    registrationFeePaidAt: company.registration_fee_paid_at,
    paused: readSaysPaused(pause),
  }, say);

  /**
   * The same answer, with nothing to press that the product would refuse.
   *
   * THE BOOLEAN ABOVE CANNOT CARRY THIS, and that is why it is done here. A
   * single flag cannot tell "not paused" apart from "not read yet", so the
   * shared module answers the unread case with the unpaused words — right, since
   * most workspaces are not paused and those words are what they have always
   * read — and `change_plan` rides along with them. On a workspace that IS
   * paused and whose read has not landed, that control is a "Switch to Starter"
   * drawn an inch under an answer somebody volunteered, whose only outcome is a
   * 409. The words stay (the cheaper plan is still the true answer to "this
   * costs too much"); the control waits for the read.
   *
   * Only `change_plan` is withheld. `open_help` is the same route whether the
   * plan is paused or not, and taking it away would charge somebody a help link
   * for our network being slow.
   */
  const answer =
    offer?.action === "change_plan" &&
    !readAllowsPlanChange(pause)
      ? { ...offer, action: null, actionLabel: null }
      : offer;

  function leave() {
    setError(null);
    // The handoff FIRST, so nothing on its way to us can sit between somebody
    // and the way out.
    portal.mutate(undefined, {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (cause) =>
        setError(
          cause instanceof ApiError
            ? cause.message
            : t("settings.cancelPortalFailed"),
        ),
    });
    // Then the note, in the same tick and never awaited. It races a portal
    // round trip that has itself to reach Stripe and back, so in practice it
    // lands first, and when it does not, what is lost is ours rather than
    // theirs.
    // Nothing follows this line and nothing reads its result: a rejection
    // stays inside the mutation, and even a throw could not reach a handoff
    // that has already been issued above.
    record.mutate({
      reason: selectedReason,
      detail: detail.trim().slice(0, DETAIL_MAX) || null,
    });
  }

  if (!isOwner) {
    return (
      <SettingsCard id="cancel-subscription" title={t("settings.cancelTitle")}>
        <p className="text-sm text-muted-foreground">
          {t("settings.cancelAdminConsequence", { days: CANCELLATION_GRACE_DAYS })}
        </p>
      </SettingsCard>
    );
  }

  return (
    <SettingsCard id="cancel-subscription" title={t("settings.cancelTitle")}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t("settings.cancelConsequence", { days: CANCELLATION_GRACE_DAYS })}
        </p>

        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground">
            <ChevronDown
              className="size-4 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden
            />
            {t("settings.cancelQuestion")}
          </summary>
          <div className="space-y-3 pt-2">
            <ChoiceCards
              // Controlled, with no initial value: nothing is selected until
              // somebody selects it.
              value={selectedReason}
              onChange={setSelectedReason}
              ariaLabel={t("settings.cancelReasonGroupAria")}
              options={CANCELLATION_REASONS.map(({ code, labelKey }) => ({
                value: code,
                label: t(labelKey),
              }))}
            />

            {selectedReason !== null && (
              // A radio cannot be un-picked, and an answer given by accident
              // would otherwise be recorded as a considered one.
              <Button variant="outline" size="sm" onClick={() => setSelectedReason(null)}>
                {t("settings.clearAction")}
              </Button>
            )}

            <div className="space-y-1">
              <Textarea
                value={detail}
                onChange={(event) =>
                  setDetail(event.target.value.slice(0, DETAIL_MAX))
                }
                rows={3}
                placeholder={t("settings.cancelDetailPlaceholder")}
                aria-label={t("settings.cancelDetailAria")}
              />
              {detail.length > DETAIL_MAX - DETAIL_COUNTDOWN_FROM && (
                <p className="text-xs text-muted-foreground">
                  {t("settings.cancelCharactersLeft", {
                    count: DETAIL_MAX - detail.length,
                  })}
                </p>
              )}
            </div>
          </div>
        </details>

        <div className="space-y-2">
          {/* Disabled by its own request and by nothing else. */}
          <Button variant="outline" disabled={portal.isPending} onClick={leave}>
            {portal.isPending ? t("settings.opening") : cancelActionLabel}
            <ExternalLink strokeWidth={1.75} aria-hidden />
          </Button>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        {/* One answer to one reason: the pause, when there is one to offer,
            replaces the note about the 30-day hold. */}
        {pauseOffer === null ? (
          answer && <CancellationAnswer offer={answer} company={company} />
        ) : (
          <SeasonalPauseAnswer monthlyCents={pauseOffer} />
        )}
      </div>
    </SettingsCard>
  );
}
