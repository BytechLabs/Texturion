import { ProductScreen } from "@/components/marketing/product-screen";
import { PublicPage } from "@/components/marketing/page/public-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { TEMPLATES_WORDS } from "@/i18n/marketing/templates";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/templates-and-tags, in both languages. */
export function TemplatesPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = TEMPLATES_WORDS[locale];
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresTemplatesAndTags}
      words={words}
      pictures={[
        <ProductScreen
          key="saved-picker"
          name={locale === "fr-CA" ? "saved-picker-fr" : "saved-picker"}
          locale={locale}
          alt={words.shows}
          priority
        />,
        <ProductScreen
          key="saved-replies"
          name={locale === "fr-CA" ? "saved-replies-fr" : "saved-replies"}
          locale={locale}
          alt={words.parts[0].shows}
        />,
      ]}
      seeAlso={[
        LIVE_ROUTES.featuresSharedInbox,
        LIVE_ROUTES.featuresReminders,
        LIVE_ROUTES.forPlumbers,
      ]}
      locale={locale}
    />
  );
}
