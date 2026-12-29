import { ProductScreen } from "@/components/marketing/product-screen";
import { PublicPage } from "@/components/marketing/page/public-page";
import { TASKS_WORDS } from "@/i18n/marketing/tasks";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/tasks, in both languages. */
export function TasksPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const words = TASKS_WORDS[locale];
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresTasks}
      art="turn"
      words={words}
      pictures={[
        <ProductScreen
          key="create-task"
          name={locale === "fr-CA" ? "create-task-fr" : "create-task"}
          locale={locale}
          alt={words.shows}
          priority
        />,
        <ProductScreen key="planner" name={locale === "fr-CA" ? "planner-fr" : "planner"} locale={locale} alt={words.parts[0].shows} />,
      ]}
      seeAlso={[
        LIVE_ROUTES.featuresReminders,
        LIVE_ROUTES.featuresSharedInbox,
        LIVE_ROUTES.featuresContacts,
      ]}
      locale={locale}
    />
  );
}
