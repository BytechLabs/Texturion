import { ContactTimelineVisual } from "@/components/marketing/features/contact-timeline-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { CONTACTS_WORDS } from "@/i18n/marketing/contacts";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/contacts, in both languages. */
export function ContactsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresContacts}
      words={CONTACTS_WORDS[locale]}
      pictures={[<ContactTimelineVisual key="history" locale={locale} />]}
      seeAlso={[LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTasks]}
      locale={locale}
    />
  );
}
