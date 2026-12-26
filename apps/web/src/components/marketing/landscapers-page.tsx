import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import { landscapersScript } from "@/components/marketing/trades/scripts";
import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LANDSCAPERS_WORDS, landscapersCopy } from "@/i18n/marketing/for-landscapers";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /for/landscapers, in both languages. */
export function LandscapersPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = landscapersCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.forLandscapers}
      words={LANDSCAPERS_WORDS[locale]}
      pictures={[
        <TradeThread key="thread" script={landscapersScript(locale)} locale={locale} />,
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.replyPhotoName, text: copy.replyPhotoText },
            { name: copy.replySeasonName, text: copy.replySeasonText },
            { name: copy.replyWeatherName, text: copy.replyWeatherText },
          ]}
          locale={locale}
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresTasks, LIVE_ROUTES.featuresContacts, LIVE_ROUTES.featuresTemplatesAndTags]}
      locale={locale}
    />
  );
}
