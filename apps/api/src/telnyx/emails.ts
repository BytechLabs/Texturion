import { formatNanpNumber } from "@loonext/shared";

import { renderEmailHtml } from "../email/html";
import type { Env } from "../env";

/**
 * Email copy for the telnyx track (SPEC §4.3 failure hook, §4.4 R3/R4 +
 * OTP nudge). Registration/provisioning emails are operational (SPEC §8):
 * they go to the owner + active admins and bypass notification_prefs — the
 * recipient resolution lives in billing/recipients (shared audience).
 */

export interface EmailCopy {
  subject: string;
  text: string;
  html: string;
}

function copy(subject: string, text: string): EmailCopy {
  return { subject, text, html: renderEmailHtml(text) };
}

/** SPEC §4.3 failure handling — reassuring, no action required (exact tone). */
export function provisioningDelayedCopy(companyName: string): EmailCopy {
  return copy(
    "We're still setting up your Loonext number",
    `Hi,\n\nWe're setting up the business number for ${companyName}. This is ` +
      `taking longer than usual. You don't need to do anything: we retry ` +
      `automatically and will have it ready shortly.\n\nLoonext`,
  );
}

/** SPEC §4.4 R3: campaign approved → "US texting is live". */
export function usTextingLiveCopy(companyName: string, env: Env): EmailCopy {
  return copy(
    "US texting is live 🎉",
    `Hi,\n\nGreat news: US carriers approved ${companyName}'s texting ` +
      `registration. You can now text US numbers from your Loonext inbox.\n\n` +
      `Open your inbox: ${env.APP_ORIGIN}\n\nLoonext`,
  );
}

/**
 * #525 — the same approval, to a workspace whose plan is PAUSED.
 *
 * Carrier registration takes days to weeks, so a seasonal crew can start it in
 * their quiet winter and have the wait cost them nothing — `enable-us` is
 * deliberately open during a pause for exactly that reason. The consequence is
 * that approval routinely lands on somebody who cannot send: `runPreSendGates`
 * refuses every outbound text while `companies.paused_at` is set, and it will
 * keep refusing until they resume.
 *
 * So {@link usTextingLiveCopy} would be a lie told at the worst moment. "You can
 * now text US numbers from your Loonext inbox" invites somebody to open the app,
 * try, and be refused by a gate whose sentence they then have to reconcile with
 * an email we sent five seconds earlier. A customer who has just paid $29 needs
 * the opposite: the thing they bought is DONE, and the reason nothing is sending
 * is the pause they chose, not a problem with the registration.
 *
 * IT LEADS WITH THE APPROVAL ANYWAY, because that is the news and it is good
 * news — the approval does not expire, it is not re-bought on resume, and the
 * 3-7 business day wait is now behind them forever rather than ahead of them in
 * spring. Burying it under the pause would turn the one moment that justifies
 * registering early into an apology.
 *
 * The held-things sentence is deliberately the send gate's own list ("Your
 * number, your history and your carrier registration are all being held" —
 * messaging/send.ts), so the email and the in-app refusal describe one situation
 * rather than two.
 */
export function usTextingApprovedWhilePausedCopy(
  companyName: string,
  env: Env,
): EmailCopy {
  return copy(
    "US texting is approved and waiting for you",
    `Hi,

Good news: US carriers approved ${companyName}'s texting registration. That ` +
      `part is finished, and it does not expire.

` +
      `Your plan is paused, so nothing is going out yet, US texts included. ` +
      `Your number, your history and this approval are all being held exactly ` +
      `where you left them.

` +
      `Resume whenever your season starts and US texts send straight away. ` +
      `There is no second carrier wait: keeping the registration up while you ` +
      `are paused is precisely so you never sit through that again.

` +
      `Resume your plan: ${env.APP_ORIGIN}/settings/billing

Loonext`,
  );
}

