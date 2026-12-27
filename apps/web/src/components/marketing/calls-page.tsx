import { CallVisual } from "@/components/marketing/features/call-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { CALLS_WORDS } from "@/i18n/marketing/calls";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/calls, in both languages. */
export function CallsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresCalls}
      words={CALLS_WORDS[locale]}
      pictures={[
        <CallVisual key="calls" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresBusinessNumber, LIVE_ROUTES.featuresAssistant, LIVE_ROUTES.featuresSharedInbox]}
      locale={locale}
    />
  );
}
