import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import { cleanersScript } from "@/components/marketing/trades/scripts";
import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { CLEANERS_WORDS, cleanersCopy } from "@/i18n/marketing/for-cleaners";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /for/cleaners, in both languages. */
export function CleanersPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = cleanersCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.forCleaners}
      words={CLEANERS_WORDS[locale]}
      pictures={[
        <TradeThread key="thread" script={cleanersScript(locale)} locale={locale} />,
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.replyVisitName, text: copy.replyVisitText },
            { name: copy.replyAddOnName, text: copy.replyAddOnText },
            { name: copy.replyDoneName, text: copy.replyDoneText },
          ]}
          locale={locale}
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresTasks, LIVE_ROUTES.featuresContacts, LIVE_ROUTES.featuresReminders]}
      locale={locale}
    />
  );
}
