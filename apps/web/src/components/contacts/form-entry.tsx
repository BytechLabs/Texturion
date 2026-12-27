import { MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import type { RecordAction } from "@/lib/record-actions/types";

/** One of several a form holds, such as another number: what it is, and a menu to change or remove it. */
export function FormEntry({
  label,
  value,
  note,
  actions,
}: {
  label: string;
  value: string;
  note?: string;
  actions: readonly RecordAction[];
}) {
  const t = useT();
  const menuLabel = t("recordMenu.moreActionsFor", { name: value });
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm break-words tabular-nums">{value}</p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      <RecordOverflowMenu
        label={menuLabel}
        actions={actions}
        trigger={
          <Button type="button" variant="ghost" size="icon-sm" aria-label={menuLabel} className="tap-target -mr-2">
            <MoreHorizontal strokeWidth={1.75} aria-hidden />
          </Button>
        }
      />
    </div>
  );
}
