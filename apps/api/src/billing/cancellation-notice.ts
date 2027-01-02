/**
 * #421 — somebody chose to cancel, and the owner should hear it from us.
 *
 * A portal cancellation arrives as `customer.subscription.updated` with
 * `cancel_at_period_end` newly true. Until now that started a grace countdown
 * and told nobody: `grace.ts` releases the number 30 days later, and a released
 * number goes back to carrier inventory and is reassigned to another business
 * (#413). So an irreversible clock could start on the company's phone number
 * with no notice to the person who owns it.
 *
 * The owner specifically, not the whole crew. This is not operational news
 * everybody needs; it is one person's decision to make and unmake, and paging
 * a crew about their employer's billing would be a different mistake.
 */
import { numberReleaseAt } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import { recordAudit } from "../audit/log";
import { emailButton, emailLayout, escapeHtml, toHtml } from "../email/html";
import { readerOf, sendWords } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import { reportHandledFailure } from "../observability/capture";
import { pushConsequentialNotice } from "./consequential-push";
import { SUBSCRIPTION_NOTICE_COPY } from "./subscription-notice-copy";
import type { Env } from "../env";

interface CancellingCompany {
  id: string;
  name: string;
  owner_user_id: string;
}

export function hasScheduledCancellation(subscription: { cancel_at_period_end?: unknown }): boolean {
  return subscription.cancel_at_period_end === true;
}

/**
 * Was this update the MOMENT of cancellation, rather than a restatement of it?
 *
 * Stripe re-sends `customer.subscription.updated` for many reasons and each one
 * carries the same `cancel_at_period_end: true` once it is set. Comparing
 * against what we already mirrored is what makes the notice fire once. Without
 * it the owner gets an identical email every time the card is touched, and
 * learns to ignore the one that mattered.
 */
export async function isNewCancellation(
  db: SupabaseClient,
  subscriptionId: string,
  subscription: Stripe.Subscription,
  mirroredStatus: string,
): Promise<boolean> {
  if (!hasScheduledCancellation(subscription)) return false;
  // A subscription already dead is #21's territory, not this one.
  if (mirroredStatus === "canceled") return false;

  const { data, error } = await db
    .from("companies")
    .select("cancel_at_period_end")
    .eq("stripe_subscription_id", subscriptionId)
    .limit(1);
  if (error) {
    // Never let this read decide whether the mirror runs. Failing to know
    // costs a notice; failing the sync would cost the mirror itself.
    console.error(`cancellation notice: prior state unreadable: ${error.message}`);
    return false;
  }
  const prior = (data ?? [])[0] as { cancel_at_period_end?: boolean } | undefined;
  return prior?.cancel_at_period_end !== true;
}

/**
 * #413: the number is on their vans and invoices, and "your plan ends" doesn't say that
 * somebody else gets it.
 */
export function cancellationWords(
  company: string,
  endsAt: Date | null,
  releaseAt: Date | null,
  link: string,
): WriteEmail {
  return (locale) => {
    const day = (date: Date) =>
      new Intl.DateTimeFormat(locale === "en" ? "en-CA" : locale, { dateStyle: "long", timeZone: "UTC" }).format(date);
    const subject = SUBSCRIPTION_NOTICE_COPY[locale].cancellationTitle(releaseAt && day(releaseAt));
    const [paragraphs, press, why] = locale === "fr-CA"
      ? [
          [
            `Quelqu’un a annulé l’abonnement Loonext de ${company}.`,
            `Votre forfait reste actif jusqu’${endsAt ? `au ${day(endsAt)}` : "à la fin de la période déjà payée"}. ` +
              "D’ici là, vous ne perdez rien, et vous pouvez revenir sur l’annulation vous-même.",
            "Trente jours après la fin du forfait, nous libérons votre numéro. Il retourne au " +
              "fournisseur et va à une autre entreprise. Les clients qui textent le numéro sur votre " +
              "camion et sur vos factures joindront quelqu’un d’autre, et nous ne pourrons pas le récupérer.",
          ],
          "Garder mon forfait",
          "Vous recevez ce courriel parce que cet espace de travail est à vous. Les administrateurs " +
            "peuvent aussi gérer la facturation, donc ce n’était peut-être pas vous.",
        ] as const
      : [
          [
            `Somebody cancelled the Loonext subscription of ${company}.`,
            `Your plan stays active until ${endsAt ? day(endsAt) : "the end of the period you paid for"}. ` +
              "Nothing is lost before then, and you can undo this yourself.",
            "Thirty days after the plan ends we release your number. It goes back to the carrier and " +
              "is given to another business. Customers who text the number on your van and your " +
              "invoices will reach somebody else, and we can't get it back.",
          ],
          "Keep my plan",
          "You are getting this because you own this workspace. Admins can manage billing too, so it " +
            "may not have been you.",
        ] as const;
    return {
      subject,
      text: [...paragraphs, `${press}${locale === "fr-CA" ? " " : ""}: ${link}`, why].join("\n\n"),
      html: emailLayout(
        [
          toHtml(paragraphs.join("\n\n")),
          emailButton(press, link),
          `<p style="font-size:14px;color:#6E7163;">${escapeHtml(why)}</p>`,
        ].join(""),
        locale,
      ),
    };
  };
}

