import { ConsentVisual } from "@/components/marketing/features/consent-visual";
import { OptOutVisual } from "@/components/marketing/features/opt-out-visual";
import { QuietHoursVisual } from "@/components/marketing/features/quiet-hours-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { COMPLIANCE_WORDS } from "@/i18n/marketing/compliance";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/compliance, in both languages. */
export function CompliancePageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresCompliance}
      words={COMPLIANCE_WORDS[locale]}
      pictures={[
        <OptOutVisual key="stop" locale={locale} />,
        <QuietHoursVisual key="late" locale={locale} />,
        <ConsentVisual key="consent" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.messaging, LIVE_ROUTES.security, LIVE_ROUTES.canada]}
      locale={locale}
    />
  );
}
