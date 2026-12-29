import { ProductScreen } from "@/components/marketing/product-screen";
import { PublicPage } from "@/components/marketing/page/public-page";
import { CONTACTS_WORDS } from "@/i18n/marketing/contacts";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/contacts, in both languages. */
export function ContactsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = CONTACTS_WORDS[locale];
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresContacts}
      art="turn"
      words={words}
      pictures={[
        <ProductScreen
          key="contact"
          name={locale === "fr-CA" ? "contact-fr" : "contact"}
          locale={locale}
          alt={words.shows}
          priority
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTasks]}
      locale={locale}
    />
  );
}
