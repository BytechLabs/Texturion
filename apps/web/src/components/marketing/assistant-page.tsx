import { AssistantTaskVisual, AssistantVisual } from "@/components/marketing/features/assistant-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { ASSISTANT_WORDS } from "@/i18n/marketing/assistant";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/assistant, in both languages. */
export function AssistantPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresAssistant}
      words={ASSISTANT_WORDS[locale]}
      pictures={[
        <AssistantVisual key="drafts" locale={locale} />,
        <AssistantTaskVisual key="task" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTasks]}
      locale={locale}
    />
  );
}
