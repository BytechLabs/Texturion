import { InboxSearch } from "@/components/marketing/features/inbox-search";
import { sampleSearch } from "@/i18n/marketing/inbox-search";
import { ProductScreen } from "@/components/marketing/product-screen";
import { PublicPage } from "@/components/marketing/page/public-page";
import { SHARED_INBOX_WORDS, sharedInboxCopy } from "@/i18n/marketing/shared-inbox";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/shared-inbox, in both languages. */
export function SharedInboxPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = SHARED_INBOX_WORDS[locale];
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresSharedInbox}
      words={words}
      example={{ label: sharedInboxCopy(locale).example, href: "#example" }}
      pictures={[
        <ProductScreen
          key="inbox"
          name={locale === "fr-CA" ? "inbox-fr" : "inbox"}
          locale={locale}
          alt={words.shows}
          priority
        />,
        <ProductScreen
          key="notes"
          name={locale === "fr-CA" ? "conversation-fr" : "notes"}
          locale={locale}
          alt={words.parts[0].shows}
        />,
        <InboxSearch key="search" words={sampleSearch(locale)} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTasks, LIVE_ROUTES.featuresAssistant]}
      locale={locale}
    />
  );
}
