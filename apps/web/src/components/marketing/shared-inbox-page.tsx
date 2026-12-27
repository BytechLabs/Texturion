import { CrewNoteVisual } from "@/components/marketing/features/crew-note-visual";
import { InboxListVisual } from "@/components/marketing/features/inbox-list-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { SHARED_INBOX_WORDS } from "@/i18n/marketing/shared-inbox";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/shared-inbox, in both languages. */
export function SharedInboxPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresSharedInbox}
      words={SHARED_INBOX_WORDS[locale]}
      pictures={[
        <InboxListVisual key="inbox" locale={locale} />,
        <CrewNoteVisual key="note" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTasks, LIVE_ROUTES.featuresTemplatesAndTags]}
      locale={locale}
    />
  );
}
