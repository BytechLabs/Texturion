import type { SayKey } from "./support";

/**
 * #288 — the message and the link an owner sends to another business.
 *
 * # What this is NOT, and why the distinction is the whole design
 *
 * {@link ./referrals.ts} refuses to distribute anything, and that refusal
 * stands: the product will never text a crew's customer list on their behalf,
 * because D4 and D11 exclude blasts and the AUP forbids purchased lists.
 *
 * This module does not weaken that. It hands the OWNER a message and the OS
 * share sheet takes it from there: their Messages app, their choice of
 * recipient, their own number. We never see who it went to and nothing leaves
 * through the carrier.
 *
 * # Why no app has a box to edit it in
 *
 * The app the owner shares to opens with the message in it, ready to edit, so a
 * box of ours was a second place to do the same thing (D199).
 *
 * # Why the copy is here rather than three times over
 *
 * One message, read by somebody who has never heard of us, has to say the same
 * thing from the phone and from the laptop.
 */

/** The heading over the share control, on all three clients. */
export const REFERRAL_SHARE_TITLE = "domain.referralTitle";

/**
 * What the referrer gets, and when. The card and the ask both say it.
 *
 * It names what the payout waits for: D12 activation, so the other business has
 * to send a text AND be answered. No amount, because each side gets a month of
 * its own plan and we don't know which one the other business will pick.
 */
export const REFERRAL_REWARD_LINE = "domain.referralRewardLine";

/**
 * The four states a referral passes through, in the words the referrer reads.
 *
 * Here rather than three times over because a crew comparing a laptop and a phone
 * is comparing these exact strings, and because they had to change with the
 * payout rule: "Texting now" described the old gate, where one outbound send was
 * enough. It is not.
 */
export const REFERRAL_STAGE_LABELS: Record<
  "invited" | "signed_up" | "active" | "rewarded" | "voided",
  string
> = {
  invited: "domain.referralStageInvited",
  signed_up: "domain.referralStageSignedUp",
  active: "domain.referralStageActive",
  rewarded: "domain.referralStageRewarded",
  voided: "domain.referralStageVoided",
};

/** Opens the share sheet. */
export const REFERRAL_SHARE_ACTION = "domain.referralAction";

/** Copies the link alone, for somebody writing their own message. */
export const REFERRAL_SHARE_COPY = "domain.referralCopy";

/** The resolver for the message, whose fallback line carries the code. */
export type SayReferralShare = (
  key: "domain.referralNote" | "domain.referralCodeFallback",
  vars?: { code: string },
) => string;

/**
 * The message as it is shared: a sentence about us, then the link.
 *
 * `link` is null when SITE_ORIGIN is unset, and then the code carries the
 * referral on its own. The blank line keeps the link tappable in messaging apps
 * that would run it into the last word.
 *
 * It is in the OWNER's language: they send it, so it reads as their words.
 */
export function referralShareText(
  link: string | null,
  code: string,
  say: SayReferralShare,
): string {
  const invitation = link ?? say("domain.referralCodeFallback", { code });
  return `${say("domain.referralNote")}\n\n${invitation}`;
}

// ---------------------------------------------------------------------------
// When to ask
// ---------------------------------------------------------------------------

/**
 * How long the workspace must have been working before we ask.
 *
 * #288: "Asking at signup is asking someone to vouch for something they have
 * not used, which costs credibility and converts badly." Counted from the day
 * the product first WORKED — D12 activation, when they sent and somebody
 * answered — rather than from the day they paid, because a month spent waiting
 * on carrier registration is not a month of use.
 */
export const REFERRAL_ASK_MIN_DAYS = 30;

/**
 * How many customers they must have replied to in the last month.
 *
 * A crew answering two customers a month is a crew the product is barely doing
 * anything for, and #288's own devil's advocate is explicit about what happens
 * then: "the ask reads as needy and the incentive as a bribe". This is the line
 * between a working business and a trial that has not ended yet.
 */
export const REFERRAL_ASK_MIN_CUSTOMERS = 20;

/**
 * How long "Not now" lasts.
 *
 * A quarter, not a week. The prompt has one job and asking again next Tuesday
 * would teach an owner to dismiss things on sight, which is the cost #225
 * already paid once on quiet-hours confirmations.
 */
export const REFERRAL_ASK_QUIET_DAYS = 90;

/** Why we are not asking. Never shown to anybody — this is for us. */
export type ReferralAskRefusal =
  | "not_activated"
  | "too_new"
  | "too_quiet"
  | "dismissed"
  | "capped";