/** SPEC §4.4 R4: rejection email with a link to the fix-and-resubmit form. */
export function registrationRejectedCopy(
  companyName: string,
  rejectionReason: string,
  env: Env,
): EmailCopy {
  return copy(
    "US registration needs a fix",
    `Hi,\n\nUS carrier registration for ${companyName} needs a fix:\n\n` +
      `${rejectionReason}\n\n` +
      `Update your details and resubmit. It takes 2 minutes:\n` +
      `${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

/**
 * #423: the carrier took an approved registration away.
 *
 * Deliberately NOT the rejection copy. That one says "update your details and
 * resubmit", which is the right instruction for a review that said no and the
 * wrong one here — nothing about their details changed, they were live, and
 * the fix is usually a conversation rather than a form. Telling somebody to
 * edit a wizard they already completed correctly wastes the one hour that
 * matters and teaches them our messages are not worth reading.
 *
 * It leads with the consequence, because that is the part that is urgent and
 * the part they can act on: US texts are not going out right now.
 */
export function registrationSuspendedCopy(
  companyName: string,
  reason: string,
  env: Env,
): EmailCopy {
  return copy(
    "US texting is paused. The carrier suspended your registration",
    `Hi,

US texts for ${companyName} have stopped going out. The carrier ` +
      `suspended your 10DLC registration, which is the approval that lets ` +
      `business texts reach US numbers.

` +
      `What the carrier told us:
${reason}

` +
      `What still works: texts to Canadian numbers, all your calls, and ` +
      `everything already in your inbox. Nothing has been lost.

` +
      `What to do: reply to this email and we will take it up with the ` +
      `carrier for you. Suspensions are usually lifted once the underlying ` +
      `issue is sorted, and we will tell you the moment yours is.

` +
      `Your registration: ${env.APP_ORIGIN}/settings/numbers

Loonext`,
  );
}

/**
 * #423: and the carrier gave it back. Sent on suspended → approved, because a
 * customer who was told their texting stopped is owed the sentence saying it
 * started again — otherwise they keep not using the product they are paying
 * for.
 */
/**
 * #525: the same news, for a workspace whose plan is paused.
 *
 * The running version says texts "are sending again, right now, with nothing
 * for you to do", which is the exact sentence the approval path already had to
 * branch: a paused workspace cannot send at all, so "right now" is false and
 * "nothing for you to do" is the opposite of true - there is one thing, and it
 * is the resume.
 *
 * The suspension really was lifted, so this is still good news and is still
 * worth sending. What changes is which of the two facts is in front.
 */
export function registrationReinstatedWhilePausedCopy(
  companyName: string,
  env: Env,
): EmailCopy {
  return copy(
    "US texting is back on, for when you are",
    `Hi,

Good news: the carrier lifted the suspension on ${companyName}'s ` +
      `US registration, so the paperwork is settled and stays settled.

` +
      `Your plan is paused, so nothing sends yet. Resume whenever you are ` +
      `ready and US texting works from that moment, with no second wait on ` +
      `the carrier.

` +
      `Resume: ${env.APP_ORIGIN}/settings/billing

Loonext`,
  );
}

export function registrationReinstatedCopy(
  companyName: string,
  env: Env,
): EmailCopy {
  return copy(
    "US texting is back on",
    `Hi,

Good news: the carrier lifted the suspension on ${companyName}'s ` +
      `US registration. Texts to US numbers are sending again, right now, ` +
      `with nothing for you to do.

` +
      `Your inbox: ${env.APP_ORIGIN}/inbox

Loonext`,
  );
}

/** SPEC §4.2 / §11: +12h sole-prop OTP nudge (sent once per submission). */
export function otpNudgeCopy(companyName: string, env: Env): EmailCopy {
  return copy(
    "One step left to finish your US texting registration",
    `Hi,\n\nOne step left for ${companyName}: enter the verification code we ` +
      `texted to your mobile number to finish US registration. The code ` +
      `expires 24 hours after it was sent. You can request a fresh one from ` +
      `Settings.\n\nFinish up: ${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

// ---------------------------------------------------------------------------
// Number porting (PORTING.md §9 email triggers) — owner + admins, operational.
// ---------------------------------------------------------------------------

/** PORTING.md §9: submitted to the losing carrier. */
export function portSubmittedCopy(number: string, env: Env, asksByText = false): EmailCopy {
  if (asksByText) {
    return copy(
      "Reply Yes to your carrier's text within 90 minutes",
      `Hi,\n\nWe've asked your carrier to move ${formatNanpNumber(number)} to Loonext. They will text ` +
        `that number. Reply Yes within 90 minutes, or they cancel the transfer.\n\n` +
        `Leave your current SIM in your phone until the number moves. Your number works as ` +
        `before until then.\n\n` +
        `Track it: ${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
    );
  }
  return copy(
    "Your number transfer is underway",
    `Hi,\n\nTransfer in progress. We've sent the request to move ${formatNanpNumber(number)} to ` +
      `Loonext to your current carrier. They usually respond within a couple ` +
      `of business days. Your number still works on your old carrier for now; ` +
      `nothing changes for your customers until the switch-over date.\n\n` +
      `Track it: ${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

/** PORTING.md §9: FOC date confirmed. */
export function portFocConfirmedCopy(
  number: string,
  focDate: string | null,
  env: Env,
): EmailCopy {
  const when = focDate ? `on ${focDate}` : "soon (date confirmed by your carrier)";
  return copy(
    "Your number transfer date is locked in",
    `Hi,\n\nLocked in. ${formatNanpNumber(number)} switches to Loonext ${when}. Nothing works ` +
      `differently until then. We'll email you the moment it switches.\n\n` +
      `Details: ${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

/** PORTING.md §9: needs-a-fix (carrier rejection / exception). */
export function portExceptionCopy(
  number: string,
  reason: string,
  env: Env,
): EmailCopy {
  return copy(
    "Your number transfer needs a quick fix",
    `Hi,\n\nYour carrier flagged something on the transfer of ${formatNanpNumber(number)}:\n\n` +
      `${reason}\n\nFix it and resubmit. It usually takes a couple of ` +
      `minutes, and there's no fee to try again:\n` +
      `${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

/** PORTING.md §9: messaging exception (no customer action needed). */
export function portMessagingExceptionCopy(number: string): EmailCopy {
  return copy(
    "Your number moved, but texting is taking a little longer",
    `Hi,\n\n${formatNanpNumber(number)} moved over to Loonext, but texting is taking a bit ` +
      `longer. Your old provider hasn't released the texting routing yet. ` +
      `We're escalating with the carrier on your behalf; this usually clears ` +
      `within a business day or two and there's nothing you need to do.\n\nLoonext`,
  );
}

