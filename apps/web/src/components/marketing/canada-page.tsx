import { BusinessNumberVisual } from "@/components/marketing/features/business-number-visual";
import { ConsentVisual } from "@/components/marketing/features/consent-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { CANADA_WORDS } from "@/i18n/marketing/canada";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /canada, in both languages. */
export function CanadaPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.canada}
      art="numbers"
      words={CANADA_WORDS[locale]}
      pictures={[
        <BusinessNumberVisual key="number" locale={locale} />,
        <ConsentVisual key="consent" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresBusinessNumber, LIVE_ROUTES.featuresCompliance, LIVE_ROUTES.security]}
      locale={locale}
    />
  );
}
