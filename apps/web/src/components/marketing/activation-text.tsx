import { CountryText } from "@/components/marketing/country";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { withActivationClaim } from "@/lib/marketing/activation";

/** A closing line with `{claim}` in it, told for the reader's country. */
export function ActivationText({
  text,
  locale,
}: {
  text: string;
  locale: MarketingLocale;
}) {
  return (
    <CountryText
      us={withActivationClaim(text, locale, "us")}
      ca={withActivationClaim(text, locale, "ca")}
    />
  );
}
