"use client";

import {
  REFERRAL_ASK_DISMISS,
  REFERRAL_REWARD_LINE,
  referralAskHeadline,
  roleHasCapability,
} from "@loonext/shared";

import { ReferralShare } from "@/components/settings/referral-share";
import { Button } from "@/components/ui/button";
import { sayWith, useT } from "@/i18n/provider";
import {
  useDismissReferralAsk,
  useReferralMoment,
  useReferrals,
} from "@/lib/api/billing";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * #288 — the ask, at the moment it has been earned.
 *
 * # What makes this a moment rather than a banner
 *
 * The server will not say yes until the product has demonstrably worked: D12
 * activation, a month of it working, and twenty customers replied to in the last
 * thirty days. `referralAskDecision` in packages/shared holds those rules so this
 * card, the Android one and the iOS one cannot disagree about when an owner gets
 * asked for a favour.
 *
 * # Why it opens with their number and not with our ask
 *
 * *Applying: Meaningful Highlights & Context, and Reciprocity.* "You replied to
 * 37 customers this month" is a fact about their business, handed over before
 * anything is requested of them. That ordering is the whole difference between a
 * prompt that reads as earned and one that reads as a pop-up — and #288's own
 * devil's advocate is about exactly this failure: "the ask reads as needy and the
 * incentive as a bribe".
 *
 * *Applying: Ethical Friction, inverted.* "Not now" is a plain button of the same
 * weight as the primary, not a greyed-out afterthought or an X in a corner. A
 * card asking for a favour has no business making no hard to find, and the server
 * holds that answer for a quarter.
 *
 * # Why it is not one of the Customise-able panels
 *
 * It already has a dismissal, and a prompt with two ways to put it away is a
 * prompt where one of them stops being honoured. This is a one-time ask that
 * removes itself, not furniture somebody has to arrange.
 */
export function ReferralAsk() {
  const t = useT();
  // #228: the shared referral copy names keys, so this says them in the
  // reader's language.
  const say = sayWith(t);
  const { role } = useActiveCompany();
  // The reward is a month off the invoice. A tech cannot see the invoice, so an
  // offer of one is an offer we have no way to keep — and the endpoint is behind
  // the same gate, so asking anyway would be a 403 on every dashboard load.
  const canCollect = roleHasCapability(role, "billing.manage");
  const { data: moment } = useReferralMoment(canCollect);
  const asking = canCollect && moment?.ask === true;
  // Read before the press, because a browser opens its share sheet only straight
  // after one.
  const { data: referrals } = useReferrals(asking);
  const dismiss = useDismissReferralAsk();

  if (!asking || !referrals) return null;

  return (
    <section className="rounded-[14px] border border-app-line bg-app-paper p-4">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-app-ink">
        {referralAskHeadline(moment.customers ?? 0, say)}
      </h2>
      <p className="mt-1 max-w-prose text-[13px] leading-[1.45] text-app-muted">
        {say(REFERRAL_REWARD_LINE)}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {/* Sharing answers the ask, so it stays away for as long as "Not now". */}
        <ReferralShare
          size="sm"
          link={referrals.link}
          code={referrals.code}
          onShared={() => dismiss.mutate()}
        />
        <Button size="sm" variant="outline" onClick={() => dismiss.mutate()}>
          {say(REFERRAL_ASK_DISMISS)}
        </Button>
      </div>
    </section>
  );
}
