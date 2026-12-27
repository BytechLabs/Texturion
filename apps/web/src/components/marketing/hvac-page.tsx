import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import { hvacScript } from "@/components/marketing/trades/scripts";
import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { HVAC_WORDS, hvacCopy } from "@/i18n/marketing/for-hvac";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /for/hvac, in both languages. */
export function HvacPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = hvacCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.forHvac}
      words={HVAC_WORDS[locale]}
      pictures={[
        <TradeThread key="thread" script={hvacScript(locale)} locale={locale} />,
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.replySeasonName, text: copy.replySeasonText },
            { name: copy.replyFilterName, text: copy.replyFilterText },
            { name: copy.replyBookingName, text: copy.replyBookingText },
          ]}
          locale={locale}
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresBusinessNumber, LIVE_ROUTES.featuresTasks]}
      locale={locale}
    />
  );
}
