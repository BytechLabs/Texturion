import { QuotesVisual } from "@/components/marketing/features/quotes-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { TEMPLATES_WORDS, templatesCopy } from "@/i18n/marketing/templates";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/templates-and-tags, in both languages. */
export function TemplatesPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = templatesCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresTemplatesAndTags}
      words={TEMPLATES_WORDS[locale]}
      pictures={[
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.visualOnMyWay, text: copy.visualOnMyWayBody },
            { name: copy.visualPhoto, text: copy.visualPhotoBody },
            { name: copy.visualFollowUp, text: copy.visualFollowUpBody },
          ]}
          locale={locale}
        />,
        <QuotesVisual key="quotes" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresReminders, LIVE_ROUTES.forPlumbers]}
      locale={locale}
    />
  );
}
