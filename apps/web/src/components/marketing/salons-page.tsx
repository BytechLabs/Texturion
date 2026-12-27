import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import { salonsScript } from "@/components/marketing/trades/scripts";
import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { SALONS_WORDS, salonsCopy } from "@/i18n/marketing/for-salons";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /for/salons, in both languages. */
export function SalonsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = salonsCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.forSalons}
      words={SALONS_WORDS[locale]}
      pictures={[
        <TradeThread key="thread" script={salonsScript(locale)} locale={locale} />,
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.replyWaitlistName, text: copy.replyWaitlistText },
            { name: copy.replyConfirmName, text: copy.replyConfirmText },
            { name: copy.replyConsultName, text: copy.replyConsultText },
          ]}
          locale={locale}
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTemplatesAndTags]}
      locale={locale}
    />
  );
}
