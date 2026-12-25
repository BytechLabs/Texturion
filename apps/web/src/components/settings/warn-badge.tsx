import { TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/provider";

/**
 * The sign on whatever waits for somebody here to do something, and the only amber one.
 * Its words are amber-800 in light: the warning token misses 4.5:1 on the tint there.
 */
export function ActionNeededBadge() {
  const t = useT();
  return (
    <Badge className="border-transparent bg-warning/10 text-amber-800 dark:bg-warning/15 dark:text-warning">
      <TriangleAlert strokeWidth={1.75} aria-hidden />
      {t("settingsMore.numberStatusActionNeeded")}
    </Badge>
  );
}
