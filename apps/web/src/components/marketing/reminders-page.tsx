import { ReminderVisual } from "@/components/marketing/features/reminder-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { ProductScreen } from "@/components/marketing/product-screen";
import { REMINDERS_WORDS } from "@/i18n/marketing/reminders";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/reminders, in both languages. */
export function RemindersPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = REMINDERS_WORDS[locale];
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresReminders}
      words={words}
      pictures={[
        <ReminderVisual key="reminder" locale={locale} />,
        <ProductScreen
          key="settings"
          name={locale === "fr-CA" ? "automatic-texts-fr" : "automatic-texts"}
          alt={words.parts[0].shows}
          locale={locale}
        />,
      ]}
      seeAlso={[
        LIVE_ROUTES.featuresTasks,
        LIVE_ROUTES.featuresSharedInbox,
        LIVE_ROUTES.featuresTemplatesAndTags,
      ]}
      locale={locale}
    />
  );
}