export interface ReferralAskFacts {
  /** D12: they sent a text through the carrier and somebody answered. */
  activated: boolean;
  /** When that first answer landed. Null when it never has. */
  activatedAt: string | null;
  /** Distinct customers they have replied to in the last 30 days. */
  repliedCustomers: number;
  /** When they last said "Not now", or shared the link from the ask. */
  dismissedAt: string | null;
  /** Rewards already earned in the rolling year, against the cap. */
  rewardsThisYear: number;
  /** The yearly cap, passed in so this file has one source for it. */
  rewardCap: number;
}

export interface ReferralAskDecision {
  ask: boolean;
  refusal?: ReferralAskRefusal;
  /** The number the headline quotes. Present only when we are asking. */
  customers?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Has this workspace earned the right to be asked?
 *
 * Every branch is a way of getting the moment wrong, and they are ordered from
 * the most embarrassing down:
 *
 * NOT ACTIVATED. The product has not worked for them once. Asking here is the
 * failure the issue names by name.
 *
 * TOO NEW. Thirty days of the thing actually working. #288 asks for "a month of
 * use" and this is it, measured from the day it started working.
 *
 * TOO QUIET. See {@link REFERRAL_ASK_MIN_CUSTOMERS}.
 *
 * DISMISSED. They said no, or they have already shared. That answer holds for a
 * quarter.
 *
 * CAPPED — and this one is about honesty rather than timing. A referrer already
 * at the yearly cap cannot earn another month, and `decideReferral` will refuse
 * the claim their friend makes. Asking anyway would be offering a reward we have
 * already decided not to pay, and the person who finds out is the one who did us
 * the favour.
 */
export function referralAskDecision(
  facts: ReferralAskFacts,
  now: Date,
): ReferralAskDecision {
  if (!facts.activated || !facts.activatedAt) {
    return { ask: false, refusal: "not_activated" };
  }
  const activated = Date.parse(facts.activatedAt);
  // An unparseable timestamp is treated as "we do not know when this started",
  // which is not the same as "long enough ago". Refusing is the safe direction:
  // the cost of asking too early is credibility, and the cost of asking a month
  // late is a month.
  if (!Number.isFinite(activated)) {
    return { ask: false, refusal: "too_new" };
  }
  if (now.getTime() - activated < REFERRAL_ASK_MIN_DAYS * DAY_MS) {
    return { ask: false, refusal: "too_new" };
  }
  if (facts.repliedCustomers < REFERRAL_ASK_MIN_CUSTOMERS) {
    return { ask: false, refusal: "too_quiet" };
  }
  if (facts.dismissedAt) {
    const dismissed = Date.parse(facts.dismissedAt);
    // An unreadable dismissal counts as a dismissal. Somebody pressed "Not
    // now"; a parsing problem on our side must not turn that into a yes.
    if (!Number.isFinite(dismissed)) {
      return { ask: false, refusal: "dismissed" };
    }
    if (now.getTime() - dismissed < REFERRAL_ASK_QUIET_DAYS * DAY_MS) {
      return { ask: false, refusal: "dismissed" };
    }
  }
  if (facts.rewardsThisYear >= facts.rewardCap) {
    return { ask: false, refusal: "capped" };
  }
  return { ask: true, customers: facts.repliedCustomers };
}

/**
 * The headline, in their numbers.
 *
 * *Applying: Meaningful Highlights & Context* — the ask opens with what THEY
 * did, not with what we want. An owner who reads "you replied to 37 customers
 * this month" has been handed a fact about their own business before being
 * asked for anything, and that ordering is the difference between a prompt that
 * feels earned and one that feels like a pop-up.
 */
export function referralAskHeadline(customers: number, say: SayKey): string {
  /*
   * #228: singular and plural are SEPARATE KEYS, not one sentence with the
   * number swapped in. French agrees "client" and its article with the count,
   * and the one-customer case does not carry a numeral at all in either
   * language — "1 client" reads as a form field, not as a sentence about
   * somebody's month.
   */
  return customers === 1
    ? say("domain.referralAskHeadlineOne")
    : say("domain.referralAskHeadlineMany").replace("{count}", String(customers));
}

/**
 * The way out.
 *
 * A plain button beside the ask, not a greyed-out afterthought: a prompt asking
 * for a favour has no business making "no" hard to find.
 */
export const REFERRAL_ASK_DISMISS = "domain.referralAskDismiss";
