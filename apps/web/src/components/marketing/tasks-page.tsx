import { MakeTaskVisual } from "@/components/marketing/features/make-task-visual";
import { PlannerDayVisual } from "@/components/marketing/features/planner-day-visual";
import { PublicPage } from "@/components/marketing/page/public-page";
import { TASKS_WORDS } from "@/i18n/marketing/tasks";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /features/tasks, in both languages. */
export function TasksPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <PublicPage
      path={LIVE_ROUTES.featuresTasks}
      words={TASKS_WORDS[locale]}
      pictures={[
        <MakeTaskVisual key="task" locale={locale} />,
        <PlannerDayVisual key="planner" locale={locale} />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresReminders, LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresContacts]}
      locale={locale}
    />
  );
}
