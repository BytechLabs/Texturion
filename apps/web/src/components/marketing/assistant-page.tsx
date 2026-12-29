import { AskLouVisual, AssistantVisual } from "@/components/marketing/features/assistant-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { ProductScreen } from "@/components/marketing/product-screen";
import { ASSISTANT_WORDS } from "@/i18n/marketing/assistant";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

export function AssistantPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = ASSISTANT_WORDS[locale];
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresAssistant}
      art="lou"
      words={words}
      pictures={[
        <AssistantVisual key="catch-up" locale={locale} />,
        <ProductScreen key="lou" name={locale === "fr-CA" ? "lou-fr" : "lou"} locale={locale} alt={words.parts[0].shows} />,
        <AskLouVisual key="ask-lou" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresCalls, LIVE_ROUTES.featuresTasks]}
      locale={locale}
    />
  );
}
