import { formatMoney } from "@loonext/shared/public-site";
import type { BillingCurrency } from "@loonext/shared";

import { compareAsOf } from "@/app/(marketing)/compare/verification";
import { compareUiCopy } from "@/i18n/marketing/compare-ui";
import type { MarketingLocale } from "@/i18n/marketing/footer";

const RIVALS = { quo: "Quo", heymarket: "Heymarket" };

export type SliderRival = keyof typeof RIVALS;

export function CrewSizeSliderSource({ rival, perUserMonthly, locale, audience }: {
  rival: SliderRival;
  perUserMonthly: number;
  locale: MarketingLocale;
  audience: BillingCurrency;
}) {
  const copy = compareUiCopy(locale);
  const pricing = copy.sliderSourceRate
    .replace("{rate}", formatMoney(perUserMonthly * 100, "usd", audience, locale))
    .replace("{rival}", RIVALS[rival])
    .replace("{asOf}", compareAsOf(locale));

  return (
    <p className="mt-3 text-[0.8125rem] leading-relaxed text-[color:var(--fr-ink-55)]">
      {pricing}
    </p>
  );
}