/**
 * PORTING.md §9: 10DLC campaign assignment FAILED post-port — the one
 * customer-actionable messaging failure (contrast the messaging exception,
 * where Telnyx escalates and the customer does nothing). Typically the LOSING
 * provider still holds the number in their carrier campaign; only the
 * customer can ask them to release it. Sent ONCE per stuck number — the
 * `assignmentFailureNotified` stamp in registration.ts guards it across the
 * §4.4 retry cron's re-runs.
 */
export function portAssignmentBlockedCopy(number: string, env: Env): EmailCopy {
  return copy(
    "Action needed to finish activating texting",
    `Hi,\n\n${formatNanpNumber(number)} moved over to Loonext. One more step finishes ` +
      `activating texting: ask your previous texting provider to remove ` +
      `${formatNanpNumber(number)} from their carrier campaign, then we'll finish connecting ` +
      `it. We'll retry automatically once they do.\n\n` +
      `Details: ${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

/** PORTING.md §9 / §4 P6d: texting live — the port completed. */
export function portCompletedCopy(number: string, env: Env): EmailCopy {
  return copy(
    "🎉 Your number is live on Loonext",
    `Hi,\n\nGreat news: ${formatNanpNumber(number)} is now live on Loonext. You can text your ` +
      `customers straight from your inbox.\n\nOpen your inbox: ${env.APP_ORIGIN}\n\n` +
      `Loonext`,
  );
}

/**
 * PORTING.md §9 / paid-checkout tail: the transfer can't start until the
 * customer uploads the signed LOA + a recent bill (the §3.5 documents gate),
 * an upload only possible AFTER payment — so the moment they've paid is the
 * moment to tell them. Sent once from the checkout webhook (the webhook
 * ledger dedupes redelivery); skipped when the documents are already on file.
 */
export function portDocumentsNeededCopy(number: string, env: Env): EmailCopy {
  return copy(
    "Next step: two documents start your number transfer",
    `Hi,\n\nYou're in. One step starts the transfer of ${formatNanpNumber(number)}: upload a ` +
      `signed authorization (LOA) and a recent bill from your current ` +
      `carrier. The transfer can't move until we have both; it takes about ` +
      `two minutes, and your number keeps working the whole time.\n\n` +
      `Upload them here: ${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}

/**
 * PORTING.md §4 P6e: the port completed and a tide-me-over bridge number is
 * still active — nudge the owner to release it so it stops holding a plan
 * slot (releasing is their call; nothing is released automatically). Fires
 * with P6d under the same P6 idempotency guard, so it sends once.
 */
/**
 * #319 — the transfer stopped, and the temporary number did not.
 *
 * Cancellation released the placeholder slot for the number that never arrived
 * and said nothing about the bridge. So a customer whose transfer failed kept a
 * tide-me-over number on their plan, still billed, for a transfer that is not
 * happening, and nothing on any screen connected the two.
 *
 * NOT released automatically, for the same reason the success nudge is not:
 * by now they may have given that number to customers, and taking it back
 * because a port failed would turn one disappointment into a second, larger
 * one. The decision is theirs; ours is to make sure they know they have it.
 *
 * The reason is deliberately not restated here. Whoever cancelled knows why,
 * and a rejection they are still arguing with their old provider about should
 * not be re-litigated inside a billing note.
 */
export function portBridgeAfterCancelCopy(
  attemptedNumber: string,
  bridgeNumber: string,
  env: Env,
): EmailCopy {
  return copy(
    "Your temporary number is still yours",
    `Hi,\n\nThe transfer of ${formatNanpNumber(attemptedNumber)} has been cancelled, so the ` +
      `temporary number we set up (${formatNanpNumber(bridgeNumber)}) is now your only number ` +
      `here. It still works and it still counts against your plan.\n\n` +
      `Keep it if your customers have it, or release it if you no longer ` +
      `need it:\n\n${env.APP_ORIGIN}/settings/numbers\n\n` +
      `If you want to try the transfer again, start it from the same ` +
      `screen.\n\nLoonext`,
  );
}

export function portBridgeReleaseNudgeCopy(
  portedNumber: string,
  bridgeNumber: string,
  env: Env,
): EmailCopy {
  return copy(
    "Your real number is live, so you can release the temporary one",
    `Hi,\n\n${formatNanpNumber(portedNumber)} is live on Loonext, so the temporary number we ` +
      `set up (${formatNanpNumber(bridgeNumber)}) has done its job. Conversations stay right ` +
      `where they are. Releasing it just frees the number slot on your ` +
      `plan. Keep it if you're still using it; release it whenever you're ` +
      `ready:\n\n${env.APP_ORIGIN}/settings/numbers\n\nLoonext`,
  );
}
