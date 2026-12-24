"use client";

import {
  REFERRAL_REWARD_LINE,
  REFERRAL_SHARE_TITLE,
  REFERRAL_STAGE_LABELS,
} from "@loonext/shared";

import { ReferralShare } from "@/components/settings/referral-share";
import { SettingsCard } from "@/components/settings/section";
import { Timestamp } from "@/components/ui/timestamp";
import { sayWith, useT } from "@/i18n/provider";
import { useReferrals } from "@/lib/api/billing";

/**
 * #399 — the referral link, and what has come of it.
 *
 * The list is here because a programme nobody can see the results of gets used
 * once. Its stages come from the shared `referralStage`, so this screen and the
 * server agree what each one means. It names no business: the other side never
 * agreed to be shown.
 *
 * Nothing shows while it loads or when it fails. This is an offer on somebody
 * else's screen, and a broken panel here reads as billing being broken.
 */
export function ReferralCard() {
  const t = useT();
  const say = sayWith(t);
  const { data } = useReferrals(true);

  if (!data) return null;

  const earned = data.rewarded_this_year;

  return (
    <SettingsCard id="referral" title={say(REFERRAL_SHARE_TITLE)}>
      <div className="space-y-4">
        <p className="max-w-prose text-sm text-muted-foreground">
          {say(REFERRAL_REWARD_LINE)}
        </p>
        <div className="flex flex-wrap gap-2">
          <ReferralShare link={data.link} code={data.code} />
        </div>
        {earned > 0 && (
          <p className="text-sm">
            {t(
              earned === 1
                ? "settingsMore.referralMonthsEarnedOne"
                : "settingsMore.referralMonthsEarnedMany",
              { count: earned },
            )}
          </p>
        )}
        {data.referrals.length > 0 && (
          <ul className="space-y-1.5">
            {data.referrals.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 text-sm text-muted-foreground"
              >
                {say(REFERRAL_STAGE_LABELS[row.stage])}
                <Timestamp
                  at={row.created_at}
                  style="short"
                  className="shrink-0 text-xs"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </SettingsCard>
  );
}
