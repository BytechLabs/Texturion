import { TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/provider";

/**
 * The sign on whatever can't wait, and the only amber one.
 * Its words are amber-800 in light: the warning token misses 4.5:1 on the tint there.
 */
export function WarnBadge({ icon: Icon = TriangleAlert, children }: {
  /** For a second thing that can't wait on the same list, so the two are told apart by more than a word. */
  icon?: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <Badge className="border-transparent bg-warning/10 text-amber-800 dark:bg-warning/15 dark:text-warning">
      <Icon strokeWidth={1.75} aria-hidden />
      {children}
    </Badge>
  );
}

/** On whatever waits for somebody here to do something. */
export function ActionNeededBadge() {
  const t = useT();
  return <WarnBadge>{t("settingsMore.numberStatusActionNeeded")}</WarnBadge>;
}
