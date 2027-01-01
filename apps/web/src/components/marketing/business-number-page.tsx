import { BusinessNumberVisual } from "@/components/marketing/features/business-number-visual";
import { NumberTransferVisual } from "@/components/marketing/features/number-transfer-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { BUSINESS_NUMBER_WORDS } from "@/i18n/marketing/business-number";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/business-number, in both languages. */
export function BusinessNumberPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresBusinessNumber}
      art="numbers"
      words={BUSINESS_NUMBER_WORDS[locale]}
      pictures={[
        <BusinessNumberVisual key="picker" locale={locale} />,
        <NumberTransferVisual key="transfer" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.canada]}
      locale={locale}
    />
  );
}
