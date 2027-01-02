import { ListChecks } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useT } from "@/i18n/provider";

/**
 * `onShowAll` is given when a search or filter is what left the list empty. `isOnlyWhose` when
 * somebody's own work is done, and nothing was searched for.
 */
export function EmptyTasks({ onShowAll, isOnlyWhose }: { onShowAll?: () => void; isOnlyWhose?: boolean }) {
  const t = useT();
  const icon = <ListChecks strokeWidth={1.75} />;
  if (!onShowAll) {
    return <EmptyState icon={icon} title={t("tasks.emptyTitle")} description={t("tasks.emptyBody")} />;
  }
  return (
    <EmptyState
      icon={icon}
      title={t(isOnlyWhose ? "tasks.emptyTitle" : "tasks.emptyFiltered")}
      action={<Button variant="outline" size="sm" onClick={onShowAll}>{t("tasks.showAll")}</Button>}
    />
  );
}
