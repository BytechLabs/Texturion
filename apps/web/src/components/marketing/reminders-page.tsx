import { ReminderVisual } from "@/components/marketing/features/reminder-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { REMINDERS_WORDS } from "@/i18n/marketing/reminders";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/reminders, in both languages. */
export function RemindersPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresReminders}
      words={REMINDERS_WORDS[locale]}
      pictures={[<ReminderVisual key="reminder" locale={locale} />]}
      seeAlso={[LIVE_ROUTES.featuresTasks, LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresTemplatesAndTags]}
      locale={locale}
    />
  );
}
