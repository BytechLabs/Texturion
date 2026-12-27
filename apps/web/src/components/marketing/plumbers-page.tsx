import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import { plumbersScript } from "@/components/marketing/trades/scripts";
import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { PLUMBERS_WORDS, plumbersCopy } from "@/i18n/marketing/for-plumbers";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /for/plumbers, in both languages. */
export function PlumbersPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = plumbersCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.forPlumbers}
      words={PLUMBERS_WORDS[locale]}
      pictures={[
        <TradeThread key="thread" script={plumbersScript(locale)} locale={locale} />,
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.replyOnMyWayName, text: copy.replyOnMyWayText },
            { name: copy.replyPhotoName, text: copy.replyPhotoText },
            { name: copy.replyQuoteName, text: copy.replyQuoteText },
          ]}
          locale={locale}
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTemplatesAndTags, LIVE_ROUTES.featuresTasks]}
      locale={locale}
    />
  );
}
