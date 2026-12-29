import { CallExample, CallHistory, TeamPhones } from "@/components/marketing/features/call-visual";
import { ProductScreen } from "@/components/marketing/product-screen";
import { PublicPage } from "@/components/marketing/page/public-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { CALLS_WORDS, callsCopy } from "@/i18n/marketing/calls";
import { LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

export function CallsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = CALLS_WORDS[locale];
  return (
    <CallExample>
      <PublicPage
        path={LIVE_ROUTES.featuresCalls}
        art="calls"
        words={words}
        example={{ label: callsCopy(locale).example, href: `${localizedPath("/", locale)}#inbox` }}
        pictures={[
          <TeamPhones key="phones" label={words.shows} locale={locale} />,
          <CallHistory key="log" locale={locale}>
            <ProductScreen
              name={locale === "fr-CA" ? "call-history-fr" : "call-history"}
              alt={callsCopy(locale).history}
              locale={locale}
            />
          </CallHistory>,
        ]}
        seeAlso={[
          LIVE_ROUTES.featuresBusinessNumber,
          LIVE_ROUTES.featuresAssistant,
          LIVE_ROUTES.featuresSharedInbox,
        ]}
        locale={locale}
      />
    </CallExample>
  );
}