/**
 * Tell the owner, and record who did it.
 *
 * Best-effort by construction: a subscription mirror must never fail because an
 * email did. The mirror is the truth of the account; this is a courtesy on top
 * of it, and one that is worthless if it can take the truth down with it.
 */
export async function noticeCancellation(
  env: Env,
  db: SupabaseClient,
  company: CancellingCompany,
  subscription: Stripe.Subscription,
): Promise<void> {
  try {
    // #345 / #421 ask 4: "who cancelled the subscription" is exactly what the
    // audit log exists to answer. The actor is null because Stripe's hosted
    // portal does not tell us which member clicked — recording the workspace
    // owner would name somebody who may not have done it.
    await recordAudit(db, {
      companyId: company.id,
      actorUserId: null,
      action: "billing.cancellation_scheduled",
      targetType: "company",
      targetId: company.id,
      after: {
        subscription_id: subscription.id,
        cancel_at_period_end: true,
        current_period_end: subscription.items?.data?.[0]?.current_period_end ?? null,
      },
    });
  } catch (error) {
    void reportHandledFailure(env, "subscription-cancellation-audit", error, {
      ids: { companyId: company.id },
    });
  }

  try {
    const owner = await readerOf(db, company.owner_user_id);
    if (!owner) return;

    const end = subscription.items?.data?.[0]?.current_period_end;
    const endsAt = end ? new Date(end * 1000) : null;
    const releaseAt = endsAt ? numberReleaseAt(endsAt.toISOString()) : null;
    const releaseDate = releaseAt?.toISOString().slice(0, 10) ?? null;

    // #252: critical. Thirty days of runway on it, and if this is the
    // message that gets filtered the next one is already too late.
    await sendWords(
      env, [owner.email], owner.locale,
      cancellationWords(company.name, endsAt, releaseAt, `${env.APP_ORIGIN}/settings/billing`),
      { critical: true },
    );

    // #252: the FIRST warning, and the one with thirty days of runway still on
    // it — every later notice is a shorter deadline. If this is the one that
    // gets filtered, the customer's next contact with the subject is a number
    // that already belongs to somebody else.
    //
    // Deliberately not collapsed with the day-1/15/27 rungs: this is a
    // different deadline from every one of them, and a shared key would let a
    // later warning erase the notice that still had time to act on.
    //
    await pushConsequentialNotice(env, db, {
      companyId: company.id,
      title: (locale: Locale) =>
        SUBSCRIPTION_NOTICE_COPY[locale].cancellationTitle(releaseDate),
      body: (locale: Locale) => SUBSCRIPTION_NOTICE_COPY[locale].cancellationBody,
      path: "/settings/billing",
      collapseKey: `cancellation:${company.id}`,
    });
  } catch (error) {
    void reportHandledFailure(env, "subscription-cancellation-notice", error, {
      ids: { companyId: company.id },
    });
  }
}
